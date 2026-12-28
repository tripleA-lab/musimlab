# musimlab
Malaysia Event Calendar, Seasonal alert and Preparation Guides

Laman: https://triplea-lab.github.io/musimlab/

## Struktur
- `index.html` — laman utama (kalendar, event akan datang, musim, berita)
- `event.html` — halaman butiran (`?id=EVT-...`, `?season=SEASON-...`, `?news=NEWS-...`)
- `apps-script/Code.gs` — backend Google Apps Script (API + admin + audit log)
- `sitemap.xml`, `robots.txt` — SEO
- `tools/build_sitemap.py` — jana semula `sitemap.xml` dari API
- `tools/test_cache.js` — ujian unit lapisan cache (stub, tiada panggilan Google)
- `mall-musimlab-26/` — panel admin

## API (Code.gs v7.2)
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
```
