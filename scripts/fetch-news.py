#!/usr/bin/env python3
"""جلب آخر أخبار الاقتصاد المصري (ذهب، دولار، بنوك) من خلاصات أخبار جوجل
وحفظها في data/news.json ليقرأها التطبيق من نفس الموقع.
يعمل داخل GitHub Actions كل 10 دقائق — مجاناً وبدون أي خادم."""
import json
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

QUERIES = [
    "أسعار الذهب مصر",
    "الدولار البنك المركزي المصري",
    "اقتصاد مصر البورصة",
]
OUT = Path(__file__).resolve().parent.parent / "data" / "news.json"


def fetch(query: str):
    q = urllib.parse.quote(query)
    url = f"https://news.google.com/rss/search?q={q}&hl=ar-EG&gl=EG&ceid=EG:ar"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (SaghaMisrPro)"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return ET.fromstring(r.read())


def clean(title: str, source: str) -> str:
    title = re.sub(r"\s+", " ", title or "").strip()
    if source and title.endswith(" - " + source):
        title = title[: -(len(source) + 3)].strip()
    return title


def main():
    items, seen = [], set()
    for query in QUERIES:
        try:
            root = fetch(query)
        except Exception as e:  # noqa: BLE001
            print(f"warn: {query}: {e}")
            continue
        for item in root.iter("item"):
            title_el = item.find("title")
            link_el = item.find("link")
            date_el = item.find("pubDate")
            source_el = item.find("source")
            source = (source_el.text or "").strip() if source_el is not None else ""
            title = clean(title_el.text if title_el is not None else "", source)
            link = (link_el.text or "").strip() if link_el is not None else ""
            if not title or not link or title in seen:
                continue
            seen.add(title)
            try:
                published = parsedate_to_datetime(date_el.text).astimezone(timezone.utc)
            except Exception:  # noqa: BLE001
                published = datetime.now(timezone.utc)
            items.append({
                "title": title,
                "link": link,
                "source": source or "أخبار جوجل",
                "publishedAt": published.isoformat(),
            })
    items.sort(key=lambda x: x["publishedAt"], reverse=True)
    items = items[:30]
    if not items:
        raise SystemExit("no news fetched; keeping previous file")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "items": items,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"news: {len(items)} items -> {OUT}")


if __name__ == "__main__":
    main()
