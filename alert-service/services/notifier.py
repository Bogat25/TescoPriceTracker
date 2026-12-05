"""Resend email delivery for digest emails."""

import asyncio
import logging
import os
from typing import Optional
from urllib.parse import quote, urlsplit

import httpx
import resend
from jinja2 import Environment, FileSystemLoader, select_autoescape

import settings


logger = logging.getLogger(__name__)


_TEMPLATE_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "templates")
_jinja = Environment(
    loader=FileSystemLoader(_TEMPLATE_DIR),
    autoescape=select_autoescape(["html"]),
)


def _huf(value) -> str:
    """Format a forint price the Hungarian way: ``12 190 Ft``."""
    if value is None:
        return "—"
    amount = float(value)
    text = f"{amount:,.0f}" if amount.is_integer() else f"{amount:,.2f}"
    # A non-breaking thousands separator keeps the price on one line.
    return text.replace(",", "\u00a0") + "\u00a0Ft"


_jinja.filters["huf"] = _huf

# Badge colours for the stores the tracker knows; anything else is grey.
_STORE_COLORS = {"tesco": "#00539f", "auchan": "#e2001a"}


_configured = False


def _configure() -> None:
    global _configured
    if not _configured:
        if not settings.RESEND_API_KEY:
            logger.warning("RESEND_API_KEY is not set — emails will fail to send")
        resend.api_key = settings.RESEND_API_KEY
        _configured = True


def product_link(item: dict) -> str:
    """The page on the site that shows this item, as the frontend links it."""
    base = settings.PUBLIC_SITE_URL
    ref = item.get("productId") or ""
    if item.get("groupId"):
        return f"{base}/p/{quote(item['groupId'], safe='')}"
    store, _, store_id = ref.partition(":")
    if store == "tesco" and store_id:
        return f"{base}/products/{quote(store_id, safe='')}"
    return f"{base}/o/{quote(ref, safe='')}"


# Inline product photos: some store CDNs refuse webmail image proxies (Tesco's
# answers Gmail's with 403), so those photos travel in the email as CID parts.
_INLINE_MAX_BYTES = 200_000
_INLINE_MAX_PER_EMAIL = 12
_IMAGE_EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}


def _needs_inline(url: Optional[str]) -> bool:
    if not url:
        return False
    host = (urlsplit(url).hostname or "").lower()
    return host in settings.EMAIL_INLINE_IMAGE_HOSTS


async def fetch_inline_images(urls) -> dict[str, tuple[bytes, str]]:
    """Download the photos that must be embedded. A photo that fails stays a link."""
    wanted = sorted({url for url in urls if _needs_inline(url)})
    if not wanted:
        return {}

    async def _one(client: httpx.AsyncClient, url: str):
        try:
            response = await client.get(url)
        except httpx.HTTPError:
            return url, None
        content_type = response.headers.get("content-type", "").split(";")[0].strip().lower()
        if (
            response.status_code != 200
            or content_type not in _IMAGE_EXTENSIONS
            or len(response.content) > _INLINE_MAX_BYTES
        ):
            return url, None
        return url, (response.content, content_type)

    async with httpx.AsyncClient(timeout=5.0, follow_redirects=True) as client:
        results = await asyncio.gather(*(_one(client, url) for url in wanted))
    images = {url: image for url, image in results if image}
    if len(images) < len(wanted):
        logger.info("Embedded %d of %d product photos; the rest stay links.", len(images), len(wanted))
    return images


def _inline_parts(items: list[dict], images: dict) -> tuple[dict[str, str], list[dict]]:
    """Map each embedded photo URL to its ``cid:`` source and build the attachments."""
    sources: dict[str, str] = {}
    attachments: list[dict] = []
    for item in items:
        url = item.get("imageUrl")
        if url in sources or url not in images or len(sources) >= _INLINE_MAX_PER_EMAIL:
            continue
        content, content_type = images[url]
        content_id = f"product-{len(sources) + 1}"
        sources[url] = f"cid:{content_id}"
        attachments.append({
            "filename": f"{content_id}.{_IMAGE_EXTENSIONS[content_type]}",
            "content": list(content),
            "content_type": content_type,
            "content_id": content_id,
        })
    return sources, attachments


def _view(item: dict, sources: Optional[dict] = None) -> dict:
    old, new = item.get("oldPrice"), item["newPrice"]
    saving = old - new if old and old > new else None
    store = item.get("store") or ""
    return {
        **item,
        "name": item.get("productName") or item.get("productId"),
        "storeLabel": item.get("storeName") or store.capitalize(),
        "storeColor": _STORE_COLORS.get(store, "#4b5563"),
        "saving": saving,
        "link": product_link(item),
        "imageSrc": (sources or {}).get(item.get("imageUrl"), item.get("imageUrl")),
    }


def _render(items: list[dict], demo: bool = False, sources: Optional[dict] = None) -> str:
    views = [_view(item, sources) for item in items]
    biggest = max(views, key=lambda view: view.get("discountPct") or 0, default=None)
    if biggest is not None and not biggest.get("discountPct"):
        biggest = None
    stores = sorted({view["storeLabel"] for view in views if view["storeLabel"]})
    template = _jinja.get_template("email.html")
    return template.render(
        items=views,
        count=len(views),
        biggest=biggest,
        stores=stores,
        demo=demo,
        site_url=settings.PUBLIC_SITE_URL,
    )


def _subject(items: list[dict], demo: bool = False) -> str:
    if len(items) == 1:
        name = items[0].get("productName") or items[0]["productId"]
        subject = f"Price drop: {name}"
    else:
        subject = f"{len(items)} price drops on your watchlist"
    return f"[Demo] {subject}" if demo else subject


async def _send_one(
    email: str,
    items: list[dict],
    demo: bool = False,
    images: Optional[dict] = None,
) -> bool:
    if not settings.RESEND_API_KEY or not settings.RESEND_FROM:
        logger.error("Resend delivery is disabled: sender credentials are incomplete")
        return False
    _configure()

    sources, attachments = _inline_parts(items, images or {})
    params: dict = {
        "from": settings.RESEND_FROM,
        "to": [email],
        "subject": _subject(items, demo),
        "html": _render(items, demo, sources),
    }
    if attachments:
        params["attachments"] = attachments
    if settings.RESEND_REPLY_TO:
        params["reply_to"] = [settings.RESEND_REPLY_TO]

    try:
        # The Resend Python SDK is synchronous; offload to a thread so we don't
        # block the event loop while waiting on its HTTP call.
        await asyncio.to_thread(resend.Emails.send, params)
        return True
    except Exception:
        logger.exception("Resend send failed for %s", email)
        return False


async def send_digests(
    by_user_email: dict[str, list[dict]],
    concurrency: Optional[int] = None,
) -> int:
    """Send one digest email per user. Returns the count of successful sends."""
    if not by_user_email:
        return 0

    # Each photo is downloaded once per trigger, however many digests show it.
    images = await fetch_inline_images(
        item.get("imageUrl") for items in by_user_email.values() for item in items
    )
    sem = asyncio.Semaphore(concurrency or settings.RESEND_CONCURRENCY)

    async def _bounded(email: str, items: list[dict]) -> bool:
        async with sem:
            return await _send_one(email, items, images=images)

    results = await asyncio.gather(
        *(_bounded(email, items) for email, items in by_user_email.items())
    )
    return sum(1 for ok in results if ok)
