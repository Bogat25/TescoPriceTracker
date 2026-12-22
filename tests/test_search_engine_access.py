"""What search engines may read: the data pages are built from, but not as results of its own."""

import importlib.util
from pathlib import Path
from urllib.robotparser import RobotFileParser

import pytest
from fastapi import FastAPI, Response
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("backend_stores_api_search", ROOT / "backend-api" / "routers" / "stores_api.py")
stores_api = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(stores_api)

ROBOTS = (ROOT / "frontend" / "public" / "robots.txt").read_text(encoding="utf-8")
SITE = "https://price-tracker.gavaller.com"


def longest_match(path: str) -> bool:
    """Google's and Bing's reading: the longest matching rule wins, Allow on a tie."""
    rules = [line.split(":", 1) for line in ROBOTS.splitlines() if line.startswith(("Allow:", "Disallow:"))]
    matching = [(len(rule.strip()), kind == "Allow") for kind, rule in rules if path.startswith(rule.strip())]
    return max(matching)[1] if matching else True


def first_match(path: str) -> bool:
    parser = RobotFileParser()
    parser.parse(ROBOTS.splitlines())
    return parser.can_fetch("SomeBot", SITE + path)


@pytest.mark.parametrize("allowed", [longest_match, first_match])
def test_crawlers_can_load_what_a_page_shows(allowed):
    for path in ("/", "/hu/products/100", "/api/prices/stores", "/api/prices/offers/tesco%3A100",
                 "/api/prices/products/100/detailed", "/sitemap.xml", "/runtime-config.js"):
        assert allowed(path), path
    for path in ("/api/alerts/mine", "/api/tesco/products", "/auth/login", "/auth/userinfo"):
        assert not allowed(path), path


def test_json_answers_stay_out_of_search_results():
    app = FastAPI()
    app.middleware("http")(stores_api.search_engine_middleware())

    @app.get("/data")
    def data():
        return {"price": 1}

    @app.get("/sitemap.xml")
    def sitemap():
        return Response("<urlset/>", media_type="application/xml")

    client = TestClient(app)
    assert client.get("/data").headers["x-robots-tag"] == "noindex"
    assert client.get("/missing").headers["x-robots-tag"] == "noindex"
    assert "x-robots-tag" not in client.get("/sitemap.xml").headers
