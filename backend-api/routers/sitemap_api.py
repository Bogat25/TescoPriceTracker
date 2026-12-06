"""Sitemap files for search engines, served to the public through the frontend's nginx."""

from fastapi import APIRouter, HTTPException, Response
from starlette.concurrency import run_in_threadpool

from stores import sitemap
from stores.registry import registry

router = APIRouter(prefix="/api/v1")

# Crawlers fetch these rarely and the product list changes once a day.
CACHE = {"Cache-Control": "public, max-age=3600"}


def _xml(body: str) -> Response:
    return Response(content=body, media_type="application/xml", headers=CACHE)


@router.get("/sitemap.xml")
async def sitemap_index():
    store_ids = [store.id for store in await run_in_threadpool(registry.enabled)]
    return _xml(await run_in_threadpool(sitemap.index_xml, store_ids))


@router.get("/sitemap/{store_id}-{page}.xml")
async def sitemap_products(store_id: str, page: int):
    if store_id == sitemap.CATEGORY_SITEMAP:
        if page != 1:
            raise HTTPException(404, "sitemap not found")
        store_ids = [store.id for store in await run_in_threadpool(registry.enabled)]
        return _xml(await run_in_threadpool(sitemap.categories_xml, store_ids))
    if not await run_in_threadpool(registry.is_enabled, store_id):
        raise HTTPException(404, "sitemap not found")
    body = await run_in_threadpool(sitemap.products_xml, store_id, page)
    if body is None:
        raise HTTPException(404, "sitemap not found")
    return _xml(body)
