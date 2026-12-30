#!/usr/bin/env python3
"""Jana sitemap.xml Musim Lab daripada API (events, seasons, news).

Jalankan dari akar repo:
    python3 tools/build_sitemap.py

Salinan statik sitemap.xml disimpan dalam repo supaya Googlebot boleh baca
walaupun tanpa menjalankan JavaScript. Jalankan semula bila banyak event
baharu ditambah (atau letak dalam cron/skrip).
"""
import json
import os
import sys
import urllib.request
from datetime import date
from xml.sax.saxutils import escape

API_URL = "https://script.google.com/macros/s/AKfycbzu4qbKn_xYoTe27-bymq0ACqMj0LIVlhpUd-0kPIHYfvtQa2wfrdck_RuFA32Qf9HG/exec"
BASE = "https://triplea-lab.github.io/musimlab/"
OUT = "sitemap.xml"
TODAY = date.today().isoformat()


def get(action):
    req = urllib.request.Request(API_URL + "?action=" + action, headers={"User-Agent": "musimlab-sitemap/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        payload = json.loads(r.read().decode("utf-8"))
    if not payload.get("success"):
        raise RuntimeError("API %s gagal: %s" % (action, payload))
    return payload.get("data") or []


def lastmod(row):
    raw = str(row.get("Updated") or row.get("Created") or "").strip()
    if len(raw) >= 10 and raw[4] == "-" and raw[7] == "-":
        return raw[:10]
    return TODAY


def url_entry(loc, lastmod_value, changefreq, priority):
    parts = ["  <url>", "    <loc>%s</loc>" % escape(loc)]
    if lastmod_value:
        parts.append("    <lastmod>%s</lastmod>" % lastmod_value)
    parts.append("    <changefreq>%s</changefreq>" % changefreq)
    parts.append("    <priority>%s</priority>" % priority)
    parts.append("  </url>")
    return "\n".join(parts)


def load_slugs():
    """Peta Event ID -> slug dari tools/build_event_pages.py (halaman statik)."""
    path = os.path.join("events", "slugs.json")
    if not os.path.exists(path):
        return {}
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f) or {}
    except Exception:
        return {}


def main():
    events = get("getEvents")
    seasons = get("getSeasons")
    news = get("getNews")
    slugs = load_slugs()

    entries = [url_entry(BASE, TODAY, "daily", "1.0")]

    n_events = 0
    for e in sorted(events, key=lambda x: str(x.get("Start Date") or "")):
        if str(e.get("Status") or "").strip().lower() == "draft":
            continue
        eid = str(e.get("Event ID") or "").strip()
        if not eid:
            continue
        slug = slugs.get(eid)
        loc = (BASE + "events/" + slug + ".html") if slug else (BASE + "event.html?id=" + eid)
        entries.append(url_entry(loc, lastmod(e), "weekly", "0.8"))
        n_events += 1

    n_seasons = 0
    for s in seasons:
        if str(s.get("Status") or "").strip().lower() != "active":
            continue
        sid = str(s.get("Season ID") or "").strip()
        if not sid:
            continue
        entries.append(url_entry(BASE + "event.html?season=" + sid, lastmod(s), "weekly", "0.6"))
        n_seasons += 1

    n_news = 0
    for n in news:
        if str(n.get("Status") or "").strip().lower() != "active":
            continue
        nid = str(n.get("News ID") or "").strip()
        if not nid:
            continue
        entries.append(url_entry(BASE + "event.html?news=" + nid, lastmod(n), "weekly", "0.7"))
        n_news += 1

    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
           + "\n".join(entries) + "\n</urlset>\n")
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(xml)
    print("sitemap.xml ditulis: %d event, %d musim, %d berita (jumlah %d URL)"
          % (n_events, n_seasons, n_news, len(entries)))


if __name__ == "__main__":
    sys.exit(main())
