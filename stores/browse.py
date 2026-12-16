"""Helpers shared by store adapters that keep ``browse_sort`` fields."""

import re
from collections import OrderedDict
from hashlib import blake2b
from threading import Lock
from time import monotonic

from bson import BSON
from pymongo import ASCENDING, DESCENDING

from stores.ids import make_ref, normalize_gtin
from stores.offers import group_id_for


SORT_FIELDS = ("name", "price", "discount")
SEARCH_MAX = 200


def browse_sort_spec(sort_by: str, sort_dir: str) -> list:
    direction = ASCENDING if sort_dir == "asc" else DESCENDING
    if sort_by == "price":
        return [("browse_sort.has_price", DESCENDING), ("browse_sort.effective_price", direction), ("name", ASCENDING)]
    if sort_by == "discount":
        return [("browse_sort.has_discount", DESCENDING), ("browse_sort.discount_ratio", direction), ("name", ASCENDING)]
    return [("name", direction)]


def browse_keys(collection, store, selector, limit, sort_by, sort_dir):
    """Only read the fields needed to sort and group a deep catalogue window."""
    projection = {"name": 1, "gtin_norm": 1}
    if sort_by == "price":
        projection["browse_sort.effective_price"] = 1
    if sort_by == "discount":
        projection["browse_sort.discount_ratio"] = 1
    cursor = collection.find(selector, projection).sort(browse_sort_spec(sort_by, sort_dir)).limit(limit)
    for doc in cursor:
        sort = doc.get("browse_sort") or {}
        yield {
            "ref": make_ref(store, doc["_id"]),
            "group_id": group_id_for(doc.get("gtin_norm")),
            "name": doc.get("name"),
            "effective_price": sort.get("effective_price"),
            "discount_ratio": round(sort.get("discount_ratio") or 0, 4),
        }


def narrow(base: dict, extra=None) -> dict:
    """``base`` restricted by ``extra``, without either clause losing an operator."""
    return {"$and": [base, extra]} if extra else base


# Retain a small window of ranked IDs per store. Prices, stock and images
# always come from Mongo. Do not retain shoppers' raw search strings here.
_RANKINGS_MAX = 256
_RANKINGS_SECONDS = 15
_rankings = OrderedDict()
_rankings_lock = Lock()


def text_search(collection, query: str, limit: int, projection: dict, id_fields=("_id",),
                extra=None) -> list:
    """Repeat searches reuse the ranking, even when requesting a smaller window."""
    limit = max(1, min(limit, SEARCH_MAX))
    params = BSON.encode({"q": query, "fields": id_fields, "filter": extra})
    key = (collection, blake2b(params, digest_size=16).digest())
    with _rankings_lock:
        cached = _rankings.get(key)
        if cached:
            _rankings.move_to_end(key)
    if cached:
        expires, size, ids = cached
        if expires > monotonic() and (limit <= size or len(ids) < size):
            if not ids:
                return []
            selected = ids[:limit]
            docs = collection.find(narrow({"_id": {"$in": selected}}, extra), projection)
            by_id = {doc["_id"]: doc for doc in docs}
            if len(by_id) == len(selected):
                return [by_id[i] for i in selected]

    docs = _rank(collection, query, limit, projection, id_fields, extra)
    with _rankings_lock:
        _rankings[key] = (monotonic() + _RANKINGS_SECONDS, limit, [doc["_id"] for doc in docs])
        while len(_rankings) > _RANKINGS_MAX:
            _rankings.popitem(last=False)
    return docs


def _rank(collection, query, limit, projection, id_fields, extra):
    """Use indexed product IDs and barcodes first, then text and literal fragments."""
    digits = query.replace(" ", "")
    if len(digits) >= 7 and digits.isdigit():
        alternatives = [{"_id": digits}]
        if gtin := normalize_gtin(digits):
            alternatives.append({"gtin_norm": gtin})
        docs = list(collection.find(narrow({"$or": alternatives}, extra), projection).limit(limit))
        # A complete EAN-13 or GTIN-14 asks for this product. One store
        # may not sell it, in which case a substring scan is spurious.
        if docs or len(digits) in (13, 14):
            return docs
    scored = dict(projection, score={"$meta": "textScore"})
    docs = list(
        collection.find(narrow({"$text": {"$search": query}}, extra), scored)
        .sort([("score", {"$meta": "textScore"})])
        .limit(limit)
    )
    if docs:
        return docs
    pattern = {"$regex": re.escape(query), "$options": "i"}
    # Tesco and Auchan use numeric IDs and EANs. Only include those fields
    # for digit fragments, avoiding two extra regex checks per item for names.
    selector = {"name": pattern}
    if digits.isdigit():
        selector = {"$or": [selector] + [{field: pattern} for field in id_fields]}
    cursor = collection.find(narrow(selector, extra), projection).limit(limit)
    # A literal substring has no prefix. Without a category an index union
    # scans the entire name index before checking product IDs.
    if not extra:
        cursor.hint([("$natural", 1)])
    return list(cursor)
