"""Send one demo price-alert email to one address.

Shows what a real alert looks like without waiting for a real price drop. The
sample drops go through the same evaluator, template and Resend sender as the
daily trigger; only MongoDB and Keycloak are left out, so no subscriber is
looked up and no other mailbox can receive it.

Preview (writes an HTML file, sends nothing):

    python demo_email.py --out demo-email.html

Send exactly one email (run where RESEND_API_KEY and RESEND_FROM are set, e.g.
inside the alert-service container):

    python demo_email.py --send --to contact@gavaller.com
"""

import argparse
import asyncio
import base64
import re
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(1, str(Path(__file__).resolve().parents[1]))

from services import evaluator, notifier  # noqa: E402


DEMO_USER = "demo-recipient"
STORE_NAMES = {"tesco": "Tesco", "auchan": "Auchan"}

# Six real catalogue products, two rows of the email's grid, as listed on 2026-12-05
# and 2026-12-06. Where a store had a promotion then the prices are real
# (regular → promo or loyalty), the others are sample drops.
_TESCO_IMG = "https://digitalcontent.api.tesco.com/v2/media/ghs/"
_AUCHAN_IMG = "https://ahuazurewebblob0-d2geauehc9ekc7ey.z01.azurefd.net/auchan/cache/product_medium/product/"
SAMPLE_DROPS = [
    {
        "ref": "tesco:120580414", "store": "tesco", "groupId": "g:5099873038758",
        "productName": "Jack Daniel's Gentleman Jack Tennessee whiskey 40% 0,7 l",
        "oldPrice": 12190.0, "newPrice": 10490.0,
        "imageUrl": _TESCO_IMG + "2ef9bc5b-635d-4475-8e06-664054a913a4/"
                    "b1306e7d-6737-4be4-a900-454f90623178_889289041.jpeg?h=225&w=225",
    },
    {
        "ref": "auchan:684419", "store": "auchan", "groupId": "g:5998829901743",
        "productName": "Jameson Irish whiskey 40% 700 ml",
        "oldPrice": 8749.0, "newPrice": 6999.0,
        "imageUrl": _AUCHAN_IMG + "34128549/01_158157572_front_134810008.png",
    },
    {
        "ref": "auchan:1786", "store": "auchan", "groupId": "g:80176800",
        "productName": "Nutella kenhető kakaós mogyorókrém 750 g",
        "oldPrice": 3299.0, "newPrice": 2799.0,
        "imageUrl": _AUCHAN_IMG + "33551130/01_275929_front_1596630880.png",
    },
    {
        "ref": "tesco:202935214", "store": "tesco", "groupId": "g:7613036299497",
        "productName": "Nescafé Gold azonnal oldódó kávé 100 g",
        "oldPrice": 4069.0, "newPrice": 2199.0,
        "imageUrl": _TESCO_IMG + "0eb7f69e-f118-4466-ab10-054f05b24605/"
                    "cee1685f-4cff-4da5-bb80-8adf9cb130b1_833992187.jpeg?h=225&w=225",
    },
    {
        "ref": "tesco:220339883", "store": "tesco", "groupId": "g:5999109583352",
        "productName": "Finish Quantum mosogatógép-kapszula 120 db",
        "oldPrice": 8490.0, "newPrice": 6499.0,
        "imageUrl": _TESCO_IMG + "83b0aa77-d580-491f-ad90-7b39c03220f8/"
                    "4c3839b7-d746-4464-8e6f-181b6752d4e8_682953094.jpeg?h=225&w=225",
    },
    {
        "ref": "auchan:678590", "store": "auchan", "groupId": "g:5993330000039",
        "productName": "Coca-Cola colaízű szénsavas üdítőital 1,75 l",
        "oldPrice": 759.0, "newPrice": 679.0,
        "imageUrl": _AUCHAN_IMG + "35328133/01_158145744_front_084142.png",
    },
]

_EMAIL = re.compile(r"^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$")


def sample_alerts(drops: list[dict]) -> list[dict]:
    """One group alert per product, watching both stores, as a signed-in user would set."""
    highest: dict[str, float] = {}
    for drop in drops:
        group = drop["groupId"]
        highest[group] = max(highest.get(group, 0.0), drop["oldPrice"])
    return [
        {
            "userId": DEMO_USER,
            "target": group,
            "stores": sorted(STORE_NAMES),
            "alertType": "TARGET_PRICE",
            "targetPrice": price - 1,
        }
        for group, price in highest.items()
    ]


def demo_items() -> list[dict]:
    """The digest items the daily trigger would build for the sample drops."""
    triggered = evaluator.evaluate(sample_alerts(SAMPLE_DROPS), SAMPLE_DROPS, set(STORE_NAMES))
    for item in triggered:
        item["storeName"] = STORE_NAMES.get(item["store"], item["store"])
    items = evaluator.group_by_user(triggered).get(DEMO_USER, [])
    # The same order the trigger sends: by product name, then offer.
    items.sort(key=lambda item: (item.get("productName") or "", item.get("productId") or ""))
    return items


async def _send(address: str, items: list[dict]) -> bool:
    """One email to one address, through the trigger's own sender."""
    images = await notifier.fetch_inline_images(item.get("imageUrl") for item in items)
    print(f"Embedded {len(images)} product photos; the others are linked.")
    return await notifier._send_one(address, items, demo=True, images=images)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--to", help="the one address to send the demo to")
    parser.add_argument("--send", action="store_true", help="send it; without this only a preview is written")
    parser.add_argument("--out", type=Path, help="write the rendered HTML here")
    args = parser.parse_args(argv)
    if args.send and (not args.to or not _EMAIL.match(args.to)):
        print("--send needs exactly one valid address in --to.", file=sys.stderr)
        return 2

    items = demo_items()
    subject = notifier._subject(items, demo=True)
    print(f"Subject: {subject}")
    for item in items:
        print(f"  {item['storeName']:<7} {item['productName']}: {item['oldPrice']:.0f} -> {item['newPrice']:.0f} Ft")
    if args.out:
        # Embed the same photos the email embeds, so the file looks like the inbox.
        images = asyncio.run(notifier.fetch_inline_images(item.get("imageUrl") for item in items))
        sources = {
            url: f"data:{content_type};base64,{base64.b64encode(content).decode()}"
            for url, (content, content_type) in images.items()
        }
        args.out.write_text(notifier._render(items, sources=sources), encoding="utf-8")
        print(f"Preview written to {args.out}")

    if not args.send:
        print("Preview only. Add --send --to <address> to send one email.")
        return 0

    if not asyncio.run(_send(args.to, items)):
        print("Not sent: check RESEND_API_KEY, RESEND_FROM and the alert-service log.", file=sys.stderr)
        return 1
    print(f"Sent 1 demo email to {args.to}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
