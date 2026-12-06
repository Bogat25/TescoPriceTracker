"""The price-alert email: layout data, embedded photos and the one-off demo send."""

import asyncio
import importlib.util
import os
import sys
import types
from pathlib import Path

import httpx
import pytest


ALERT_SERVICE = Path(__file__).resolve().parents[1] / "alert-service"
sys.path.insert(0, str(ALERT_SERVICE))

if "resend" not in sys.modules:
    _resend = types.ModuleType("resend")
    _resend.Emails = type("Emails", (), {"send": staticmethod(lambda _params: None)})
    _resend.api_key = ""
    sys.modules["resend"] = _resend


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# Other tests replace services.evaluator with a placeholder; use the real one.
evaluator = _load("alert_email_evaluator", ALERT_SERVICE / "services" / "evaluator.py")
from services import notifier  # noqa: E402
from models import PriceDrop  # noqa: E402

demo_email = _load("alert_email_demo", ALERT_SERVICE / "demo_email.py")

TESCO_PHOTO = "https://digitalcontent.api.tesco.com/v2/media/ghs/a/b.jpeg?h=225&w=225"
AUCHAN_PHOTO = "https://ahuazurewebblob0-d2geauehc9ekc7ey.z01.azurefd.net/auchan/1.png"


@pytest.fixture
def sender(monkeypatch):
    """Configure a sender and capture what would go to Resend."""
    sent: list[dict] = []
    monkeypatch.setattr(notifier.settings, "RESEND_API_KEY", "configured-in-test")
    monkeypatch.setattr(notifier.settings, "RESEND_FROM", "alerts@price-tracker.test")
    monkeypatch.setattr(notifier.settings, "RESEND_REPLY_TO", None)
    monkeypatch.setattr(notifier.resend.Emails, "send", staticmethod(sent.append))
    monkeypatch.setattr(demo_email, "evaluator", evaluator)
    return sent


@pytest.fixture
def photo_cdn(monkeypatch):
    """Serve photo downloads from memory and count them."""
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if "missing" in request.url.path:
            return httpx.Response(403, text="denied")
        return httpx.Response(200, content=b"\xff\xd8jpeg-bytes", headers={"content-type": "image/jpeg"})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        notifier.httpx, "AsyncClient",
        lambda **kwargs: real_client(transport=httpx.MockTransport(handler), **kwargs),
    )
    return calls


def _item(**overrides):
    item = {
        "productId": "tesco:120580414", "store": "tesco", "storeName": "Tesco",
        "groupId": "g:5099873038758", "productName": "Gentleman Jack 0,7 l",
        "newPrice": 10490.0, "oldPrice": 12190.0, "discountPct": 13.9,
        "imageUrl": TESCO_PHOTO,
    }
    item.update(overrides)
    return item


@pytest.mark.parametrize("value, expected", [
    (12190.0, "12 190 Ft"),
    (999, "999 Ft"),
    (1234.5, "1 234.50 Ft"),
    (None, "—"),
])
def test_prices_are_shown_in_forints(value, expected):
    assert notifier._huf(value) == expected


def test_links_point_where_the_frontend_does(monkeypatch):
    monkeypatch.setattr(notifier.settings, "PUBLIC_SITE_URL", "https://pt.test")
    assert notifier.product_link(_item()) == "https://pt.test/p/g%3A5099873038758"
    assert notifier.product_link(_item(groupId=None)) == "https://pt.test/products/120580414"
    assert notifier.product_link(_item(groupId=None, productId="auchan:14458")) == "https://pt.test/o/auchan%3A14458"


def test_email_shows_each_drop_with_its_store_photo_and_saving():
    html = notifier._render([
        _item(),
        _item(productId="auchan:14458", store="auchan", storeName="Auchan", imageUrl=None,
              newPrice=11279.0, oldPrice=14099.0, discountPct=20.0),
    ])
    assert "Gentleman Jack 0,7 l" in html
    assert "#00539f" in html and "#e2001a" in html  # Tesco and Auchan badges
    assert TESCO_PHOTO.replace("&", "&amp;") in html
    assert "12 190 Ft" in html and "10 490 Ft" in html
    assert "You save 2 820 Ft" in html
    assert "biggest drop is <strong" in html and "20%</strong>" in html
    assert "Demo email" not in html
    assert html.count('class="card"') == 2  # one grid card per drop


def test_demo_email_is_labelled_in_the_subject_only():
    assert notifier._subject([_item()]) == "Price drop: Gentleman Jack 0,7 l"
    assert notifier._subject([_item()], demo=True) == "[Demo] Price drop: Gentleman Jack 0,7 l"


def test_only_photos_from_hosts_that_block_webmail_are_downloaded(photo_cdn):
    images = asyncio.run(notifier.fetch_inline_images(
        [TESCO_PHOTO, TESCO_PHOTO, AUCHAN_PHOTO, None,
         "https://digitalcontent.api.tesco.com/missing.jpeg"]
    ))
    assert list(images) == [TESCO_PHOTO]
    assert len(photo_cdn) == 2  # each Tesco photo once; never the Auchan one
    assert all("auchan" not in url for url in photo_cdn)


def test_digest_embeds_tesco_photos_and_links_the_rest(sender, photo_cdn):
    items = [_item(), _item(productId="auchan:14458", store="auchan", imageUrl=AUCHAN_PHOTO)]
    sent = asyncio.run(notifier.send_digests({"a@example.com": items, "b@example.com": items[:1]}))

    assert sent == 2
    assert len(photo_cdn) == 1  # downloaded once for both digests
    for params in sender:
        assert params["attachments"] == [{
            "filename": "product-1.jpg", "content": list(b"\xff\xd8jpeg-bytes"),
            "content_type": "image/jpeg", "content_id": "product-1",
        }]
        assert 'src="cid:product-1"' in params["html"]
        assert TESCO_PHOTO.replace("&", "&amp;") not in params["html"]
    assert AUCHAN_PHOTO in sender[0]["html"]


def test_price_drop_keeps_only_web_photo_urls():
    base = {"productId": "tesco:1", "newPrice": 1}
    assert PriceDrop(**base, imageUrl=" https://x.test/a.png ").imageUrl == "https://x.test/a.png"
    assert PriceDrop(**base, imageUrl="javascript:alert(1)").imageUrl is None
    assert PriceDrop(**base).imageUrl is None


def test_evaluator_carries_the_photo_into_the_digest():
    drop = {"ref": "tesco:1", "store": "tesco", "groupId": None, "newPrice": 5.0,
            "oldPrice": 10.0, "productName": "x", "imageUrl": TESCO_PHOTO}
    alert = {"userId": "u", "target": "tesco:1", "stores": ["tesco"],
             "alertType": "TARGET_PRICE", "targetPrice": 6.0}
    [item] = evaluator.evaluate([alert], [drop])
    assert item["imageUrl"] == TESCO_PHOTO


def test_demo_digest_has_whisky_and_groceries_from_both_stores(monkeypatch):
    monkeypatch.setattr(demo_email, "evaluator", evaluator)
    items = demo_email.demo_items()
    assert len(items) == len(demo_email.SAMPLE_DROPS)
    assert {item["store"] for item in items} == {"tesco", "auchan"}
    assert sum("whisk" in item["productName"].lower() for item in items) == 2
    assert any("Nutella" in item["productName"] for item in items)
    assert len(items) == 6  # two full rows of the card grid
    assert all(item["imageUrl"] for item in items)


def test_demo_previews_without_sending(sender, photo_cdn, tmp_path):
    """The preview embeds the photos like the email but sends nothing."""
    out = tmp_path / "demo.html"
    assert demo_email.main(["--out", str(out)]) == 0
    assert "6 products you watch got cheaper" in out.read_text(encoding="utf-8")
    assert sender == []
    assert "data:image/jpeg;base64," in out.read_text(encoding="utf-8")


@pytest.mark.parametrize("argv", [
    ["--send"],
    ["--send", "--to", "a@example.com,b@example.com"],
    ["--send", "--to", "not-an-address"],
])
def test_demo_refuses_anything_but_one_address(sender, argv):
    assert demo_email.main(argv) == 2
    assert sender == []


def test_demo_sends_exactly_one_email_to_one_address(sender, photo_cdn):
    assert demo_email.main(["--send", "--to", "contact@example.com"]) == 0
    [params] = sender
    assert params["to"] == ["contact@example.com"]
    assert params["subject"].startswith("[Demo] ")
    assert len(params["attachments"]) == 3  # the three Tesco photos


@pytest.mark.live_email
@pytest.mark.skipif(
    not (os.environ.get("DEMO_EMAIL_TO") and os.environ.get("RESEND_API_KEY")),
    reason="sends a real email: set DEMO_EMAIL_TO where RESEND_API_KEY is configured",
)
def test_live_demo_email_is_delivered_to_resend(monkeypatch):
    """Opt-in: really sends one demo email to DEMO_EMAIL_TO."""
    monkeypatch.setattr(demo_email, "evaluator", evaluator)
    assert demo_email.main(["--send", "--to", os.environ["DEMO_EMAIL_TO"]]) == 0
