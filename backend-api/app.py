import logging
import os
import threading
from datetime import datetime
from fastapi import Depends, FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware

from cors_policy import cors_kwargs
from fastapi.responses import JSONResponse
from mongo import database_manager as db
from mongo import stats_manager
from recommendation_engine import get_recommendations, get_cold_start_recommendations
import uvicorn

from logging_setup import setup_logging, correlation_middleware
from routers.internal_catalog import router as internal_catalog_router
from routers.page_meta_api import router as page_meta_router
from routers.sitemap_api import router as sitemap_router
from routers.stores_api import (report_results, resolve_category, resolve_stores, router as stores_router,
                                search_engine_middleware, tesco_switch_middleware)
from auth import current_user, optional_current_user
from stores import categories, insights
from stores import recommendations as store_recommendations
from stores.auchan import repository as auchan_repository
from stores.registry import registry

setup_logging()
logger = logging.getLogger(__name__)

app = FastAPI(title="Price Tracker API", version="2.0", default_response_class=JSONResponse)
app.include_router(internal_catalog_router)
app.include_router(stores_router)
app.include_router(sitemap_router)
app.include_router(page_meta_router)

app.middleware("http")(tesco_switch_middleware())
app.middleware("http")(search_engine_middleware())
# Registered last so it runs first: every later middleware/handler logs with the IDs.
app.middleware("http")(correlation_middleware())

app.add_middleware(CORSMiddleware, **cors_kwargs(["GET", "POST", "DELETE"]))

@app.on_event("startup")
def startup_event():
    db.init_db()
    registry.seed()
    auchan_repository.ensure_indexes()
    categories.ensure_indexes()
    threading.Thread(target=insights.warm_comparison, daemon=True).start()
    # Backfill pre-thumbnail mappings once. Later rebuilds run after scraping.
    if db.get_database()[categories.COLLECTION].find_one({"kind": "category", "image_week": {"$exists": False}}):
        threading.Thread(target=categories.rebuild_safely, daemon=True).start()

@app.get("/health")
@app.get("/api/v1/health")
def health_check():
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Cache helper
# ---------------------------------------------------------------------------

def _get_stat(key: str, compute_fn, *args):
    """Read from stats_cache; compute on-demand and store if missing."""
    data = db.get_cached_stat(key)
    if data is None:
        data = compute_fn(*args)
        db.set_cached_stat(key, data)
    return data


# ---------------------------------------------------------------------------
# v1 Product endpoints
# ---------------------------------------------------------------------------

@app.get("/api/v1/products")
def list_product_ids(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=500),
):
    """Return a paginated list of all product TPNCs."""
    return db.get_all_product_ids(skip=skip, limit=limit)


@app.get("/api/v1/products/browse")
def browse_products(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=500),
    sort_by: str = Query(default="name", regex="^(name|price|discount)$"),
    sort_dir: str = Query(default="asc", regex="^(asc|desc)$"),
):
    """Return paginated product summaries for the catalogue view (no price history)."""
    return db.browse_products(skip=skip, limit=limit, sort_by=sort_by, sort_dir=sort_dir)


@app.get("/api/v1/products/search")
def search_products(
    response: Response,
    q: str = Query(default="", min_length=1),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=500),
):
    """Full-text / regex search. Returns paged results with current price."""
    return report_results(response, db.search_products(q, skip=skip, limit=limit))


_SLIM_FIELDS = {"tpnc", "name", "default_image_url", "last_scraped_price",
                "pack_size_value", "pack_size_unit", "unit_of_measure", "brand_name"}


@app.get("/api/v1/products/search/slim")
def search_products_slim(
    response: Response,
    q: str = Query(default="", min_length=1),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=500),
):
    """Like /search but returns only the fields needed to render search-result cards."""
    full = db.search_products(q, skip=skip, limit=limit)
    slim_results = [{k: v for k, v in r.items() if k in _SLIM_FIELDS} for r in full["results"]]
    return report_results(response, {"results": slim_results, "total": full["total"], "skip": full["skip"], "limit": full["limit"]})


@app.get("/api/v1/products/catalogue/search")
def catalogue_search_products(
    response: Response,
    q: str = Query(default="", min_length=1),
    super_department: str = Query(default=""),
    department: str = Query(default=""),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=64, ge=1, le=200),
):
    """Category-aware search for the Product Catalogue page.

    Respects the active super_department / department filter pills so results
    stay within the currently selected category.
    """
    return report_results(response, db.search_products_with_category(
        q,
        super_department=super_department or None,
        department=department or None,
        skip=skip,
        limit=limit,
    ))


@app.get("/api/v1/products/{tpnc}/trend")
def get_product_trend(tpnc: str):
    """Price trend for a single product — cheap, computed on-demand.

    Returns {tpnc, name, history: [{date, normal, discount, clubcard}]}
    """
    prod = db.get_product(tpnc)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    history = list(reversed(prod.get("price_history", [])))
    return {
        "tpnc":    tpnc,
        "name":    prod.get("name"),
        "history": history,
    }


@app.get("/api/v1/products/{tpnc}/history")
def get_product_history(tpnc: str):
    """Return price history as {tpnc, points:[{timestamp, price}]} for charting."""
    if not db.product_exists(tpnc):
        raise HTTPException(status_code=404, detail="Product not found")
    raw = list(reversed(db.get_price_history(tpnc)))  # oldest → newest
    points = []
    for entry in raw:
        normal = entry.get("normal")
        if normal and normal.get("price") is not None:
            points.append({"timestamp": entry.get("date", ""), "price": normal["price"]})
    return {"tpnc": tpnc, "points": points}


@app.get("/api/v1/products/{tpnc}/stats")
def get_product_stats(tpnc: str):
    """Return price stats. Flat min/max/avg/current (normal channel primary) plus per-category breakdown."""
    stats = db.get_product_stats(tpnc)
    if not stats:
        raise HTTPException(status_code=404, detail="Product not found")
    primary = stats.get("normal") or stats.get("discount") or stats.get("clubcard") or {}
    return {
        "tpnc": stats["tpnc"],
        "min": primary.get("min_price"),
        "max": primary.get("max_price"),
        "avg": primary.get("avg_price"),
        "current": primary.get("current_price"),
        "pointCount": stats.get("total_days"),
        "name": stats.get("name"),
        "first_date": stats.get("first_date"),
        "last_date": stats.get("last_date"),
        "normal": stats.get("normal"),
        "discount": stats.get("discount"),
        "clubcard": stats.get("clubcard"),
    }


def _daily_to_channel_history(history_list: list) -> dict:
    """Transform [{date, normal:{price,...}, ...}] → {normal:[...], discount:[...], clubcard:[...]}."""
    channels: dict = {"normal": [], "discount": [], "clubcard": []}
    for entry in history_list:
        date_str = entry.get("date", "")
        for channel in channels:
            ch_data = entry.get(channel)
            if ch_data and ch_data.get("price") is not None:
                channels[channel].append({
                    "price": ch_data["price"],
                    "unit_price": ch_data.get("unit_price"),
                    "unit_measure": ch_data.get("unit_measure"),
                    "start_date": date_str,
                    "end_date": date_str,
                    "promo_id": ch_data.get("promo_id"),
                    "promo_desc": ch_data.get("promo_desc"),
                })
    return channels


@app.get("/api/v1/products/{tpnc}")
def get_product(tpnc: str):
    """Return lightweight product document for the browser extension."""
    prod = db.get_product(tpnc)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    
    raw_history = prod.get("price_history", []) or []
    if isinstance(raw_history, list):
        history = _daily_to_channel_history(raw_history)
    else:
        history = {"normal": [], "discount": [], "clubcard": []}
        
    # Inject the numeric current price (extracted from price_history) so the
    # frontend's parsePrice() can parse it. The stored last_scraped_price field
    # is a scrape-timestamp string, not a price number.
    price_info = db._extract_price_details(prod)
    return {
        "tpnc": prod.get("tpnc"),
        "name": prod.get("name"),
        "unit_of_measure": prod.get("unit_of_measure"),
        "default_image_url": prod.get("default_image_url"),
        "pack_size_value": prod.get("pack_size_value"),
        "pack_size_unit": prod.get("pack_size_unit"),
        "last_scraped_price": price_info.get("last_scraped_price"),
        "discount_price": price_info.get("discount_price"),
        "clubcard_price": price_info.get("clubcard_price"),
        "unit_price": price_info.get("unit_price"),
        "unit_measure": price_info.get("unit_measure"),
        "price_history": history
    }

@app.get("/api/v1/products/{tpnc}/detailed")
def get_product_detailed(tpnc: str):
    """Return full rich product document for the web frontend."""
    prod = db.get_product(tpnc)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    prod.pop("_id", None)
    # Inject numeric current price before popping price_history
    price_info = db._extract_price_details(prod)
    prod.update(price_info)
    raw_history = prod.pop("price_history", []) or []
    if isinstance(raw_history, list):
        prod["price_history"] = _daily_to_channel_history(raw_history)
    else:
        prod["price_history"] = {"normal": [], "discount": [], "clubcard": []}
    return prod


# ---------------------------------------------------------------------------
# v1 Platform-wide statistics (served from stats_cache)
# ---------------------------------------------------------------------------

@app.get("/api/v1/stats/price-index")
def stats_price_index():
    """Daily platform price index normalized to 100 at the earliest tracked date."""
    return _get_stat("price_index", stats_manager.compute_price_index)


@app.get("/api/v1/stats/product-volume")
def stats_product_volume():
    """Total, active today, and historical-only product counts."""
    return _get_stat("product_counts", stats_manager.compute_product_counts)


@app.get("/api/v1/stats/price-tiers")
def stats_price_tiers():
    """Count of products in each price tier based on latest normal price."""
    return _get_stat("price_tiers", stats_manager.compute_price_tiers)


@app.get("/api/v1/stats/category-diff")
def stats_category_diff():
    """Avg normal / discount / clubcard prices and % differences."""
    return _get_stat("category_diff", stats_manager.compute_category_diff)


@app.get("/api/v1/stats/top-discounts")
def stats_top_discounts(date: str = Query(default=None)):
    """All discounted products on a given date, grouped by % off (desc).

    Defaults to today. Pass ?date=YYYY-MM-DD for a historical date.
    Historical dates are computed on-demand (not pre-cached).
    """
    if date is None:
        date = datetime.now().strftime("%Y-%m-%d")
    cache_key = f"top_discounts_{date}"
    return _get_stat(cache_key, stats_manager.compute_top_discounts, date)


@app.get("/api/v1/stats/best-shopping-day")
def stats_best_shopping_day():
    """The single date historically with the highest total discount savings."""
    return _get_stat("best_shopping_day", stats_manager.compute_best_shopping_day)


@app.get("/api/v1/stats/discount-by-weekday")
def stats_discount_by_weekday():
    """Average discount % and event count per weekday (Mon–Sun)."""
    return _get_stat("discount_by_weekday", stats_manager.compute_discount_by_weekday)


@app.get("/api/v1/stats/volatility")
def stats_volatility():
    """Price volatility index per price tier (std-dev of last 30 days)."""
    return _get_stat("volatility_index", stats_manager.compute_volatility_index)


@app.get("/api/v1/stats/global-avg")
def stats_global_avg():
    """Mean of all products' latest normal price."""
    return _get_stat("global_avg", stats_manager.compute_global_avg)


@app.get("/api/v1/stats/inflation/30d")
def stats_inflation_30d():
    """% change in platform avg price between today and 30 days ago."""
    return _get_stat("inflation_30d", stats_manager.compute_inflation_30d)


@app.get("/api/v1/stats/price-drops/today")
def stats_price_drops_today():
    """Products whose normal price dropped today vs yesterday, sorted by drop %."""
    return _get_stat("price_drops_today", stats_manager.compute_price_drops_today)


# ---------------------------------------------------------------------------
# v1 Recommendations
# ---------------------------------------------------------------------------

@app.get("/api/v1/recommended/cold")
def get_recommended_rows_cold(
    stores: str = Query(default=""),
    category: str = Query(default=""),
    limit: int = Query(default=48, ge=1, le=100),
):
    """The biggest current discounts across the selected stores (and category), as product rows."""
    return store_recommendations.rows(resolve_stores(stores), limit, category=resolve_category(category))


@app.get("/api/v1/recommended/personalized")
def get_recommended_rows_personalized(
    stores: str = Query(default=""),
    category: str = Query(default=""),
    limit: int = Query(default=48, ge=1, le=100),
    user: dict = Depends(current_user),
):
    """Picks similar to the user's alerts, then discounts, for the selected stores.

    With a category, both the picks and the discounts stay inside it. Kept
    outside /recommendations so it still answers while any single store is
    disabled; without vectors the picks fall back to discounts.
    """
    from recommendation_engine import get_user_alert_details

    store_ids = resolve_stores(stores)
    category_id = resolve_category(category)
    result = store_recommendations.rows(store_ids, limit, get_user_alert_details(user["sub"]), category_id)
    logger.info("store recommendations: type=%s personalized_count=%d count=%d category=%s",
                result["type"], result["personalized_count"], len(result["results"]), category_id or "-")
    return result


@app.get("/api/v1/recommendations/cold")
def get_cold_recommendations(
    limit: int = Query(default=100, ge=1, le=200),
):
    """Cold-start recommendations — top discounted products globally.

    Call this when the user is NOT signed in. The URL path itself is the
    signal in logs that no personalization was attempted.
    """
    coll = db.get_db()
    recs = get_cold_start_recommendations(coll, limit=limit)
    return {"recommendations": recs, "type": "cold_start",
            "personalized_count": 0, "count": len(recs)}


@app.get("/api/v1/recommendations/personalized")
def get_personalized_recommendations(
    limit: int = Query(default=100, ge=1, le=200),
    user: dict = Depends(current_user),
):
    """Personalized recommendations for an authenticated user.

    Identity is derived from the verified Bearer token, never from query data.
    Falls back to cold-start internally only if the user has no alerts or
    Qdrant has no vectors for their products.
    """
    user_id = user["sub"]
    logger.info("personalized recommendation requested; limit=%d", limit)
    coll = db.get_db()
    result = get_recommendations(coll, user_id=user_id, limit=limit)
    logger.info("personalized: type=%s personalized_count=%d count=%d",
                result.get("type"), result.get("personalized_count", 0), result.get("count", 0))
    return result


@app.get("/api/v1/recommendations")
def get_product_recommendations(
    user_id: str = Query(default=None, alias="userId"),
    limit: int = Query(default=100, ge=1, le=200),
    user: dict | None = Depends(optional_current_user),
):
    """Legacy unified endpoint — prefer /cold or /personalized instead.

    Kept for backwards compatibility with the browser extension and any
    external consumers. Internally routes to the same logic.
    """
    if user_id:
        if user is None:
            raise HTTPException(status_code=401, detail="authentication required for personalization")
        if user_id != user["sub"]:
            raise HTTPException(status_code=403, detail="userId does not match authenticated user")
        resolved_user_id = user["sub"]
    else:
        resolved_user_id = None
    logger.info("legacy recommendation requested; personalized=%s limit=%d", bool(resolved_user_id), limit)
    coll = db.get_db()
    result = get_recommendations(coll, user_id=resolved_user_id, limit=limit)
    logger.info("recommendations (legacy): type=%s personalized_count=%d count=%d",
                result.get("type"), result.get("personalized_count", 0), result.get("count", 0))
    return result


@app.get("/api/v1/recommendations/debug")
def debug_recommendations(
    user: dict = Depends(current_user),
):
    """Pipeline diagnostic — returns every intermediate step result.

    Use this to verify the full recommendation pipeline without needing
    to read Docker logs. Does NOT return hydrated products.
    """
    from recommendation_engine import (
        get_user_alert_details,
        resolve_product_categories,
        rank_top_categories,
        allocate_slots,
        resolve_alert_products,
        _get_qdrant,
        QDRANT_COLLECTION,
    )
    steps: dict = {}

    user_id = user["sub"]

    # Step 1 — alert details
    alert_details = resolve_alert_products(get_user_alert_details(user_id), db.get_db())
    steps["alert_details_count"] = len(alert_details)
    steps["alert_details_sample"] = alert_details[:5]

    if not alert_details:
        steps["stopped_at"] = "no_alerts"
        return {"pipeline": "stopped_at_no_alerts", "steps": steps}

    alerted_ids = list({a["productId"] for a in alert_details})
    steps["distinct_alerted_product_ids"] = alerted_ids

    # Step 2 — resolve categories from Qdrant
    category_map = resolve_product_categories(alerted_ids)
    steps["category_map"] = category_map

    if not category_map:
        steps["stopped_at"] = "no_qdrant_vectors"
        return {"pipeline": "stopped_at_no_qdrant_vectors", "steps": steps}

    # Step 3 — top categories
    top_categories = rank_top_categories(alert_details, category_map, top_n=5)
    steps["top_categories"] = [
        {"category": cat, "product_ids": pids} for cat, pids in top_categories
    ]

    # Step 4 — slot allocation
    n = len(top_categories)
    slots = allocate_slots(n, total=100)
    steps["slot_allocation"] = slots

    # Quick Qdrant collection info
    try:
        qdrant = _get_qdrant()
        info = qdrant.get_collection(QDRANT_COLLECTION)
        steps["qdrant_collection"] = {
            "points_count": info.points_count,
            "vectors_count": info.vectors_count,
            "status": str(info.status),
        }
    except Exception as e:
        steps["qdrant_collection_error"] = str(e)

    return {"pipeline": "ok", "steps": steps}


# ---------------------------------------------------------------------------
# Legacy shim (browser extension compatibility)
# ---------------------------------------------------------------------------

@app.get("/{tpnc}.json")
def get_legacy_product_json(tpnc: str):
    """Compatibility shim for the existing browser extension."""
    prod = db.get_product(tpnc)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    prod.pop("_id", None)
    return prod


if __name__ == "__main__":
    uvicorn.run(
        "app:app",
        host="0.0.0.0",
        port=int(os.getenv("API_PUBLIC_PORT", "50202")),
    )
