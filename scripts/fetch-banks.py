#!/usr/bin/env python3
"""يجلب أسعار العملات من شاشات البنوك المصرية (مصدر: 3omlla) ويحفظها
كملفات ثابتة تُبث مع الموقع على GitHub Pages، لأن واجهة المصدر لا تسمح
بالجلب المباشر من متصفح الزائر (CORS). يعمل داخل GitHub Actions فقط،
ولا يحتاج أي خادم أو Vercel.

الاستخدام: python3 scripts/fetch-banks.py
"""
import json
import statistics
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
HEADERS = {"User-Agent": "sagha-misr-pro/1.0 (+https://github.com/pcamirhome-del/sagha-misr-pro)"}
HISTORY_CURRENCIES = ["USD", "EUR", "GBP", "SAR", "AED", "KWD"]


def get_json(url: str):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def fetch_rates() -> dict:
    d = get_json("https://3omlla.com/api/rates")
    if not d.get("success") or not d.get("data", {}).get("USD"):
        raise RuntimeError("unexpected rates payload")
    keep = ("bankSlug", "bankNameEn", "bankNameAr", "currencyCode", "currencyNameAr",
            "flagEmoji", "buyRate", "sellRate", "buyDiff", "sellDiff", "frozenSince", "scrapedAt")
    data = {code: [{k: row.get(k) for k in keep} for row in rows]
            for code, rows in d["data"].items()}
    return {"success": True, "data": data, "count": d.get("count"),
            "updatedAt": d.get("updatedAt"), "source": "3omlla.com"}


def fetch_history(code: str) -> list:
    """متوسط شراء/بيع البنوك لكل يوم خلال آخر 30 يوماً."""
    d = get_json(f"https://3omlla.com/api/rates/history?currency={code}&period=30d")
    by_day = defaultdict(lambda: {"buy": [], "sell": []})
    for series in d.get("series", []):
        for point in series.get("data", []):
            day = point["timestamp"][:10]
            if point.get("buyRate"):
                by_day[day]["buy"].append(point["buyRate"])
            if point.get("sellRate"):
                by_day[day]["sell"].append(point["sellRate"])
    out = []
    for day in sorted(by_day):
        buys, sells = by_day[day]["buy"], by_day[day]["sell"]
        if buys and sells:
            out.append({"date": day,
                        "buy": round(statistics.median(buys), 4),
                        "sell": round(statistics.median(sells), 4)})
    return out


def main() -> int:
    DATA.mkdir(exist_ok=True)
    rates = fetch_rates()
    (DATA / "banks.json").write_text(
        json.dumps(rates, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    banks = {r["bankSlug"] for rows in rates["data"].values() for r in rows}
    print(f"banks.json: {len(rates['data'])} currencies, {len(banks)} banks, "
          f"updatedAt={rates['updatedAt']}")

    history = {}
    for code in HISTORY_CURRENCIES:
        try:
            history[code] = fetch_history(code)
            print(f"history {code}: {len(history[code])} days")
        except Exception as e:  # لا نوقف النشر بسبب عملة واحدة
            print(f"history {code} failed: {e}", file=sys.stderr)
    if history:
        (DATA / "history.json").write_text(
            json.dumps(history, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
