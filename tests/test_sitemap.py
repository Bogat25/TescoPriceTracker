"""The product sitemap: one page per tracked product, split into files."""

import importlib.util
from pathlib import Path
from xml.etree import ElementTree

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from stores import sitemap
from stores.registry import StoreRegistry

NS = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}

ROUTER_FILE = Path(__file__).resolve().parents[1] / "backend-api" / "routers" / "sitemap_api.py"
SPEC = importlib.util.spec_from_file_location("backend_sitemap_api", ROUTER_FILE)
sitemap_api = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(sitemap_api)


class Cursor:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, key, direction):
        self.docs = sorted(self.docs, key=lambda doc: doc[key], reverse=direction < 0)
        return self

    def skip(self, count):
        self.docs = self.docs[count:]
        return self

    def limit(self, count):
        self.docs = self.docs[:count]
        return self

    def __iter__(self):
        return iter(self.docs)


class Products:
    def __init__(self, ids):
        self.ids = ids

    def estimated_document_count(self):
        return len(self.ids)

    def find(self, _query, _projection):
        return Cursor([{"_id": product_id} for product_id in self.ids])


class Switches:
    def __init__(self, docs):
        self.docs = docs

    def find(self, _query):
        return self.docs

    def update_one(self, *_args, **_kwargs):
        pass


@pytest.fixture
def stores(monkeypatch):
    tesco = Products([f"{n:09d}" for n in range(1, 6)])
    auchan = Products(["a/1", "b&2"])
    monkeypatch.setattr(sitemap, "COLLECTIONS", {"tesco": lambda: tesco, "auchan": lambda: auchan})
    monkeypatch.setattr(sitemap, "PAGE_SIZE", 2)
    monkeypatch.setenv("PUBLIC_SITE_URL", "https://prices.example/")
    return tesco, auchan


def locations(xml: str) -> list:
    return [node.text for node in ElementTree.fromstring(xml).findall(".//s:loc", NS)]


def test_index_lists_static_pages_and_every_product_file(stores):
    assert locations(sitemap.index_xml(["tesco", "auchan", "unknown"])) == [
        "https://prices.example/sitemap-pages.xml",
        "https://prices.example/sitemaps/tesco-1.xml",
        "https://prices.example/sitemaps/tesco-2.xml",
        "https://prices.example/sitemaps/tesco-3.xml",
        "https://prices.example/sitemaps/auchan-1.xml",
    ]


def test_product_pages_link_each_store_to_its_own_page_type(stores):
    assert locations(sitemap.products_xml("tesco", 3)) == [
        "https://prices.example/products/000000005",
        "https://prices.example/hu/products/000000005",
    ]
    # Product ids are escaped for the URL and for XML.
    xml = sitemap.products_xml("auchan", 1)
    assert "b%262" in xml and "&2" not in xml
    assert locations(xml) == [
        "https://prices.example/o/auchan:a%2F1",
        "https://prices.example/hu/o/auchan:a%2F1",
        "https://prices.example/o/auchan:b%262",
        "https://prices.example/hu/o/auchan:b%262",
    ]


def test_missing_pages_and_stores_have_no_sitemap(stores):
    assert sitemap.products_xml("tesco", 4) is None
    assert sitemap.products_xml("tesco", 0) is None
    assert sitemap.products_xml("spar", 1) is None


def test_empty_store_still_has_one_valid_file(stores, monkeypatch):
    monkeypatch.setattr(sitemap, "COLLECTIONS", {"tesco": lambda: Products([])})
    assert sitemap.page_count("tesco") == 1
    assert locations(sitemap.products_xml("tesco", 1)) == []


@pytest.fixture
def client(stores, monkeypatch):
    monkeypatch.setattr(sitemap_api, "registry", StoreRegistry(lambda: Switches([{"_id": "tesco", "enabled": False}])))
    app = FastAPI()
    app.include_router(sitemap_api.router)
    return TestClient(app)


def test_api_serves_xml_for_enabled_stores_only(client):
    index = client.get("/api/v1/sitemap.xml")
    assert index.status_code == 200
    assert index.headers["content-type"].startswith("application/xml")
    assert "tesco-1" not in index.text and "auchan-1" in index.text

    assert client.get("/api/v1/sitemap/auchan-1.xml").status_code == 200
    assert client.get("/api/v1/sitemap/tesco-1.xml").status_code == 404
    assert client.get("/api/v1/sitemap/auchan-9.xml").status_code == 404
    assert client.get("/api/v1/sitemap/auchan-x.xml").status_code == 422
