"""Store-neutral catalogue endpoints.

``stores`` selects stores by ID (comma separated); empty means every enabled
store. A disabled store behaves as if it did not exist for users.
"""

import logging
import re
import time
from collections import defaultdict
from math import ceil

from fastapi import APIRouter, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from stores import categories, insights, queries, semantic
from stores.browse import SORT_FIELDS
from stores.ids import InvalidReference, parse_ref
from stores.registry import DisabledStore, UnknownStore, registry


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1")

# Endpoints that predate the store layer and only serve Tesco data.
_TESCO_ONLY_PATHS = re.compile(r"^/(api/v1/(products|stats|recommendations)(/|$)|(?!openapi\.json$)[^/]+\.json$)")


_LATENCY_BATCH = 500


def _record_latency(samples, route, elapsed_ms):
    """Fixed-size batches per worker, keyed only by registered route templates."""
    durations = samples[route]
    durations.append(elapsed_ms)
    if len(durations) < _LATENCY_BATCH:
        return
    durations.sort()
    size = len(durations)
    p95, p99 = (round(durations[ceil(size * q) - 1], 1) for q in (0.95, 0.99))
    durations.clear()
    logger.info(
        "API %s over %d responses, p95 %.1f ms, p99 %.1f ms", route, size, p95, p99,
        extra={"Action": "api.latency", "Category": "http", "Route": route,
               "Samples": size, "P95Ms": p95, "P99Ms": p99},
    )


def tesco_switch_middleware():
    """Answer the Tesco-only legacy endpoints with 404 while Tesco is disabled."""

    samples = defaultdict(list)

    async def middleware(request: Request, call_next):
        started = time.perf_counter()
        if _TESCO_ONLY_PATHS.match(request.url.path):
            enabled = await run_in_threadpool(registry.is_enabled, "tesco")
            if not enabled:
                return JSONResponse({"detail": "store not available: tesco"}, status_code=404)
        result = await call_next(request)
        elapsed_ms = (time.perf_counter() - started) * 1000
        result.headers.append("Server-Timing", f"api;dur={elapsed_ms:.1f}")
        route = getattr(request.scope.get("route"), "path", None)
        if route and 200 <= result.status_code < 300:
            _record_latency(samples, route, elapsed_ms)
        return result

    return middleware


def search_engine_middleware():
    """Keep JSON answers out of search results.

    robots.txt lets crawlers read /api/prices/, because the pages they render
    load their products from it. The answers themselves are not pages. The
    header only stops them from being listed, a page can still use them.
    """

    async def middleware(request: Request, call_next):
        response = await call_next(request)
        if response.headers.get("content-type", "").startswith("application/json"):
            response.headers["X-Robots-Tag"] = "noindex"
        return response

    return middleware


def resolve_stores(stores: str) -> list:
    try:
        return registry.resolve(stores)
    except UnknownStore as exc:
        raise HTTPException(400, f"unknown store: {exc.args[0]}") from exc
    except DisabledStore as exc:
        raise HTTPException(404, f"store not available: {exc.args[0]}") from exc


def resolve_category(category: str):
    try:
        return categories.resolve(category)
    except categories.UnknownCategory as exc:
        raise HTTPException(400, f"unknown category: {exc.args[0]}") from exc


def _enabled_ref(ref: str) -> str:
    try:
        store_id, _ = parse_ref(ref)
    except InvalidReference as exc:
        raise HTTPException(400, "invalid offer reference") from exc
    if store_id not in queries.ADAPTERS or not registry.is_enabled(store_id):
        raise HTTPException(404, "offer not found")
    return ref


@router.get("/stores")
def list_stores():
    return {"stores": [store.public() for store in registry.enabled()]}


@router.get("/categories")
def list_categories(stores: str = Query(default="")):
    """The shared category vocabulary, with how many products each store has in it.

    Categories are Tesco's two top levels; another store's own categories are
    mapped onto them from the products the stores share (docs/stores.md).
    """
    store_ids = resolve_stores(stores)
    return JSONResponse({"stores": store_ids, "categories": categories.mapping().listing(store_ids)})


def report_results(response: Response, page: dict) -> dict:
    """Tell the gateway how the search went: it logs the result count and the
    engine that answered next to the search text, for search analysis."""
    response.headers["X-Result-Count"] = str(page.get("total", 0))
    if page.get("mode"):
        response.headers["X-Search-Mode"] = str(page["mode"])
    return page


@router.get("/search")
def search(
    q: str = Query(min_length=1, max_length=200),
    stores: str = Query(default=""),
    category: str = Query(default=""),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    mode: str = Query(default="hybrid", pattern="^(" + "|".join(queries.SEARCH_MODES) + ")$"),
    min_score: float | None = Query(default=None, ge=0.0, le=1.0),
):
    """``mode``: ``hybrid`` (text and meaning, fused), ``semantic`` or ``text``.
    The response's ``mode`` says what answered: text when vectors are unavailable."""
    store_ids = resolve_stores(stores)
    try:
        page = queries.search(store_ids, q.strip(), skip, limit, mode, min_score, resolve_category(category))
        # The catalogue already returns JSON-ready primitives. Avoid a second recursive
        # conversion of every nested offer while preserving the gateway's result headers.
        response = JSONResponse(page)
        report_results(response, page)
        return response
    except queries.WindowTooLarge as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/browse")
def browse(
    stores: str = Query(default=""),
    category: str = Query(default=""),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    sort_by: str = Query(default="name", pattern="^(" + "|".join(SORT_FIELDS) + ")$"),
    sort_dir: str = Query(default="asc", pattern="^(asc|desc)$"),
):
    store_ids = resolve_stores(stores)
    try:
        return JSONResponse(queries.browse(store_ids, skip, limit, sort_by, sort_dir, resolve_category(category)))
    except queries.WindowTooLarge as exc:
        raise HTTPException(400, str(exc)) from exc


def _with_category(offer: dict) -> dict:
    """Add the offer's shared category id, so a product page can link to the category's page."""
    offer["category"] = categories.mapping().category_for(offer["store"], offer.get("category_path") or ())
    return offer


@router.get("/offers/{ref}")
def get_offer(ref: str):
    offer = queries.get_offer(_enabled_ref(ref))
    if offer is None:
        raise HTTPException(404, "offer not found")
    return _with_category(offer)


@router.get("/offers/{ref}/history")
def get_offer_history(ref: str):
    history = queries.get_history(_enabled_ref(ref))
    if history is None:
        raise HTTPException(404, "offer not found")
    return {"ref": ref, "history": history}


@router.get("/groups/{group_id}")
def get_group(group_id: str, stores: str = Query(default="")):
    row = queries.get_group(group_id, resolve_stores(stores))
    if row is None:
        raise HTTPException(404, "product not found")
    for offer in row["offers"]:
        _with_category(offer)
    return row


@router.get("/groups/{group_id}/history")
def get_group_history(group_id: str, stores: str = Query(default="")):
    history = queries.get_group_history(group_id, resolve_stores(stores))
    if history is None:
        raise HTTPException(404, "product not found")
    return history


# -- similar products ---------------------------------------------------------------

def _similar(result):
    if result is None:
        return {"results": [], "stores": []}
    return result


@router.get("/offers/{ref}/similar")
def get_offer_similar(ref: str, stores: str = Query(default=""), limit: int = Query(default=12, ge=1, le=48)):
    store_ids = resolve_stores(stores)
    try:
        return _similar(queries.similar(store_ids, limit, ref=_enabled_ref(ref)))
    except semantic.SemanticUnavailable as exc:
        raise HTTPException(503, "similar products are temporarily unavailable") from exc


@router.get("/groups/{group_id}/similar")
def get_group_similar(group_id: str, stores: str = Query(default=""), limit: int = Query(default=12, ge=1, le=48)):
    store_ids = resolve_stores(stores)
    try:
        return _similar(queries.similar(store_ids, limit, group_id=group_id))
    except semantic.SemanticUnavailable as exc:
        raise HTTPException(503, "similar products are temporarily unavailable") from exc


# -- statistics -------------------------------------------------------------------------

@router.get("/insights")
def get_insights(stores: str = Query(default=""), home: bool = False):
    """Per-store statistics (index, counts, tiers, channels, weekdays, volatility, inflation)."""
    by_store = {}
    for store_id in resolve_stores(stores):
        data = dict(insights.store_insights(store_id))
        offers = data.pop("top_discounts", [])
        drops = data.pop("price_drops", [])
        trends = data.pop("home_trends", {})
        if home:
            index = data.get("price_index", [])
            data = {k: data[k] for k in ("product_counts", "inflation_30d", "discount_by_weekday") if k in data}
            data["price_index"] = index[-90:]
            data["highlights"] = {"results": drops[:8], "offers": [] if drops else offers[:8], "trends": trends}
        by_store[store_id] = data
    return JSONResponse({"stores": list(by_store), "by_store": by_store})


def _merged_list(stores: str, field: str, sort_field: str, limit: int) -> dict:
    items = []
    store_ids = resolve_stores(stores)
    for store_id in store_ids:
        items.extend(dict(item, store=store_id) for item in insights.store_insights(store_id)[field])
    items.sort(key=lambda item: item[sort_field], reverse=True)
    results = items[:limit]
    # Analytics only needs the values to plot, including for its 500-row report.
    for row in results:
        row.pop("image_url", None)
    return {"stores": store_ids, "results": results}


@router.get("/insights/top-discounts")
def get_top_discounts(stores: str = Query(default=""), limit: int = Query(default=100, ge=1, le=500),
                      latest: bool = False):
    """The deals page can use the last dated report until the next scrape."""
    if not latest:
        return JSONResponse(_merged_list(stores, "top_discounts", "pct_off", limit))
    store_ids = resolve_stores(stores)
    items, dates = [], {}
    for store_id in store_ids:
        report = insights.latest_discounts(store_id)
        rows = report["top_discounts"][:limit]
        dates[store_id] = report["date"]
        items.extend(dict(row, store=store_id) for row in rows)
    items.sort(key=lambda item: item["pct_off"], reverse=True)
    results = items[:limit]
    # Snapshots from before the rollout lack photographs. Read them in one batch
    # per store until the next scheduled report includes the image URLs.
    for store_id in store_ids:
        missing = [row for row in results if row["store"] == store_id and "image_url" not in row]
        if missing:
            offers = queries.adapter_for(store_id).find_by_ids([parse_ref(row["ref"])[1] for row in missing])
            images = {offer["ref"]: offer.get("image_url") for offer in offers}
            for row in missing:
                row["image_url"] = images.get(row["ref"])
    as_of = min((dates[item["store"]] for item in results), default=None)
    return JSONResponse({"stores": store_ids, "as_of": as_of, "results": results},
                        headers={"Cache-Control": "no-store"})


@router.get("/insights/price-drops")
def get_price_drops(stores: str = Query(default=""), limit: int = Query(default=100, ge=1, le=500),
                    with_offers: bool = False):
    """Regular prices lower today than yesterday, biggest drop first."""
    report = _merged_list(stores, "price_drops", "drop_pct", limit)
    if with_offers and not report["results"]:
        # Discounts are a separate measurement, never label them as price cuts.
        report["offers"] = _merged_list(stores, "top_discounts", "pct_off", limit)["results"]
    return JSONResponse(report)


@router.get("/insights/compare")
def get_comparison(stores: str = Query(default="")):
    """Stores compared on the products they all sell (linked by barcode)."""
    store_ids = resolve_stores(stores)
    if len(store_ids) < 2:
        raise HTTPException(400, "comparison needs at least two enabled stores")
    return JSONResponse(insights.comparison(store_ids))

