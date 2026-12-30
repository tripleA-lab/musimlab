# musimlab
Malaysia Event Calendar, Seasonal alert and Preparation Guides

Laman: https://triplea-lab.github.io/musimlab/

## Struktur
- `index.html` — laman utama (kalendar, carian + tapis, event akan datang, musim, berita)
- `event.html` — halaman butiran (`?id=EVT-...`, `?season=SEASON-...`, `?news=NEWS-...`)
- `events/<slug>.html` — **halaman statik per-event** (dijana; SEO + pratonton kongsi WhatsApp/Threads)
- `events/slugs.json` — peta `Event ID → slug` (URL statik kekal stabil)
- `apps-script/Code.gs` — backend Google Apps Script (API + admin + audit log)
- `sitemap.xml`, `robots.txt` — SEO
- `tools/build_event_pages.py` — jana semula `events/*.html` + `slugs.json`
- `tools/build_sitemap.py` — jana semula `sitemap.xml` dari API (guna URL statik bila ada)
- `tools/test_cache.js` — ujian unit lapisan cache (stub, tiada panggilan Google)
- `mall-musimlab-26/` — panel admin

## Halaman statik per-event (#1)
GitHub Pages tiada server-side rendering, jadi `event.html?id=...` tidak boleh memberi
`og:image` / `og:title` kepada WhatsApp, Telegram, Threads atau Googlebot. Setiap event
`Published` kini ada halaman HTML statik sendiri di `events/<slug>.html` (kandungan penuh
tanpa JavaScript: tarikh, tempat, harga, masa mula, tarikh tutup, penerangan, senarai
persediaan, JSON-LD Event + BreadcrumbList).

```
python3 tools/build_event_pages.py     # jana semula halaman statik
python3 tools/build_sitemap.py         # sitemap guna URL statik
```
Jalankan kedua-dua skrip selepas tambah/edit event, kemudian commit `events/` + `sitemap.xml`.
Slug sedia ada dikekalkan (nama event ditukar tidak menukar URL). Halaman event Draft/dipadam
dibuang automatik. `event.html?id=...` masih berfungsi dan canonical-nya menunjuk ke halaman
statik. `index.html` guna `events/slugs.json` untuk pautan kongsi & butang "Buka halaman event".

## Medan baru event (#2)
Lajur baharu di hujung helaian Events (Code.gs v7.3, ditambah automatik oleh
`ensureEventHeaders_`): `Harga` (P), `Masa Mula` (Q, `HH:MM`), `Tarikh Tutup Pendaftaran` (R).
API memulangkan `Harga`, `Masa Mula`, `Tarikh Tutup`. Admin ada input untuk ketiga-tiganya.
`event.html` dan halaman statik memaparkan kad Harga / Masa mula / Tutup pendaftaran,
lencana `PERCUMA` & `Pendaftaran ditutup`, dan JSON-LD `offers` (harga MYR, `validThrough`,
`availability`).

## API (Code.gs v7.3)
- Semua action GET awam dicache 5 minit dalam `CacheService` (nilai besar dipecah ikut chunk).
  Setiap tulisan admin/ejen menaikkan *cache generation*, jadi cache lama terus tak dipakai.
- Action baru `getBootstrap` memulangkan `events, seasons, holidays, news, items, eventItems,
  seasonItems, newsItems` dalam satu permintaan. `index.html` guna ini dulu; kalau gagal
  (contoh: backend belum dideploy), ia jatuh balik kepada 8 fetch lama.

### Deploy Code.gs
Salin `apps-script/Code.gs` ke editor Apps Script → **Deploy → Manage deployments →
Edit (pensel) → Version: New version → Deploy**
(Execute as: Me, Who has access: Anyone). Tiada deploy baru diperlukan untuk perubahan
`index.html` / `event.html`.

### Jana semula sitemap
```
python3 tools/build_sitemap.py
```
Masukkan `/`, semua event `Published`, musim `Active`, dan berita `Active` (lastmod dari `Updated`).

### Ujian
```
node tools/test_cache.js     # ujian unit cache + getBootstrap (stub CacheService)
cp apps-script/Code.gs /tmp/Code.js && node --check /tmp/Code.js   # semakan sintaks
python3 tools/build_event_pages.py && python3 tools/build_sitemap.py
```
