"""Store-neutral API routes and the Tesco switch for legacy endpoints."""

import importlib.util
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from stores import offers
from stores.registry import StoreRegistry


ROUTER_FILE = Path(__file__).resolve().parents[1] / "backend-api" / "routers" / "stores_api.py"
SPEC = importlib.util.spec_from_file_location("backend_stores_api", ROUTER_FILE)
stores_api = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(stores_api)


class Collection:
    def __init__(self, docs):
        self.docs = {doc["_id"]: doc for doc in docs}

    def find(self, _query):
        return list(self.docs.values())

    def update_one(self, *_args, **_kwargs):
        pass


def make_offer(store, product_id, name):
    return offers.build_offer(store_id=store, store_product_id=product_id, name=name,
                              price_set=offers.prices(regular=100))


class Queries:
    ADAPTERS = {"tesco": object(), "auchan": object()}
    WindowTooLarge = stores_api.queries.WindowTooLarge

    def __init__(self):
        self.calls = []
        self.categories = []
        self.offers = {"tesco:1": make_offer("tesco", "1", "Tej"), "auchan:2": make_offer("auchan", "2", "Túró")}

    def search(self, store_ids, q, skip, limit, mode="text", min_score=None, category=None):
        self.calls.append(("search", store_ids, q, skip, limit))
        self.categories.append(category)
        if skip + limit > 1000:
            raise self.WindowTooLarge("too deep")
        return {"results": [], "total": 0, "skip": skip, "limit": limit, "stores": store_ids}

    def browse(self, store_ids, skip, limit, sort_by, sort_dir, category=None):
        self.calls.append(("browse", store_ids, skip, limit, sort_by, sort_dir))
        self.categories.append(category)
        return {"results": [], "total": 0, "skip": skip, "limit": limit, "stores": store_ids}

    def get_offer(self, ref):
        return self.offers.get(ref)

    def get_history(self, ref):
        return [] if ref in self.offers else None

    def get_group(self, group_id, store_ids):
        self.calls.append(("group", group_id, store_ids))
        return {"group_id": group_id, "offers": [self.offers["tesco:1"]]} if group_id == "g:5998200557699" else None

    def get_group_history(self, group_id, store_ids):
        return {"group_id": group_id, "series": []} if group_id == "g:5998200557699" else None


class Categories:
    """Stands in for the learned mapping; only one category exists here."""

    KNOWN = "alapveto-elelmiszerek/tejtermekek"
    UnknownCategory = stores_api.categories.UnknownCategory

    def resolve(self, category):
        if category is None or not str(category).strip():
            return None
        if str(category).strip() != self.KNOWN:
            raise self.UnknownCategory(category)
        return self.KNOWN

    def mapping(self):
        return self

    def category_for(self, store_id, category_path):
        return self.KNOWN if store_id == "tesco" else None

    def listing(self, store_ids=None):
        counts = {store_id: 5 for store_id in store_ids or ["tesco"]}
        return [{"id": self.KNOWN, "names": ["Alapvető élelmiszerek", "Tejtermékek"],
                 "name": "Tejtermékek", "counts": counts, "products": sum(counts.values())}]


class Insights:
    def __init__(self):
        self.comparisons = []

    def store_insights(self, store_id):
        return {
            "store": store_id, "product_counts": {"total": 1},
            "top_discounts": [{"ref": f"{store_id}:1", "pct_off": 10.0 if store_id == "tesco" else 30.0}],
            "price_drops": [{"ref": f"{store_id}:2", "drop_pct": 5.0}],
        }

    def comparison(self, store_ids):
        self.comparisons.append(store_ids)
        return {"stores": store_ids, "linked_products": 2}


@pytest.fixture
def api(monkeypatch):
    def build(stored_switches=()):
        registry = StoreRegistry(lambda: Collection(list(stored_switches)))
        fake_queries = Queries()
        monkeypatch.setattr(stores_api, "registry", registry)
        monkeypatch.setattr(stores_api, "queries", fake_queries)
        monkeypatch.setattr(stores_api, "insights", Insights())
        monkeypatch.setattr(stores_api, "categories", Categories())
        app = FastAPI()
        app.include_router(stores_api.router)
        app.middleware("http")(stores_api.tesco_switch_middleware())

        @app.get("/api/v1/products/search")
        def legacy_search():
            return {"legacy": True}

        @app.get("/{tpnc}.json")
        def legacy_json(tpnc: str):
            return {"tpnc": tpnc}

        return TestClient(app), fake_queries
    return build


def test_stores_lists_only_enabled_stores(api):
    client, _ = api([{"_id": "tesco", "enabled": False}])
    body = client.get("/api/v1/stores").json()
    assert [store["id"] for store in body["stores"]] == ["auchan"]
    assert set(body["stores"][0]) == {"id", "name", "order", "website"}


def test_search_defaults_to_all_enabled_stores(api):
    client, fake = api()
    assert client.get("/api/v1/search", params={"q": " tej "}).status_code == 200
    assert fake.calls == [("search", ["tesco", "auchan"], "tej", 0, 50)]


def test_search_reports_its_result_count_to_the_gateway(api):
    client, _ = api()
    response = client.get("/api/v1/search", params={"q": "tej"})
    # The gateway logs these next to the search text.
    assert response.headers["X-Result-Count"] == "0"
    assert "X-Search-Mode" not in response.headers
    page = stores_api.report_results(stores_api.Response(), {"total": 7, "mode": "hybrid"})
    assert page == {"total": 7, "mode": "hybrid"}


def test_search_and_browse_pass_the_category_through(api):
    client, fake = api()
    assert client.get("/api/v1/search", params={"q": "tej", "category": Categories.KNOWN}).status_code == 200
    assert client.get("/api/v1/browse", params={"category": Categories.KNOWN}).status_code == 200
    assert fake.categories == [Categories.KNOWN, Categories.KNOWN]


def test_no_category_means_no_filter(api):
    client, fake = api()
    client.get("/api/v1/search", params={"q": "tej"})
    assert fake.categories == [None]


def test_an_unknown_category_is_rejected(api):
    client, _ = api()
    assert client.get("/api/v1/search", params={"q": "tej", "category": "sajt"}).status_code == 400
    assert client.get("/api/v1/browse", params={"category": "sajt"}).status_code == 400


def test_categories_are_listed_for_the_selected_stores(api):
    client, _ = api([{"_id": "tesco", "enabled": False}])
    body = client.get("/api/v1/categories").json()
    assert body["stores"] == ["auchan"]
    assert body["categories"][0]["id"] == Categories.KNOWN
    assert body["categories"][0]["counts"] == {"auchan": 5}


def test_search_rejects_unknown_and_disabled_stores(api):
    client, _ = api([{"_id": "auchan", "enabled": False}])
    assert client.get("/api/v1/search", params={"q": "tej", "stores": "lidl"}).status_code == 400
    assert client.get("/api/v1/search", params={"q": "tej", "stores": "auchan"}).status_code == 404
    assert client.get("/api/v1/search", params={"q": ""}).status_code == 422
    assert client.get("/api/v1/search", params={"q": "tej", "skip": 990, "limit": 20}).status_code == 400


def test_browse_validates_sort(api):
    client, fake = api()
    assert client.get("/api/v1/browse", params={"stores": "auchan", "sort_by": "price", "sort_dir": "desc"}).status_code == 200
    assert fake.calls[-1] == ("browse", ["auchan"], 0, 50, "price", "desc")
    assert client.get("/api/v1/browse", params={"sort_by": "rating"}).status_code == 422


def test_offer_and_history(api):
    client, _ = api()
    assert client.get("/api/v1/offers/auchan:2").json()["name"] == "Túró"
    # The shared category, for a link to the category's page.
    assert client.get("/api/v1/offers/tesco:1").json()["category"] == Categories.KNOWN
    assert client.get("/api/v1/offers/auchan:2").json()["category"] is None
    assert client.get("/api/v1/offers/auchan:2/history").json() == {"ref": "auchan:2", "history": []}
    assert client.get("/api/v1/offers/auchan:404").status_code == 404
    assert client.get("/api/v1/offers/not-a-ref").status_code == 400


def test_offer_of_disabled_store_is_not_found(api):
    client, _ = api([{"_id": "auchan", "enabled": False}])
    assert client.get("/api/v1/offers/auchan:2").status_code == 404
    assert client.get("/api/v1/offers/auchan:2/history").status_code == 404


def test_legacy_tesco_endpoints_follow_the_tesco_switch(api):
    client, _ = api()
    assert client.get("/api/v1/products/search").status_code == 200
    assert client.get("/123.json").status_code == 200

    client, _ = api([{"_id": "tesco", "enabled": False}])
    assert client.get("/api/v1/products/search").status_code == 404
    assert client.get("/123.json").status_code == 404
    # Store-neutral routes and the OpenAPI document stay available.
    assert client.get("/api/v1/stores").status_code == 200
    assert client.get("/openapi.json").status_code == 200


def test_group_routes(api):
    client, fake = api([{"_id": "auchan", "enabled": False}])
    group = client.get("/api/v1/groups/g:5998200557699").json()
    assert group["group_id"] == "g:5998200557699"
    assert group["offers"][0]["category"] == Categories.KNOWN
    assert fake.calls[-1] == ("group", "g:5998200557699", ["tesco"])
    assert client.get("/api/v1/groups/g:5998200557699/history").json()["series"] == []
    assert client.get("/api/v1/groups/g:1234567890").status_code == 404
    assert client.get("/api/v1/groups/g:5998200557699", params={"stores": "auchan"}).status_code == 404


def test_insights_per_store_without_lists(api):
    client, _ = api()
    body = client.get("/api/v1/insights").json()
    assert body["stores"] == ["tesco", "auchan"]
    assert body["by_store"]["auchan"] == {"store": "auchan", "product_counts": {"total": 1}}


def test_insight_lists_are_merged_and_sorted(api):
    client, _ = api()
    body = client.get("/api/v1/insights/top-discounts", params={"limit": 1}).json()
    assert body["results"] == [{"ref": "auchan:1", "pct_off": 30.0, "store": "auchan"}]
    drops = client.get("/api/v1/insights/price-drops", params={"stores": "tesco"}).json()
    assert [item["store"] for item in drops["results"]] == ["tesco"]


def test_comparison_needs_two_enabled_stores(api):
    client, _ = api()
    assert client.get("/api/v1/insights/compare").json()["linked_products"] == 2
    assert client.get("/api/v1/insights/compare", params={"stores": "tesco"}).status_code == 400
    client, _ = api([{"_id": "tesco", "enabled": False}])
    assert client.get("/api/v1/insights/compare").status_code == 400


def test_home_offers_are_opt_in_and_respect_selected_store(api, monkeypatch):
    client, _ = api()
    path = "/api/v1/insights/price-drops"
    params = {"stores": "tesco", "with_offers": True}
    assert "offers" not in client.get(path, params=params).json()
    monkeypatch.setattr(Insights, "store_insights", lambda self, store_id: {
        "price_drops": [], "top_discounts": [{"ref": f"{store_id}:1", "pct_off": 20}],
    })
    assert "offers" not in client.get(path).json()
    result = client.get(path, params=params).json()
    assert result["results"] == []
    assert result["offers"] == [{"store": "tesco", "ref": "tesco:1", "pct_off": 20}]
