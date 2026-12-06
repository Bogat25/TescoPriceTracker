"""Product pages for the public sitemap.

Every tracked product has its own page on the website, so search engines can
send someone looking for a product's price straight to it. The frontend's nginx
serves these files at ``/sitemap.xml`` and ``/sitemaps/<store>-<page>.xml``.

Product URLs carry no ``<lastmod>``: a daily scrape touches every product, so
the date would say "changed today" for all of them and search engines would
learn to ignore it.
"""

import math
import os
from typing import Callable, Optional
from urllib.parse import quote
from xml.sax.saxutils import escape

from stores import categories, tesco
from stores.auchan import repository as auchan_repository

PAGE_SIZE = 10_000  # products per file: with both languages 20,000 URLs, under the 50,000 limit
# Every product page exists in English and, under /hu, in Hungarian.
LANGUAGE_PREFIXES = ("", "/hu")
STATIC_SITEMAP = "/sitemap-pages.xml"
CATEGORY_SITEMAP = "categories"  # /sitemaps/categories-1.xml

# Each store's product collection and the page its products open on. Tesco keeps
# the original /products/<tpnc> pages, other stores use the neutral offer page.
COLLECTIONS: dict[str, Callable] = {
    "tesco": tesco._collection,
    "auchan": auchan_repository.products,
}
PATHS: dict[str, Callable[[str], str]] = {
    "tesco": lambda product_id: f"/products/{quote(product_id, safe='')}",
    "auchan": lambda product_id: f"/o/auchan:{quote(product_id, safe='')}",
}


def origin() -> str:
    return os.environ.get("PUBLIC_SITE_URL", "https://price-tracker.gavaller.com").rstrip("/")


def page_count(store_id: str) -> int:
    total = COLLECTIONS[store_id]().estimated_document_count()
    return max(1, math.ceil(total / PAGE_SIZE))


def index_xml(store_ids: list) -> str:
    """The sitemap index: the static pages, then every product page file."""
    base = origin()
    locations = [base + STATIC_SITEMAP]
    if categories.mapping().listing(store_ids):
        locations.append(f"{base}/sitemaps/{CATEGORY_SITEMAP}-1.xml")
    for store_id in store_ids:
        if store_id in COLLECTIONS:
            locations += [f"{base}/sitemaps/{store_id}-{page}.xml" for page in range(1, page_count(store_id) + 1)]
    entries = "".join(f"  <sitemap><loc>{escape(loc)}</loc></sitemap>\n" for loc in locations)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{entries}</sitemapindex>\n"
    )


def _urlset(locations) -> str:
    entries = "".join(f"  <url><loc>{escape(loc)}</loc></url>\n" for loc in locations)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{entries}</urlset>\n"
    )


def categories_xml(store_ids: list) -> str:
    """Every category page the enabled stores have products in, in both languages."""
    base = origin()
    return _urlset(
        f"{base}{prefix}/categories/{row['id']}"
        for row in categories.mapping().listing(store_ids)
        for prefix in LANGUAGE_PREFIXES
    )


def products_xml(store_id: str, page: int) -> Optional[str]:
    """One page of a store's product URLs, or None when the page does not exist."""
    if store_id not in COLLECTIONS or page < 1 or page > page_count(store_id):
        return None
    cursor = (
        COLLECTIONS[store_id]()
        .find({}, {"_id": 1})
        .sort("_id", 1)
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
    )
    base, path = origin(), PATHS[store_id]
    return _urlset(base + prefix + path(str(doc["_id"])) for doc in cursor for prefix in LANGUAGE_PREFIXES)
