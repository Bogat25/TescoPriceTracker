"""Head tags written into product pages before the app runs."""

import importlib.util
import json
import re
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from stores import categories, page_meta, queries
from stores.categories import Mapping
from stores.offers import build_offer, prices
from stores.registry import StoreRegistry

ROUTER_FILE = Path(__file__).resolve().parents[1] / "backend-api" / "routers" / "page_meta_api.py"
SPEC = importlib.util.spec_from_file_location("backend_page_meta_api", ROUTER_FILE)
page_meta_api = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(page_meta_api)

NAMES = {"tesco": "Tesco", "auchan": "Auchan"}


def offer(store, product_id, name, regular, promo=None, gtin=None):
    return build_offer(store_id=store, store_product_id=product_id, name=name, gtin=gtin, brand="Pilos",
                       image_url=f"https://img.example/{product_id}.jpg", category_path=["Tejtermék", "Tej"],
                       price_set=prices(regular=regular, promo=promo), url=f"https://{store}.example/{product_id}")


@pytest.fixture
def catalogue(monkeypatch):
    offers = {
        "tesco:100": offer("tesco", "100", "Pilos tej 1 l", 12999, promo=11499, gtin="5998200000017"),
        "auchan:a/1": offer("auchan", "a/1", 'Tej <b>"friss"</b>', 389.5, gtin="5998200000017"),
    }
    monkeypatch.setattr(queries, "get_offer", lambda ref: offers.get(ref))
    monkeypatch.setattr(queries, "get_group", lambda group_id, stores: queries.make_row(
        [o for o in offers.values() if o["group_id"] == group_id and o["store"] in stores], stores)
        if group_id == "g:5998200000017" else None)
    monkeypatch.setenv("PUBLIC_SITE_URL", "https://prices.example")
    monkeypatch.setattr(categories, "mapping", lambda: Mapping({
        "tejtermek-tojas/tej": {"names": ["Tejtermék, tojás", "Tej"], "counts": {"tesco": 30, "auchan": 12}},
    }, {}))
    return offers


def meta(path, stores=("tesco", "auchan")):
    return page_meta.page_meta(path, list(stores), lambda store_id: NAMES[store_id])


def test_other_pages_keep_the_default_head(catalogue):
    for path in ("/", "/hu", "/products", "/hu/statistics", "/products/1/extra", "/categories", "/hu/categories"):
        assert meta(path) is None


def test_tesco_product_page_matches_the_app(catalogue):
    page = meta("/products/100?utm=x")
    assert page.title == "Pilos tej 1 l - price history and deals | Price Tracker"
    assert page.description.endswith("The latest tracked price is 12 999 Ft.")
    assert page.path == "/products/100" and page.lang == "en"
    data = page.structured_data
    assert data["url"] == "https://prices.example/products/100"
    assert data["offers"]["price"] == "11499.00" and data["offers"]["seller"]["name"] == "Tesco"
    assert data["sku"] == "100" and data["category"] == "Tejtermék > Tej"


def test_hungarian_page_speaks_hungarian(catalogue):
    page = meta("/hu/products/100")
    assert page.title == "Pilos tej 1 l ára, akciói és ártörténete | Price Tracker"
    assert page.lang == "hu" and page.structured_data["url"] == "https://prices.example/hu/products/100"
    html = page_meta.head_html(page)
    assert '<link rel="canonical" href="https://prices.example/hu/products/100">' in html
    assert 'hreflang="en" href="https://prices.example/products/100"' in html
    assert 'og:locale" content="hu_HU"' in html


def test_offer_and_group_pages_name_their_stores(catalogue):
    single = meta("/o/auchan:a%2F1")
    assert single.path == "/o/auchan:a%2F1"
    assert single.description.endswith("From 389,5 Ft.")
    group = meta("/hu/p/g:5998200000017")
    assert group.title == "Pilos tej 1 l ára: Auchan és Tesco | Price Tracker"
    offers = group.structured_data["offers"]
    assert offers["@type"] == "AggregateOffer" and offers["lowPrice"] == "389.50" and offers["offerCount"] == 2


def test_category_pages_name_the_category(catalogue):
    page = meta("/hu/categories/tejtermek-tojas/tej/")
    assert page.title == "Tej: árak, akciók és ártörténet | Price Tracker"
    assert page.description.startswith("42 termék a(z) Tej kategóriában (Tejtermék, tojás)")
    assert page.path == "/categories/tejtermek-tojas/tej" and page.structured_data is None
    assert meta("/categories/tejtermek-tojas/tej", stores=["auchan"]).description.startswith(
        "Compare the prices, promotions and price history of 12 products in Tej")
    for path in ("/categories/tejtermek-tojas/sajt", "/categories/tejtermek-tojas/tej"):
        stores = ["spar"] if path.endswith("tej") else ["tesco"]
        missing = meta(path, stores=stores)
        assert missing.robots == "noindex, nofollow" and missing.title.startswith("Category not found")


def test_missing_or_disabled_products_are_not_indexed(catalogue):
    for path in ("/products/999", "/o/nope", "/o/spar:1", "/p/g:123"):
        assert meta(path).robots == "noindex, nofollow"
    assert meta("/products/100", stores=["auchan"]).robots == "noindex, nofollow"
    assert "hreflang" not in page_meta.head_html(meta("/products/999"))


def test_product_text_cannot_break_out_of_the_tags(catalogue):
    html = page_meta.head_html(meta("/o/auchan:a/1"))
    assert "<b>" not in html
    assert "&lt;b&gt;&quot;friss&quot;" in html
    script = re.search(r'<script id="page-structured-data" type="application/ld\+json">(.*)</script>', html).group(1)
    assert "<" not in script
    assert json.loads(script)["name"] == 'Tej <b>"friss"</b>'


def test_hungarian_prices_group_from_five_digits():
    assert [page_meta._price(v) for v in (999, 1299, 1299.5, 12999, 1234567.25)] == [
        "999", "1299", "1299,5", "12 999", "1 234 567,25"]


class Switches:
    def __init__(self, docs):
        self.docs = docs

    def find(self, _query):
        return self.docs

    def update_one(self, *_args, **_kwargs):
        pass


def test_api_answers_html_or_nothing(catalogue, monkeypatch):
    monkeypatch.setattr(page_meta_api, "registry", StoreRegistry(lambda: Switches([])))
    app = FastAPI()
    app.include_router(page_meta_api.router)
    client = TestClient(app)

    found = client.get("/api/v1/page-meta", params={"path": "/hu/products/100"})
    assert found.status_code == 200
    assert found.headers["content-type"].startswith("text/html")
    assert found.text.startswith("<title>Pilos tej 1 l ára")

    assert client.get("/api/v1/page-meta", params={"path": "/statistics"}).status_code == 204
    assert client.get("/api/v1/page-meta").status_code == 422
