"""Head tags of a product or category page, written into the HTML before it is sent.

The website renders in the browser, so a crawler that does not run JavaScript
(Bing at first, link previews, most AI crawlers) would see every product page
with the home page's title. The frontend's nginx asks this module for the
page's own tags with an SSI include, and the app keeps them up to date once it
runs. The texts match what the app writes itself (product-detail.ts and
compare-page.ts), so a crawler that runs the app sees the same page.
"""

import json
import os
import re
from dataclasses import dataclass
from html import escape
from typing import Callable, Optional
from urllib.parse import quote, unquote

from stores import categories, queries
from stores.ids import InvalidReference, parse_ref

HU_PREFIX = "/hu"
SITE_NAME = "Price Tracker"
ROBOTS = "index, follow, max-image-preview:large"
_GTIN = re.compile(r"^(?:\d{8}|\d{12,14})$")

_CATEGORY = re.compile(r"^/categories/([a-z0-9-]+/[a-z0-9-]+)/?$")

# Product pages and how each names its product: /products/<tpnc> for Tesco's
# own pages, /o/<store:id> for one store's offer, /p/<group> for every store.
_PATHS = (
    (re.compile(r"^/products/([^/]+)/?$"), lambda value: ("offer", f"tesco:{value}")),
    (re.compile(r"^/o/(.+?)/?$"), lambda value: ("offer", value)),
    (re.compile(r"^/p/([^/]+)/?$"), lambda value: ("group", value)),
)


@dataclass
class PageMeta:
    title: str
    description: str
    path: str  # the page path without the language prefix
    lang: str
    robots: str = ROBOTS
    structured_data: Optional[dict] = None


def origin() -> str:
    return os.environ.get("PUBLIC_SITE_URL", "https://price-tracker.gavaller.com").rstrip("/")


def url(path: str, lang: str) -> str:
    return origin() + (HU_PREFIX if lang == "hu" else "") + path


def _price(value: Optional[float]) -> Optional[str]:
    """A price as toLocaleString('hu-HU') writes it: 1299, 12 999 or 1299,5.

    Hungarian groups thousands only from five digits up.
    """
    if value is None:
        return None
    text = f"{value:{',' if abs(value) >= 10_000 else ''}.2f}".rstrip("0").rstrip(".")
    return text.replace(",", " ").replace(".", ",")


def _offer_data(store_name: str, price: Optional[float], offer_url: str) -> dict:
    return {
        "@type": "Offer",
        "price": f"{price:.2f}",
        "priceCurrency": "HUF",
        "url": offer_url,
        "seller": {"@type": "Organization", "name": store_name},
    }


def structured_data(page_url: str, name: str, offers: list, image=None, brand=None, gtin=None,
                    sku=None, category=None) -> Optional[dict]:
    """schema.org Product, built like productStructuredData() in the app.

    ``offers`` is a list of (store name, price, url). Without a price there is
    no Product: Google rejects one that has no offer, review or rating.
    """
    priced = [(store, price, offer_url) for store, price, offer_url in offers if price and price > 0]
    if not priced or not name:
        return None
    items = [_offer_data(store, price, offer_url or page_url) for store, price, offer_url in priced]
    prices = [price for _, price, _ in priced]
    data = {"@context": "https://schema.org", "@type": "Product", "@id": f"{page_url}#product", "url": page_url,
            "name": name}
    if image:
        data["image"] = image
    if brand:
        data["brand"] = {"@type": "Brand", "name": brand}
    if gtin and _GTIN.match(gtin):
        data["gtin"] = gtin
    if sku:
        data["sku"] = sku
    if category:
        data["category"] = category
    data["offers"] = items[0] if len(items) == 1 else {
        "@type": "AggregateOffer",
        "priceCurrency": "HUF",
        "lowPrice": f"{min(prices):.2f}",
        "highPrice": f"{max(prices):.2f}",
        "offerCount": len(items),
        "offers": items,
    }
    return data


def _not_found(path: str, lang: str, category: bool = False) -> PageMeta:
    hu = lang == "hu"
    if category:
        title = f"A kategória nem található | {SITE_NAME}" if hu else f"Category not found | {SITE_NAME}"
        description = "A keresett kategória nem található." if hu else "The requested category could not be found."
    else:
        title = f"A termék nem található | {SITE_NAME}" if hu else f"Product not found | {SITE_NAME}"
        description = "A keresett termék nem található." if hu else "The requested product could not be found."
    return PageMeta(title=title, description=description, path=path, lang=lang, robots="noindex, nofollow")


def _tesco_page(path: str, lang: str, offer: dict) -> PageMeta:
    """/products/<tpnc>, as product-detail.ts describes it."""
    name = (offer.get("name") or offer["store_product_id"]).strip()
    regular = (offer.get("prices") or {}).get("regular")
    price_text = _price(regular)
    if lang == "hu":
        title = f"{name} ára, akciói és ártörténete | {SITE_NAME}"
        description = (f"Kövesd a(z) {name} árát, és hasonlítsd össze az áruházak között ártörténettel, akciókkal és "
                       f"trendekkel.{f' A legutóbb rögzített ár: {price_text} Ft.' if price_text else ''}")
    else:
        title = f"{name} - price history and deals | {SITE_NAME}"
        description = (f"Track {name} and compare its price between stores, with price history, promotions and "
                       f"trends.{f' The latest tracked price is {price_text} Ft.' if price_text else ''}")
    prices = offer.get("prices") or {}
    price = prices.get("promo") or regular
    # The app shows the two top levels, "Tejtermék > Tej".
    category = " > ".join((offer.get("category_path") or [])[:2]) or None
    data = structured_data(url(path, lang), name, [("Tesco", price, offer.get("url"))], image=offer.get("image_url"),
                           brand=offer.get("brand"), sku=offer["store_product_id"], category=category)
    return PageMeta(title, description, path, lang, structured_data=data)


def _compare_page(path: str, lang: str, row: dict, store_name: Callable[[str], str]) -> PageMeta:
    """/o/<ref> and /p/<group>, as compare-page.ts describes them."""
    hu = lang == "hu"
    names = list(dict.fromkeys(store_name(offer["store"]) for offer in row["offers"]))
    stores = (" és " if hu else " and ").join(names)
    name = (row.get("name") or ("Termék" if hu else "Product")).strip()
    best = _price(row.get("best_price"))
    if hu:
        title = f"{name} ára: {stores} | {SITE_NAME}"
        description = (f"Hasonlítsd össze a(z) {name} árát ({stores}) akciókkal, hűségkártyás árakkal és "
                       f"ártörténettel.{f' Már {best} Ft-tól.' if best else ''}")
    else:
        title = f"{name} - price at {stores} | {SITE_NAME}"
        description = (f"Compare the price of {name} at {stores}, with promotions, card prices and price "
                       f"history.{f' From {best} Ft.' if best else ''}")
    offers = [(store_name(offer["store"]), offer.get("effective_price"), offer.get("url")) for offer in row["offers"]]
    data = structured_data(url(path, lang), name, offers, image=row.get("image_url"), brand=row.get("brand"),
                           gtin=row.get("gtin"))
    return PageMeta(title, description, path, lang, structured_data=data)


def _category_page(path: str, lang: str, category_id: str, enabled_stores: list) -> PageMeta:
    """/categories/<group>/<department>, as the product list describes it."""
    entry = next((row for row in categories.mapping().listing(enabled_stores) if row["id"] == category_id), None)
    if entry is None:
        return _not_found(path, lang, category=True)
    name, count = entry["name"], entry["products"]
    if lang == "hu":
        title = f"{name}: árak, akciók és ártörténet | {SITE_NAME}"
        description = (f"{count} termék a(z) {name} kategóriában ({entry['names'][0]}): hasonlítsd össze az "
                       f"áruházak árait, akcióit és ártörténetét.")
    else:
        title = f"{name}: prices, deals and price history | {SITE_NAME}"
        description = (f"Compare the prices, promotions and price history of {count} products in {name} "
                       f"({entry['names'][0]}) across Hungarian stores.")
    return PageMeta(title, description, path, lang)


def _offer_row(offer: dict) -> dict:
    return {
        "name": offer.get("name"), "brand": offer.get("brand"), "gtin": offer.get("gtin"),
        "image_url": offer.get("image_url"), "best_price": offer.get("effective_price"), "offers": [offer],
    }


def page_meta(request_path: str, enabled_stores: list, store_name: Callable[[str], str]) -> Optional[PageMeta]:
    """The head of the product or category page at ``request_path``, or None for any other page.

    ``request_path`` is the address as the visitor requested it, with or
    without /hu and a query string.
    """
    path = unquote(request_path.split("?", 1)[0].split("#", 1)[0])
    lang = "en"
    if path == HU_PREFIX or path.startswith(HU_PREFIX + "/"):
        lang, path = "hu", path[len(HU_PREFIX):] or "/"
    category = _CATEGORY.match(path)
    if category:
        return _category_page(f"/categories/{category.group(1)}", lang, category.group(1), enabled_stores)
    for pattern, target in _PATHS:
        match = pattern.match(path)
        if not match:
            continue
        kind, value = target(match.group(1))
        page_path = _canonical_path(path, kind, value)
        if kind == "group":
            row = queries.get_group(value, enabled_stores)
            return _compare_page(page_path, lang, row, store_name) if row else _not_found(page_path, lang)
        try:
            store_id, _ = parse_ref(value)
        except InvalidReference:
            return _not_found(page_path, lang)
        offer = queries.get_offer(value) if store_id in enabled_stores and store_id in queries.ADAPTERS else None
        if offer is None:
            return _not_found(page_path, lang)
        if path.startswith("/products/"):
            return _tesco_page(page_path, lang, offer)
        return _compare_page(page_path, lang, _offer_row(offer), store_name)
    return None


def _canonical_path(path: str, kind: str, value: str) -> str:
    """The page path as the app links it, so every copy has one canonical URL."""
    if path.startswith("/products/"):
        return f"/products/{quote(value.partition(':')[2], safe='')}"
    if kind == "group":
        return f"/p/{quote(value, safe=':')}"
    return f"/o/{quote(value, safe=':')}"


def head_html(meta: PageMeta) -> str:
    """The tags, in the form SeoService finds and updates them in the browser."""
    canonical = url(meta.path, meta.lang)
    title, description = escape(meta.title), escape(meta.description)
    tags = [
        f"<title>{title}</title>",
        f'<meta name="description" content="{description}">',
        f'<meta name="robots" content="{escape(meta.robots)}">',
        f'<meta property="og:title" content="{title}">',
        f'<meta property="og:description" content="{description}">',
        f'<meta property="og:url" content="{escape(canonical)}">',
        f'<meta property="og:locale" content="{"hu_HU" if meta.lang == "hu" else "en_US"}">',
        f'<meta name="twitter:title" content="{title}">',
        f'<meta name="twitter:description" content="{description}">',
        f'<link rel="canonical" href="{escape(canonical)}">',
    ]
    if not meta.robots.startswith("noindex"):
        for hreflang, lang in (("en", "en"), ("hu", "hu"), ("x-default", "en")):
            tags.append(f'<link rel="alternate" hreflang="{hreflang}" href="{escape(url(meta.path, lang))}" data-hreflang>')
    if meta.structured_data:
        # "<" escaped so a product name can never close the script element.
        payload = json.dumps(meta.structured_data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
        tags.append(f'<script id="page-structured-data" type="application/ld+json">{payload}</script>')
    return "\n  ".join(tags)
