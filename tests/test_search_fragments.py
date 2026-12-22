"""Conservative title checks used before the literal substring scan."""

from unittest.mock import Mock

import pytest
from pymongo.errors import PyMongoError

from stores import browse


@pytest.fixture
def refresh(monkeypatch):
    worker = Mock()
    monkeypatch.setattr(browse, "_name_refresh", worker)
    monkeypatch.setattr(browse, "_names", {})
    monkeypatch.setattr(browse, "_refreshing", set())
    return worker.submit


def test_cold_refresh_and_expired_titles_fall_back_to_mongo(refresh, monkeypatch):
    now = 100
    monkeypatch.setattr(browse, "monotonic", lambda: now)
    collection = Mock()
    collection.distinct.return_value = ["Tejföl", None, "Kenyér"]
    assert not browse._missing_fragment(collection, "vaj")
    assert not browse._missing_fragment(collection, "sajt")
    refresh.assert_called_once_with(browse._refresh_names, collection)

    browse._refresh_names(collection)
    assert browse._missing_fragment(collection, "vaj")
    assert not browse._missing_fragment(collection, "FÖ")
    assert browse._missing_fragment(collection, "ölkenyér")
    assert not browse._missing_fragment(Mock(), "vaj")

    refresh.reset_mock()
    now += browse._NAMES_TTL / 2
    assert browse._missing_fragment(collection, "vaj")
    now += browse._NAMES_TTL / 2
    assert not browse._missing_fragment(collection, "vaj")
    refresh.assert_called_once_with(browse._refresh_names, collection)
    collection.distinct.return_value.append("Vajkrém")
    browse._refresh_names(collection)
    assert not browse._missing_fragment(collection, "vaj")


@pytest.mark.parametrize("names", [[], [123], PyMongoError("timeout")])
def test_unusable_titles_never_suppress_results_or_retry_on_every_miss(refresh, names):
    collection = Mock()
    collection.distinct.side_effect = [names]
    browse._refresh_names(collection)
    assert not browse._missing_fragment(collection, "tej")
    refresh.assert_not_called()
