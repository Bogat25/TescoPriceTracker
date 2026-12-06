"""Head tags of product pages, for the frontend's nginx to write into the HTML (stores/page_meta.py)."""

from fastapi import APIRouter, Query, Response
from starlette.concurrency import run_in_threadpool

from stores import page_meta
from stores.registry import registry

router = APIRouter(prefix="/api/v1")


def _head(path: str) -> str:
    enabled = registry.enabled()
    names = {store.id: store.name for store in enabled}
    meta = page_meta.page_meta(path, list(names), lambda store_id: names.get(store_id, store_id))
    return page_meta.head_html(meta) if meta else ""


@router.get("/page-meta")
async def head_tags(path: str = Query(max_length=600)):
    """HTML tags for the page at ``path``. An empty answer keeps the page's default head."""
    body = await run_in_threadpool(_head, path)
    if not body:
        return Response(status_code=204)
    # Prices change daily, a few minutes of caching keeps crawls cheap.
    return Response(content=body, media_type="text/html; charset=utf-8",
                    headers={"Cache-Control": "public, max-age=600"})
