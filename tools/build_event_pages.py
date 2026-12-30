#!/usr/bin/env python3
"""Jana halaman statik per-event untuk Musim Lab (SEO + pratonton kongsi).

Kenapa: GitHub Pages tiada server-side rendering, jadi `event.html?id=...`
tidak boleh memberi og:image / og:title kepada WhatsApp, Telegram, Threads
atau Googlebot (semua meta diisi oleh JavaScript). Skrip ini menjana satu
halaman HTML statik bagi setiap event Published:

    events/<slug>.html   +   events/slugs.json  (peta Event ID -> slug)

Halaman ini mengandungi kandungan penuh tanpa JavaScript: tajuk, tarikh,
tempat, harga, masa mula, tarikh tutup pendaftaran, penerangan, senarai
persediaan dan JSON-LD Event/BreadcrumbList.

Jalankan dari akar repo:
    python3 tools/build_event_pages.py

Slug yang sudah wujud dikekalkan (supaya URL tidak berubah bila nama event
diedit). Halaman untuk event Draft/dipadam akan dibuang.
"""
import html
import json
import os
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone

API_URL = "https://script.google.com/macros/s/AKfycbzu4qbKn_xYoTe27-bymq0ACqMj0LIVlhpUd-0kPIHYfvtQa2wfrdck_RuFA32Qf9HG/exec"
SITE_BASE = "https://triplea-lab.github.io/musimlab/"
OUT_DIR = "events"
SLUG_FILE = os.path.join(OUT_DIR, "slugs.json")

MONTHS = ["Januari", "Februari", "Mac", "April", "Mei", "Jun",
          "Julai", "Ogos", "September", "Oktober", "November", "Disember"]
MONTHS_SHORT = ["JAN", "FEB", "MAC", "APR", "MEI", "JUN",
                "JUL", "OGO", "SEP", "OKT", "NOV", "DIS"]
DAYS = ["Isnin", "Selasa", "Rabu", "Khamis", "Jumaat", "Sabtu", "Ahad"]

CATS = {
    "Muzik & Konsert": ("🎵", "#7c3aed"),
    "Sukan & Outdoor": ("⚽", "#ea580c"),
    "Budaya & Agama": ("🕌", "#16a34a"),
    "Teknologi & Perniagaan": ("💼", "#2563eb"),
    "Gaya Hidup": ("✨", "#db2777"),
    "Local": ("🏘️", "#d97706"),
    "Cuti Sekolah": ("🎒", "#0891b2"),
    "Musim": ("🌦️", "#4f46e5"),
}


def get(action):
    req = urllib.request.Request(API_URL + "?action=" + action,
                                 headers={"User-Agent": "musimlab-pages/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        payload = json.loads(r.read().decode("utf-8"))
    if not payload.get("success"):
        raise RuntimeError("API %s gagal: %s" % (action, payload))
    return payload.get("data") or []


def esc(v):
    return html.escape(str(v or ""), quote=True)


def plain(v):
    return re.sub(r"\s+", " ", str(v or "")).strip()


def parse_date(value):
    """Terima 'YYYY-MM-DD' atau ISO UTC dari Sheets (cth 2027-01-08T16:00:00.000Z
    = 9 Jan 2027 waktu Malaysia). Pulangkan date atau None."""
    s = str(value or "").strip()
    if not s:
        return None
    if "T" in s:
        iso = s.replace("Z", "+00:00")
        try:
            dt = datetime.fromisoformat(iso)
        except ValueError:
            dt = None
        if dt is not None:
            if dt.tzinfo is not None:
                dt = dt.astimezone(timezone(timedelta(hours=8)))
            return dt.date()
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", s)
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", s)
    if m:
        try:
            return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        except ValueError:
            return None
    return None


def fmt_date(d):
    return "%d %s %d" % (d.day, MONTHS[d.month - 1], d.year) if d else ""


def fmt_range(start, end):
    if not start:
        return "—", ""
    if end and end != start:
        if start.month == end.month and start.year == end.year:
            main = "%d – %d %s %d" % (start.day, end.day, MONTHS_SHORT[start.month - 1], start.year)
        elif start.year == end.year:
            main = "%d %s – %d %s %d" % (start.day, MONTHS_SHORT[start.month - 1], end.day, MONTHS_SHORT[end.month - 1], start.year)
        else:
            main = "%d %s %d – %d %s %d" % (start.day, MONTHS_SHORT[start.month - 1], start.year,
                                            end.day, MONTHS_SHORT[end.month - 1], end.year)
        sub = "%s – %s" % (DAYS[start.weekday()], DAYS[end.weekday()])
        return main, sub
    return "%d %s %d" % (start.day, MONTHS_SHORT[start.month - 1], start.year), DAYS[start.weekday()]


def fmt_time_bm(hhmm):
    m = re.match(r"^(\d{1,2})[.:](\d{2})", str(hhmm or "").strip())
    if not m:
        return str(hhmm or "")
    h = int(m.group(1))
    ap = "pagi" if h < 12 else ("tengah hari" if h < 14 else ("petang" if h < 19 else "malam"))
    h12 = 12 if h % 12 == 0 else h % 12
    return "%d:%s %s" % (h12, m.group(2), ap)


def is_free(price):
    return bool(re.match(r"^(percuma|free|rm\s*0+(\.0+)?|0)$", str(price or "").strip(), re.I))


def drive_direct(url):
    """Tukar pautan Google Drive kepada pautan gambar terus (sama seperti event.html)."""
    u = str(url or "").strip()
    if not u:
        return ""
    if "lh3.googleusercontent.com" in u or "drive.google.com/thumbnail" in u:
        return u
    m = re.search(r"/file/d/([^/?]+)", u) or re.search(r"[?&]id=([^&]+)", u) or re.search(r"/d/([^/?]+)", u)
    if m:
        return "https://lh3.googleusercontent.com/d/%s=w1200" % m.group(1)
    return u


def parse_images(raw):
    out = []
    for part in re.split(r"[\n|]", str(raw or "")):
        p = part.strip()
        if p:
            out.append(drive_direct(p))
    return out


def slugify(name, event_id):
    s = str(name or "").lower().replace("&", " dan ")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    s = re.sub(r"-+", "-", s)[:70].strip("-")
    if not s:
        s = "event-" + re.sub(r"[^a-z0-9]+", "", str(event_id).lower())[-6:]
    return s


def json_ld(obj):
    return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")


PAGE = """<!DOCTYPE html>
<html lang="ms">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>{title} — Musim Lab</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{canonical}">
<meta name="theme-color" content="#ffffff">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Musim Lab">
<meta property="og:locale" content="ms_MY">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="{image}">
<meta property="og:url" content="{canonical}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{image}">
<link rel="icon" href="../assets/favicon.ico">
<link rel="apple-touch-icon" href="../assets/apple-touch-icon.png">
<link rel="stylesheet" href="../assets/event-page.css">
<script type="application/ld+json">{ld_event}</script>
<script type="application/ld+json">{ld_breadcrumb}</script>
</head>
<body>
<header class="top-header">
  <a class="back-btn" href="../index.html">← Kalendar</a>
  <span class="header-brand">MUSIMLAB</span>
</header>

<main>
  {hero}
  <div class="content">
    <div class="cat-pill" style="background:{cat_bg};color:{cat_fg}">
      <span class="cat-dot" style="background:{cat_fg}"></span>{cat_icon} {cat_name}
    </div>

    <div class="date-range-block">
      <div class="date-range-main">{date_main}</div>
      <div class="date-range-sub">{date_sub}</div>
    </div>

    <h1 class="detail-title">{name}</h1>
    {location_html}
    <div class="detail-synopsis">{short}</div>
    {info_html}
    {full_html}
    {prep_html}
    <div class="detail-actions">
      {official_html}
      <button type="button" class="action-btn share full" id="shareBtn">📤 Kongsi Event Ini</button>
      <a class="action-btn secondary full" href="../index.html">📅 Buka Kalendar Musim Lab</a>
    </div>
    <div class="footer-note">
      Dikemaskini oleh <strong>Musim Lab</strong> — kalendar event, musim, cuti umum &amp; berita Malaysia.
      <a href="../index.html">Lihat event lain</a>.
    </div>
  </div>
</main>

<div class="toast" id="toast"></div>
<script>
(function () {{
  var btn = document.getElementById("shareBtn");
  var toast = document.getElementById("toast");
  function showToast(msg) {{
    toast.textContent = msg;
    toast.classList.add("show");
    setTimeout(function () {{ toast.classList.remove("show"); }}, 2000);
  }}
  btn.addEventListener("click", function () {{
    var url = document.querySelector('link[rel="canonical"]').href;
    var data = {{ title: document.title, text: {share_text}, url: url }};
    if (navigator.share) {{
      navigator.share(data).catch(function () {{}});
    }} else if (navigator.clipboard) {{
      navigator.clipboard.writeText({share_text} + "\\n" + url).then(function () {{ showToast("📋 Link disalin!"); }});
    }}
  }});
}})();
</script>
</body>
</html>
"""

CSS = """*{box-sizing:border-box}
body{margin:0;background:#f7f7f8;color:#171717;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;line-height:1.6}
a{color:inherit}
img{max-width:100%;display:block}
main{max-width:760px;margin:0 auto;padding-bottom:72px}
.top-header{background:#fff;padding:12px 16px;border-bottom:1px solid #eee;position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:12px}
.back-btn{background:#f1f1f3;padding:8px 12px;border-radius:10px;font-size:13px;font-weight:700;text-decoration:none}
.header-brand{font-size:14px;font-weight:800;letter-spacing:-.3px}
.hero{width:100%;aspect-ratio:16/9;object-fit:cover;background:#e9e9ef}
.hero-fallback{width:100%;aspect-ratio:16/9;display:flex;align-items:center;justify-content:center;font-size:72px;background:linear-gradient(135deg,#ede9fe,#fce7f3)}
.content{padding:18px 16px 8px}
.cat-pill{display:inline-flex;align-items:center;gap:7px;padding:5px 11px;border-radius:999px;font-size:11px;font-weight:800;margin-bottom:14px}
.cat-pill .cat-dot{width:8px;height:8px;border-radius:50%}
.date-range-main{font-size:20px;font-weight:900;letter-spacing:-.4px}
.date-range-sub{font-size:12px;font-weight:700;color:#8a8a94;margin-bottom:10px}
.detail-title{font-size:26px;font-weight:900;letter-spacing:-.8px;line-height:1.2;margin:6px 0 10px}
.detail-meta{font-size:13px;color:#666;margin-bottom:14px}
.detail-synopsis{font-size:15px;line-height:1.75;color:#333;margin-bottom:18px;white-space:pre-line}
.info-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 20px}
.info-card{background:#fff;border:1px solid #ececf0;border-radius:14px;padding:12px 14px}
.info-card .ic{font-size:16px;margin-bottom:6px}
.info-card .lbl{font-size:10px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:#8a8a94;margin-bottom:3px}
.info-card .val{font-size:15px;font-weight:800}
.info-card .sub{font-size:11px;font-weight:700;color:#8a8a94;margin-top:3px}
.info-card.free{border-color:#bbf7d0;background:#f0fdf4}
.info-card.free .val{color:#15803d}
.info-card.closed{border-color:#fecaca;background:#fef2f2}
.info-card.closed .val{color:#b91c1c}
.section-title{font-size:15px;font-weight:900;margin:22px 0 10px}
.prep-list{list-style:none;padding:0;margin:0;display:grid;gap:8px}
.prep-list li{background:#fff;border:1px solid #ececf0;border-radius:12px;padding:10px 12px;font-size:13px;font-weight:700}
.prep-list li span{display:block;font-size:11px;font-weight:600;color:#8a8a94;margin-top:2px}
.prep-list li a{font-size:11px;font-weight:800;color:#7c3aed}
.detail-actions{display:flex;flex-direction:column;gap:8px;margin:26px 0 18px}
.action-btn{display:block;width:100%;text-align:center;padding:14px 16px;border-radius:14px;font-size:14px;font-weight:800;text-decoration:none;border:0;cursor:pointer;font-family:inherit}
.action-btn.primary{background:#171717;color:#fff}
.action-btn.secondary{background:#fff;color:#171717;border:1px solid #e5e5ea}
.action-btn.share{background:#ede9fe;color:#6d28d9}
.footer-note{font-size:12px;color:#8a8a94;text-align:center;margin:18px 0 0;line-height:1.7}
.footer-note a{font-weight:800;color:#7c3aed;text-decoration:none}
.toast{position:fixed;left:50%;bottom:28px;transform:translate(-50%,16px);background:#171717;color:#fff;padding:12px 18px;border-radius:12px;font-size:13px;font-weight:600;opacity:0;pointer-events:none;transition:all .25s}
.toast.show{opacity:1;transform:translate(-50%,0)}
@media (min-width:700px){.detail-title{font-size:32px}}
"""


def build_page(e, slug, prep_items, today):
    name = plain(e.get("Event Name")) or "Event"
    category = plain(e.get("Category")) or "Lain-lain"
    icon, color = CATS.get(category, ("📍", "#7c3aed"))
    start = parse_date(e.get("Start Date"))
    end = parse_date(e.get("End Date"))
    deadline = parse_date(e.get("Tarikh Tutup"))
    price = plain(e.get("Harga"))
    time_str = plain(e.get("Masa Mula"))
    loc = plain(e.get("Location"))
    negeri = plain(e.get("Negeri"))
    short = str(e.get("Short Description") or "").strip()
    full = str(e.get("Description") or "").strip()
    link = str(e.get("Official Link") or "").strip()
    images = parse_images(e.get("Image URL"))

    canonical = SITE_BASE + "events/" + slug + ".html"
    desc_src = plain(short or full) or name
    meta_desc = desc_src[:155].strip()
    image = images[0] if images else ""

    date_main, date_sub = fmt_range(start, end)
    loc_line = loc
    if negeri and negeri.lower() not in loc.lower():
        loc_line = ", ".join(x for x in [loc, negeri] if x)

    # Info pantas
    cards = []
    if price:
        free = is_free(price)
        cards.append('<div class="info-card%s"><div class="ic">💰</div><div class="lbl">Harga</div>'
                     '<div class="val">%s</div></div>' % (" free" if free else "", esc("PERCUMA" if free else price)))
    if time_str:
        cards.append('<div class="info-card"><div class="ic">🕐</div><div class="lbl">Masa mula</div>'
                     '<div class="val">%s</div></div>' % esc(fmt_time_bm(time_str)))
    if deadline:
        days = (deadline - today).days
        closed = days < 0
        sub = "Pendaftaran ditutup" if closed else ("Tutup hari ini" if days == 0 else "%d hari lagi" % days)
        cards.append('<div class="info-card%s"><div class="ic">⏳</div><div class="lbl">Tutup pendaftaran</div>'
                     '<div class="val">%s</div><div class="sub">%s</div></div>'
                     % (" closed" if closed else "", esc(fmt_date(deadline)), esc(sub)))
    info_html = '<div class="info-grid">%s</div>' % "".join(cards) if cards else ""

    # Penerangan penuh (perenggan)
    full_html = ""
    if full and full != short:
        paras = [esc(p.strip()) for p in re.split(r"\n\s*\n|\n", full) if p.strip()]
        full_html = '<div class="detail-synopsis">%s</div>' % "<br>".join(paras)

    # Persediaan
    prep_html = ""
    if prep_items:
        lis = []
        for it in prep_items:
            nm = esc(plain(it.get("Name")))
            ds = esc(plain(it.get("Description"))[:160])
            pr = plain(it.get("Price"))
            url = str(it.get("URL") or "").strip()
            line = (it.get("Icon") or "🛍️") + " " + nm
            if pr:
                line += " · RM " + esc(pr)
            extra = ("<span>%s</span>" % ds if ds else "") + (
                ' <a href="%s" target="_blank" rel="noopener">Beli →</a>' % esc(url) if url else "")
            lis.append("<li>%s%s</li>" % (line, extra))
        prep_html = ('<div class="section-title">🛍️ Persediaan &amp; Barang Perlu</div>'
                     '<ul class="prep-list">%s</ul>' % "".join(lis))

    # Helaian utama
    if images:
        hero = '<img class="hero" src="%s" alt="%s" loading="eager">' % (esc(images[0]), esc(name))
    else:
        hero = '<div class="hero-fallback">%s</div>' % icon

    location_html = ('<div class="detail-meta">📍 %s</div>' % esc(loc_line)) if loc_line else ""
    official_html = ('<a class="action-btn primary full" href="%s" target="_blank" rel="noopener">'
                     '🔗 Laman Rasmi</a>' % esc(link)) if link else ""
    share_text = json.dumps("%s — %s%s" % (name, date_main, (" • " + loc_line) if loc_line else ""),
                            ensure_ascii=False)

    # JSON-LD Event
    addr = {"@type": "PostalAddress", "addressCountry": "MY"}
    if loc:
        addr["streetAddress"] = loc
    if negeri:
        addr["addressLocality"] = negeri
        addr["addressRegion"] = negeri
    schema = {
        "@context": "https://schema.org",
        "@type": "Event",
        "name": name,
        "url": canonical,
        "description": meta_desc if meta_desc != name else desc_src[:300],
        "startDate": start.isoformat() if start else "",
        "eventStatus": "https://schema.org/EventScheduled",
        "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
        "inLanguage": "ms-MY",
        "location": {"@type": "Place", "name": loc or negeri or "Malaysia", "address": addr},
        "organizer": {"@type": "Organization", "name": "Musim Lab", "url": SITE_BASE},
        "keywords": category,
    }
    if end:
        schema["endDate"] = end.isoformat()
    if images:
        schema["image"] = images[0] if len(images) == 1 else images[:5]
    if time_str:
        m = re.match(r"^(\d{1,2})[.:](\d{2})", time_str)
        if m and start:
            schema["startDate"] = "%sT%02d:%s:00+08:00" % (start.isoformat(), int(m.group(1)), m.group(2))
    if price:
        offer = {"@type": "Offer", "priceCurrency": "MYR", "url": link or canonical}
        if is_free(price):
            offer["price"] = "0"
        else:
            mm = re.search(r"\d+(?:[.,]\d+)?", price)
            if mm:
                offer["price"] = mm.group(0).replace(",", ".")
        if "price" in offer:
            if deadline:
                offer["validThrough"] = deadline.isoformat() + "T23:59:59+08:00"
                offer["availability"] = "https://schema.org/SoldOut" if deadline < today else "https://schema.org/InStock"
            else:
                offer["availability"] = "https://schema.org/InStock"
            schema["offers"] = offer
    breadcrumb = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Musim Lab", "item": SITE_BASE},
            {"@type": "ListItem", "position": 2, "name": name, "item": canonical},
        ],
    }

    return PAGE.format(
        title=esc(name), desc=esc(meta_desc), canonical=esc(canonical), image=esc(image),
        ld_event=json_ld(schema), ld_breadcrumb=json_ld(breadcrumb),
        hero=hero, cat_bg=color + "1a", cat_fg=color, cat_icon=icon, cat_name=esc(category),
        date_main=esc(date_main), date_sub=esc(date_sub), name=esc(name),
        location_html=location_html, short=esc(short), info_html=info_html, full_html=full_html,
        prep_html=prep_html, official_html=official_html, share_text=share_text,
    )


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    today = date.today()

    events = get("getEvents")
    items = {str(i.get("Item ID")): i for i in get("getItems")}
    mappings = get("getAllEventItems") or []
    prep_by_event = {}
    for m in mappings:
        eid = str(m.get("Event ID") or "")
        iid = str(m.get("Item ID") or "")
        if eid and iid in items:
            prep_by_event.setdefault(eid, []).append(items[iid])

    # Peta slug sedia ada (kekalkan URL lama)
    existing = {}
    if os.path.exists(SLUG_FILE):
        try:
            with open(SLUG_FILE, encoding="utf-8") as f:
                existing = json.load(f) or {}
        except Exception:
            existing = {}

    slugs = dict(existing)
    used = {s: i for i, s in existing.items() if i}
    written = []
    published_ids = set()

    for e in sorted(events, key=lambda x: str(x.get("Start Date") or ""), reverse=True):
        eid = str(e.get("Event ID") or "").strip()
        if not eid:
            continue
        if str(e.get("Status") or "").strip().lower() == "draft":
            continue
        published_ids.add(eid)
        slug = slugs.get(eid)
        if not slug:
            base = slugify(e.get("Event Name"), eid)
            slug = base
            i = 2
            while slug in used and used[slug] != eid:
                slug = "%s-%d" % (base, i)
                i += 1
            slugs[eid] = slug
        used[slug] = eid
        page = build_page(e, slug, prep_by_event.get(eid, []), today)
        path = os.path.join(OUT_DIR, slug + ".html")
        with open(path, "w", encoding="utf-8") as f:
            f.write(page)
        written.append(slug)

    # Buang halaman lapuk (event Draft / dipadam)
    keep = set(s + ".html" for s in written)
    removed = 0
    for fn in os.listdir(OUT_DIR):
        if fn.endswith(".html") and fn not in keep:
            os.remove(os.path.join(OUT_DIR, fn))
            removed += 1

    # Simpan peta slug (hanya event yang masih Published + yang lama kekal)
    with open(SLUG_FILE, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(slugs.items())), f, ensure_ascii=False, indent=1)
        f.write("\n")

    with open(os.path.join("assets", "event-page.css"), "w", encoding="utf-8") as f:
        f.write(CSS)

    print("Halaman statik: %d ditulis, %d dibuang. Peta slug: %s" % (len(written), removed, SLUG_FILE))


if __name__ == "__main__":
    sys.exit(main())
