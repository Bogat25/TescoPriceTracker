"""Store-neutral statistics and the cross-store comparison."""

from datetime import date, datetime, timedelta

import pytest

from stores import insights, queries


TODAY = date(2026, 9, 17)


class HistoryAdapter:
    def __init__(self, store, products):
        self.store = store
        self.products = products  # (id, name, category, gtin, rows)

    def iter_histories(self, gtin_norms=None, *, with_image=False):
        for product_id, name, category, gtin, rows in self.products:
            row = f"{self.store}:{product_id}", name, category, gtin, rows
            yield (*row, "photo.jpg") if with_image else row


def install(monkeypatch, **adapters):
    monkeypatch.setattr(queries, "ADAPTERS", adapters)


def test_store_insights_single_pass(monkeypatch):
    install(monkeypatch, tesco=HistoryAdapter("tesco", [
        ("1", "Tej", "Tejtermék", "5998200557699", [
            ("2026-08-18", 400.0, None, None),
            ("2026-09-16", 420.0, None, None),
            ("2026-09-17", 400.0, 300.0, 350.0),
        ]),
        ("2", "Kávé", "Italok", None, [
            ("2026-09-16", 2000.0, None, None),
            ("2026-09-17", 2100.0, None, None),
        ]),
        ("3", "Old product", "Italok", None, [("2026-09-01", 50.0, None, None)]),
        ("4", "No history", "Italok", None, []),
    ]))

    data = insights.compute_store_insights("tesco", TODAY)

    assert data["product_counts"] == {"total": 4, "active_today": 2, "historical_only": 2}
    assert data["price_index"][0] == {"date": "2026-08-18", "index": 100.0}
    assert {"tier": "0–1 000", "count": 2} in data["price_tiers"]
    assert {"tier": "1 000–5 000", "count": 1} in data["price_tiers"]
    assert data["price_channels"]["avg_regular"] == pytest.approx((400 + 2100 + 50) / 3, abs=0.01)
    assert data["price_channels"]["products_with_promo"] == 1
    assert data["price_channels"]["products_with_loyalty"] == 1
    assert data["home_trends"] == {"tesco:1": [420.0, 400.0]}
    assert data["top_discounts"] == [{"image_url": "photo.jpg", "ref": "tesco:1", "name": "Tej", "regular": 400.0,
                                      "promo": 300.0, "promo_price": 300.0, "loyalty_price": 350.0,
                                      "pct_off": 25.0}]
    assert data["price_drops"][0]["ref"] == "tesco:1" and data["price_drops"][0]["drop_amount"] == 20.0
    assert data["best_shopping_day"] == {"date": "2026-09-17", "total_savings": 100.0}
    thursday = next(day for day in data["discount_by_weekday"] if day["weekday"] == "Thursday")
    assert thursday == {"weekday": "Thursday", "avg_pct_off": 25.0, "total_events": 1}
    assert data["inflation_30d"]["avg_30d_ago"] == 400.0
    assert data["inflation_30d"]["avg_today"] == 1250.0
    # Only product 1 has a price on both days (400 -> 400): no change, although
    # the plain averages over different product sets differ by 212.5 %.
    assert data["inflation_30d"]["pct_change"] == 0.0
    assert data["inflation_30d"]["paired_products"] == 1
    # Channels compare each product's promo/card price with its own regular price.
    assert data["price_channels"]["promo_vs_regular_pct"] == -25.0
    assert data["price_channels"]["loyalty_vs_regular_pct"] == -12.5


def index_of(*products):
    index = insights.PriceIndex()
    for prices in products:
        index.add(prices)
    return {point["date"]: point["index"] for point in index.points()}


def test_price_index_ignores_which_products_were_read():
    # Only the expensive product has been read on the last day (a scrape still
    # running). A plain average would jump from 550 to 1000.
    cheap = [("2026-09-15", 100.0), ("2026-09-16", 100.0)]
    dear = [("2026-09-15", 1000.0), ("2026-09-16", 1000.0), ("2026-09-17", 1000.0)]
    assert index_of(cheap, dear) == {"2026-09-15": 100.0, "2026-09-16": 100.0, "2026-09-17": 100.0}
    # A new expensive product does not move it either.
    assert index_of(cheap, [("2026-09-16", 9000.0)])["2026-09-16"] == 100.0


def test_price_index_follows_price_changes_of_the_same_products():
    index = index_of(
        [("2026-09-15", 100.0), ("2026-09-16", 110.0), ("2026-09-17", 110.0)],
        # Not read on the 16th, so its change counts on the day it is seen.
        [("2026-09-15", 100.0), ("2026-09-17", 79.0)],
    )
    assert index == {"2026-09-15": 100.0, "2026-09-16": 105.0, "2026-09-17": 94.5}


def test_price_index_drops_prices_that_are_too_old():
    # After a gap longer than the carry window the product starts afresh.
    steady = [((date(2026, 7, 1) + timedelta(days=n)).isoformat(), 100.0) for n in range(60)]
    index = index_of(steady, [("2026-07-01", 100.0), ("2026-08-29", 500.0)])
    assert set(index.values()) == {100.0}
    assert index_of([("2026-07-01", 100.0), ("2026-08-29", 500.0), ("2026-08-30", 550.0)])["2026-08-30"] == 110.0
    assert index_of([("not a day", 5.0)]) == {}


def test_empty_store_does_not_fail(monkeypatch):
    install(monkeypatch, auchan=HistoryAdapter("auchan", []))
    data = insights.compute_store_insights("auchan", TODAY)
    assert data["discount_bands"] == []
    assert data["price_index"] == [] and data["global_avg"] == {"avg_price": None, "product_count": 0}
    assert data["inflation_30d"]["pct_change"] is None


def test_comparison_on_linked_products_only(monkeypatch):
    install(
        monkeypatch,
        tesco=HistoryAdapter("tesco", [
            ("t1", "Tej", "Tejtermék", "111111111", [("2026-09-16", 400.0, None, None), ("2026-09-17", 400.0, None, 300.0)]),
            ("t2", "Kávé", "Italok", "222222222", [("2026-09-17", 1000.0, None, None)]),
            ("t3", "Tesco only", "Italok", "333333333", [("2026-09-17", 10.0, None, None)]),
            ("t4", "Weighed", "Hús", "2802590000000", [("2026-09-17", 10.0, None, None)]),
            ("t5", "Delisted", "Italok", "444444444", [("2026-09-01", 10.0, None, None)]),
            ("t6", "Kávé duplicate", "Italok", "222222222", [("2026-09-17", 1100.0, None, None)]),
        ]),
        auchan=HistoryAdapter("auchan", [
            ("a1", "Tej", "Friss", "111111111", [("2026-09-17", 380.0, None, None)]),
            ("a2", "Kávé", "Italok", "222222222", [("2026-09-17", 1000.0, None, None)]),
            ("a4", "Weighed", "Hús", "2802590000000", [("2026-09-17", 5.0, None, None)]),
            ("a5", "Delisted", "Italok", "444444444", [("2026-09-17", 10.0, None, None)]),
        ]),
    )

    result = insights.compute_comparison(["tesco", "auchan"], TODAY)

    assert result["linked_products"] == 2
    assert result["cheapest_by_regular_price"] == {"tesco": 0, "auchan": 1}
    assert result["cheapest_by_best_price"] == {"tesco": 1, "auchan": 0}
    assert result["ties"] == {"regular": 1, "best": 1}
    assert result["price_index_vs_cheapest"]["auchan"] == 100.0
    assert result["price_index_vs_cheapest"]["tesco"] == pytest.approx((400 / 380 * 100 + 100) / 2, abs=0.01)
    assert {c["category"] for c in result["categories"]} == {"Tejtermék", "Italok"}   # first store's categories
    assert result["basket"] == [{"date": "2026-09-17", "items": 2, "totals": {"tesco": 1400.0, "auchan": 1380.0}}]


class CacheCollection:
    def __init__(self):
        self.docs = {}

    def find_one(self, query):
        return self.docs.get(query["_id"])

    def replace_one(self, query, doc, upsert=False):
        self.docs[query["_id"]] = doc

    def delete_many(self, query):
        prefix = query["_id"]["$regex"].lstrip("^")
        for key in [k for k in self.docs if k.startswith(prefix)]:
            del self.docs[key]


@pytest.fixture
def cache(monkeypatch):
    collection = CacheCollection()
    monkeypatch.setattr(insights, "_cache", lambda: collection)
    return collection


def test_store_insights_are_cached_per_day(monkeypatch, cache):
    calls = []
    insights._write(insights._store_key("tesco", TODAY), {"top_discounts": []})
    refreshed = {"store": "tesco", "discount_bands": []}
    monkeypatch.setattr(insights, "compute_store_insights", lambda store, day: calls.append(store) or refreshed)
    assert insights.store_insights("tesco", TODAY) == refreshed
    assert insights.store_insights("tesco", TODAY) == refreshed
    assert calls == ["tesco"]
    assert "insights:store:tesco:2026-09-17" in cache.docs


def test_comparison_cache_expires(monkeypatch, cache):
    calls = []
    monkeypatch.setattr(insights, "compute_comparison", lambda stores, day: calls.append(1) or {"n": len(calls)})
    assert insights.comparison(["tesco", "auchan"], TODAY) == {"n": 1}
    assert insights.comparison(["tesco", "auchan"], TODAY) == {"n": 1}
    key = "insights:compare:tesco,auchan"
    cache.docs[key]["computed_at"] = (datetime.now() - timedelta(hours=2)).isoformat()
    assert insights.comparison(["tesco", "auchan"], TODAY + timedelta(days=1)) == {"n": 1}
    cache.docs[key]["computed_at"] = (datetime.now() - timedelta(hours=27)).isoformat()
    assert insights.comparison(["tesco", "auchan"], TODAY) == {"n": 2}


@pytest.mark.real_insight_rebuild
def test_rebuild_refreshes_store_and_replaces_comparison(monkeypatch, cache):
    monkeypatch.setattr(insights, "compute_store_insights", lambda store, day: {"store": store, "day": day.isoformat()})
    from stores.registry import registry
    monkeypatch.setattr(registry, "resolve", lambda _: ["tesco", "auchan"])
    monkeypatch.setattr(insights, "compute_comparison", lambda stores, day: {"linked_products": 20})
    cache.docs["insights:compare:tesco,auchan"] = {"data": {}, "computed_at": datetime.now().isoformat()}

    assert insights.rebuild_store("auchan", clock=lambda: TODAY) is True
    assert cache.docs["insights:store:auchan:2026-09-17"]["data"] == {"store": "auchan", "day": "2026-09-17"}
    assert cache.docs["insights:compare:tesco,auchan"]["data"] == {"linked_products": 20}
    monkeypatch.setattr(insights, "compute_comparison", lambda stores, day: 1 / 0)
    insights.warm_comparison("tesco", TODAY)
    assert insights.comparison(["tesco", "auchan"], TODAY) == {"linked_products": 20}

    monkeypatch.setattr(insights, "compute_store_insights", lambda store, day: 1 / 0)
    assert insights.rebuild_store("auchan", clock=lambda: TODAY) is False


def test_a_loyalty_only_saving_counts_as_a_discount(monkeypatch):
    """Tesco's savings are usually Clubcard prices, not promotions."""
    install(monkeypatch, tesco=HistoryAdapter("tesco", [
        ("1", "Sajt", "Tejtermék", None, [
            ("2026-09-16", 1000.0, None, None),
            ("2026-09-17", 1000.0, None, 750.0),      # Clubcard only, no promotion
        ]),
    ]))

    data = insights.compute_store_insights("tesco", TODAY)

    discount, = data["top_discounts"]
    assert discount["pct_off"] == 25.0
    assert discount["promo"] == 750.0 and discount["promo_price"] is None
    assert data["best_shopping_day"] == {"date": "2026-09-17", "total_savings": 250.0}
    thursday = next(day for day in data["discount_by_weekday"] if day["weekday"] == "Thursday")
    assert thursday["avg_pct_off"] == 25.0


def test_the_cheaper_channel_decides_the_discount(monkeypatch):
    install(monkeypatch, tesco=HistoryAdapter("tesco", [
        ("1", "Kefir", "Tejtermék", None, [("2026-09-17", 1000.0, 900.0, 600.0)]),
    ]))

    discount, = insights.compute_store_insights("tesco", TODAY)["top_discounts"]
    assert discount["promo"] == 600.0 and discount["pct_off"] == 40.0


def test_latest_discounts_bridge_midnight_but_honour_a_new_report_with_no_deals(cache):
    yesterday = TODAY - timedelta(days=1)
    prior = {"product_counts": {"active_today": 1}, "top_discounts": [{"ref": "tesco:1"}]}
    fresh = {"product_counts": {"active_today": 0}, "top_discounts": []}
    insights._write(insights._store_key("tesco", yesterday), prior)
    assert insights.latest_discounts("tesco", TODAY) == prior
    insights._write(insights._store_key("tesco", TODAY), fresh)
    assert insights.latest_discounts("tesco", TODAY) == prior
    fresh["product_counts"]["active_today"] = 1
    insights._write(insights._store_key("tesco", TODAY), fresh)
    assert insights.latest_discounts("tesco", TODAY) == fresh


def test_discount_bands_count_every_product_at_its_best_price(monkeypatch):
    # Include more offers than the deals endpoint returns and cross the
    # boundaries around 10%, 60% and the open-ended final band.
    prices = [901, 900, 805, 401, 400, 384, 300, 226] + [950] * insights.LIST_LIMIT
    products = [(str(i), "Tej", None, None, [(TODAY.isoformat(), 1000, price, None)])
                for i, price in enumerate(prices)]
    products.extend([
        ("both", "Tea", None, None, [(TODAY.isoformat(), 1000, 900, 350)]),
        ("card", "Milk", None, None, [(TODAY.isoformat(), 1000, None, 384)]),
        ("full", "Full price", None, None, [(TODAY.isoformat(), 1000, 1000, None)]),
        ("old", "Yesterday", None, None, [("2026-09-16", 1000, 100, None)]),
    ])
    install(monkeypatch, tesco=HistoryAdapter("tesco", products))
    report = insights.compute_store_insights("tesco", TODAY)
    assert len(report["top_discounts"]) == insights.LIST_LIMIT
    assert report["discount_bands"] == [
        {"min_pct": 70, "count": 2}, {"min_pct": 60, "count": 4},
        {"min_pct": 50, "count": 1}, {"min_pct": 40, "count": 0},
        {"min_pct": 30, "count": 0}, {"min_pct": 20, "count": 0}, {"min_pct": 10, "count": 2},
        {"min_pct": 0, "count": insights.LIST_LIMIT + 1},
    ]
