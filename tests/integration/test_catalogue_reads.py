"""Public search and catalogue reads against a real, isolated MongoDB."""

from collections import OrderedDict

import pytest

from stores import browse, queries
from stores.auchan import adapter as auchan

from .conftest import auchan_product, tesco_product


pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
def fresh_rankings(monkeypatch):
    # The integration fixture drops and recreates the same database per test.
    monkeypatch.setattr(browse, "_rankings", OrderedDict())
    monkeypatch.setattr(browse, "_names", {})


def test_repeated_search_reuses_ids_but_reads_live_prices(catalogue, monkeypatch):
    now = 100
    monkeypatch.setattr(browse, "monotonic", lambda: now)
    calls = []
    rank = browse._rank

    def counted(*args):
        calls.append(args[1])
        return rank(*args)

    monkeypatch.setattr(browse, "_rank", counted)

    def products():
        return queries.search(["auchan"], "kefir", 0, 6)["results"]

    assert products()[0]["best_price"] == 529
    catalogue.auchan_products.update_one({"_id": "202"}, {"$set": {"current.regular": 400}})
    assert products()[0]["best_price"] == 400
    assert len(calls) == 1
    now += browse._RANKINGS_SECONDS
    assert products()[0]["best_price"] == 400
    assert len(calls) == 2


def test_rankings_respect_store_category_and_larger_windows(catalogue):
    assert len(auchan.search("teszt", 1)["results"]) == 1
    assert len(auchan.search("teszt", 5)["results"]) == 5
    only_drinks = {"category_path": {"$in": [["Ital", "Üdítő"]]}}
    assert [o["ref"] for o in auchan.search("teszt", 5, only_drinks)["results"]] == ["auchan:204"]
    assert queries.search(["tesco"], "teszt", 0, 10)["total"] == 6


def test_exact_barcode_links_stores_and_short_fragments_still_match_names(catalogue):
    result = queries.search(["tesco", "auchan"], "05998200557003", 0, 5)
    item, = result["results"]
    assert {offer["ref"] for offer in item["offers"]} == {"tesco:102", "auchan:202"}
    assert queries.search(["tesco"], "5998200557007", 0, 5)["results"] == []
    browse._refresh_names(catalogue.auchan_products)
    assert browse._missing_fragment(catalogue.auchan_products, "missing")
    assert [o["ref"] for o in auchan.search("FÖ", 5)["results"]] == ["auchan:203"]
    assert [o["ref"] for o in auchan.search("203", 5)["results"]] == ["auchan:203"]
    assert auchan.search("missing", 5)["results"] == []


def test_category_leaf_candidate_also_requires_exact_path(catalogue):
    catalogue.auchan_products.insert_one(auchan_product("205", "Tea", None, ["Másik", "Tej"], 99))
    paths = {"category_path": {"$in": [["Élelmiszer", "Tej, tojás", "Tej"]]}}
    result = auchan.browse(100, "name", "asc", paths)
    assert result["total"] == 4
    assert all(offer["ref"] != "auchan:205" for offer in result["results"])


def test_late_pages_match_full_ranking_and_return_complete_offers(database, monkeypatch):
    from mongo import database_manager as db
    from stores.auchan import repository

    for i in range(130):
        name = f"Termék {i:03}"
        ean = str(5998200557000 + i)
        database.products.insert_one(tesco_product(str(i), name, ean, "Test", "Test", 300 + i, promo=225))
        database.auchan_products.insert_one(auchan_product(
            str(i), name, ean if i % 2 else None, ["Test"], 255 + i, promo=210))
    db.init_db()
    repository.ensure_indexes()
    for sort in ("name", "price", "discount"):
        for direction in ("asc", "desc"):
            with monkeypatch.context() as patch:
                patch.setattr(queries, "DEFER_OFFERS_AFTER", queries.MAX_WINDOW)
                eager = queries.browse(["tesco", "auchan"], 100, 20, sort, direction)["results"]
            late = queries.browse(["tesco", "auchan"], 100, 20, sort, direction)["results"]
            assert len(late) == 20
            assert late == eager, (sort, direction)
