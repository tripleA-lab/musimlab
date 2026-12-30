/****************************************************
 * MUSIMLAB API
 * Code.gs v7.3 — Cache + getBootstrap + medan Harga/Masa/Tarikh tutup
 *
 * Apa yang berubah dari v7.2:
 * - Tiga medan baru untuk Events: kolum P "Harga", Q "Masa Mula",
 *   R "Tarikh Tutup Pendaftaran". getEvents memulangkan "Harga",
 *   "Masa Mula", "Tarikh Tutup" (kosong jika belum diisi).
 * - addEvent/updateEvent terima price, startTime (HH:MM), registrationDeadline
 *   (YYYY-MM-DD). Tajuk kolum ditambah automatik bila menulis.
 * - Fungsi setupEventColumns() boleh dijalankan sekali dari editor
 *   untuk tambah tajuk kolum P..R tanpa menunggu tulisan pertama.
 *
 * Apa yang berubah dari v7.1:
 * - Semua bacaan awam (GET) dicache 5 minit dalam CacheService
 *   (nilai besar dipecah kepada chunk 90KB). Kunci cache ikut
 *   "generation" — setiap tulisan admin/ejen menaikkan generation,
 *   jadi cache lama terus tak dipakai (tiada data basi selepas edit).
 * - Action baru: getBootstrap — pulangkan events, seasons, holidays,
 *   news, items, eventItems, seasonItems, newsItems dalam SATU
 *   permintaan. Laman index cukup 1 fetch (dulu 8 fetch berurutan).
 *   Setiap bahagian tetap diambil dari cache masing-masing.
 * - Borang/admin tidak berubah. POST (admin) tidak dicache.
 *
 * Apa yang berubah dari v6.0:
 * - API_TOKEN dibuang sepenuhnya. Token lama tak berguna lagi.
 * - BACA (GET) terbuka untuk laman awam, tapi hanya baca sahaja.
 *   Event "Draft" tidak lagi dihantar ke laman awam.
 * - TULIS (POST) wajib login Google:
 *     1. admin.html hantar Google ID token  -> action "login"
 *     2. Server sahkan token dengan Google (aud, iss, expiry,
 *        email_verified) + semak email admin DI SERVER
 *     3. Server beri sessionToken rawak (12 jam)
 *     4. Setiap POST mesti bawa sessionToken yang sah
 *   Session disimpan dalam Script Properties (hash SHA-256 sahaja).
 * - LockService untuk semua operasi tulis (elak data bertindih).
 * - Validasi input: had panjang, status/severity ikut senarai,
 *   tarikh YYYY-MM-DD, warna hex, URL berbahaya (javascript: dsb)
 *   ditolak, dan teks bermula = + - @ disimpan sebagai teks
 *   (elak formula injection dalam Google Sheet).
 * - Fix: padam Event kini padam juga mapping EventItems.
 * - Fix: padam Item kini padam juga mapping SeasonItems & NewsItems.
 * - Fix: edit Season tak lagi reset "Show on Home" jadi false.
 * - Simpan mapping item kini tulis sekaligus (lebih laju).
 *
 * DEPLOY: Deploy > Manage deployments > (pensel) Edit >
 *         Version: New version > Deploy.
 *         Execute as: Me | Who has access: Anyone
 *         (URL /exec kekal sama.)
 ****************************************************/

const SPREADSHEET_NAME = "MusimLab";
const SHEET_EVENTS = "EVENTS";
const SHEET_PREPARATION = "Preparation";
const SHEET_LINK = "Link";
const SHEET_SEASONS = "Seasons";
const SHEET_NEWS = "News";
const SHEET_HOLIDAYS = "Holidays";
const SHEET_ITEMS = "Items";
const SHEET_EVENT_ITEMS = "EventItems";
const SHEET_SEASON_ITEMS = "SeasonItems";
const SHEET_NEWS_ITEMS = "NewsItems";

const MAX_HOME_SEASONS = 4;

/****************************************************
 * AUTH CONFIG
 * (Bukan rahsia — Client ID & email memang nampak di laman.
 *  Keselamatan datang dari pengesahan token Google di server.)
 ****************************************************/
const GOOGLE_CLIENT_ID = "460361661839-oahpmu3dk1se3solsmbdj8dml5hgttvr.apps.googleusercontent.com";
const ADMIN_EMAILS = ["ammarhafiz2688@gmail.com"];
const SESSION_HOURS = 12;
const MAX_SESSIONS = 5;
const SESSION_PREFIX = "SESS_";
const AGENT_KEY_PROP = "AGENT_KEY_HASH"; // SHA-256 kunci ejen (disimpan dalam Script Properties)
const MAX_BODY_CHARS = 200000;

const LIMITS = {
  id: 100,
  name: 300,
  short: 1000,
  text: 20000,
  url: 2000,
  urls: 10000,
  small: 60,
  icon: 20,
  itemIds: 300
};

/****************************************************
 * ROUTING
 ****************************************************/
const READ_ACTIONS = [
  "getEvents", "getSeasons", "getPreparation", "getLinks", "getNews",
  "getHolidays", "getItems", "getEventItems", "getSeasonItems",
  "getNewsItems", "getAllEventItems", "getAllSeasonItems", "getAllNewsItems"
];

/****************************************************
 * CACHE BACA (v7.2)
 * - CacheService (script cache), TTL 5 minit.
 * - Nilai > 100KB dipecahkan kepada beberapa chunk (had CacheService).
 * - Kunci ikut generation: bumpCacheGen_() selepas setiap tulisan.
 ****************************************************/
const CACHE_TTL_SECONDS = 300;
const CACHE_CHUNK_CHARS = 90000;
const CACHE_MAX_CHUNKS = 6;
const CACHE_GEN_KEY = "ML_CACHE_GEN";

const BOOTSTRAP_PARTS = [
  ["events", "getEvents"],
  ["seasons", "getSeasons"],
  ["holidays", "getHolidays"],
  ["news", "getNews"],
  ["items", "getItems"],
  ["eventItems", "getAllEventItems"],
  ["seasonItems", "getAllSeasonItems"],
  ["newsItems", "getAllNewsItems"]
];

function getCacheGen_() {
  try {
    const cache = CacheService.getScriptCache();
    let gen = cache.get(CACHE_GEN_KEY);
    if (!gen) {
      gen = "1";
      cache.put(CACHE_GEN_KEY, gen, 21600);
    }
    return gen;
  } catch (err) {
    return "1";
  }
}

function bumpCacheGen_() {
  try {
    const cache = CacheService.getScriptCache();
    const gen = parseInt(cache.get(CACHE_GEN_KEY) || "1", 10) || 1;
    cache.put(CACHE_GEN_KEY, String(gen + 1), 21600);
  } catch (err) {
    console.warn("bumpCacheGen:", err);
  }
}

function cacheHash_(text) {
  if (!text) return "0";
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ((b & 0xff) + 0x100).toString(16).slice(1); }).join("");
}

function cacheKeyFor_(action, p) {
  const skip = { action: 1, t: 1 };
  const parts = [];
  Object.keys(p || {}).sort().forEach(function (k) {
    if (skip[k]) return;
    parts.push(k + "=" + String(p[k]));
  });
  return "ml|c" + getCacheGen_() + "|" + action + "|" + cacheHash_(parts.join("&"));
}

function cacheGetText_(key) {
  try {
    const cache = CacheService.getScriptCache();
    const n = parseInt(cache.get(key + "|n") || "0", 10);
    if (!n || n < 1) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(key + "|" + i);
    const found = cache.getAll(keys);
    let out = "";
    for (let i = 0; i < n; i++) {
      const part = found[key + "|" + i];
      if (part === undefined || part === null) return null;
      out += part;
    }
    return out;
  } catch (err) {
    return null;
  }
}

function cachePutText_(key, text) {
  try {
    if (!text || text.length > CACHE_CHUNK_CHARS * CACHE_MAX_CHUNKS) return false;
    const cache = CacheService.getScriptCache();
    const n = Math.max(1, Math.ceil(text.length / CACHE_CHUNK_CHARS));
    const obj = {};
    for (let i = 0; i < n; i++) {
      obj[key + "|" + i] = text.substring(i * CACHE_CHUNK_CHARS, (i + 1) * CACHE_CHUNK_CHARS);
    }
    cache.putAll(obj, CACHE_TTL_SECONDS);
    cache.put(key + "|n", String(n), CACHE_TTL_SECONDS);
    return true;
  } catch (err) {
    console.warn("cachePutText:", err);
    return false;
  }
}

// Baca action awam melalui cache. Pulangkan teks JSON (string).
function cachedReadText_(action, p) {
  const key = cacheKeyFor_(action, p);
  const hit = cacheGetText_(key);
  if (hit !== null) return hit;
  const text = runRead(action, p || {}, false).getContent();
  try {
    const parsed = JSON.parse(text);
    if (parsed && parsed.success) cachePutText_(key, text);
  } catch (err) { /* bukan JSON — jangan cache */ }
  return text;
}

// Satu permintaan untuk semua data awam yang diperlukan index.html.
function getBootstrap(p) {
  p = p || {};
  const data = {};
  BOOTSTRAP_PARTS.forEach(function (pair) {
    let arr = [];
    try {
      const parsed = JSON.parse(cachedReadText_(pair[1], p));
      if (parsed && parsed.success && Array.isArray(parsed.data)) arr = parsed.data;
    } catch (err) {
      console.warn("bootstrap " + pair[1] + ":", err);
    }
    data[pair[0]] = arr;
  });
  return successResponse("Bootstrap loaded.", data);
}

function runRead(action, p, isAdmin) {
  p = p || {};
  switch (action) {
    case "getEvents": return getEvents(isAdmin);
    case "getSeasons": return getSeasons();
    case "getPreparation": return getPreparation(clean(p.eventId));
    case "getLinks": return getLinks(clean(p.eventId));
    case "getNews": return getNews();
    case "getHolidays": return getHolidays();
    case "getItems": return getItems();
    case "getEventItems": return getEventItems(clean(p.eventId));
    case "getSeasonItems": return getSeasonItems(clean(p.seasonId));
    case "getNewsItems": return getNewsItems(clean(p.newsId));
    case "getAllEventItems": return getAllEventItems();
    case "getAllSeasonItems": return getAllSeasonItems();
    case "getAllNewsItems": return getAllNewsItems();
  }
  return errorResponse("Action tidak dikenali.");
}

function runWrite(action, data) {
  switch (action) {
    // Events
    case "addEvent": return addEvent(data);
    case "updateEvent": return updateEvent(data);
    case "deleteEvent": return deleteEvent(data);
    case "toggleSeasonStatus": return toggleSeasonStatus(data);
    // Seasons
    case "addSeason": return addSeason(data);
    case "updateSeason": return updateSeason(data);
    case "deleteSeason": return deleteSeason(data);
    case "toggleSeason": return toggleSeason(data);
    // Preparation
    case "addPreparation": return addPreparation(data);
    case "updatePreparation": return updatePreparation(data);
    case "deletePreparation": return deletePreparation(data);
    // Links
    case "addLink": return addLink(data);
    case "updateLink": return updateLink(data);
    case "deleteLink": return deleteLink(data);
    // News
    case "addNews": return addNews(data);
    case "updateNews": return updateNews(data);
    case "deleteNews": return deleteNews(data);
    case "toggleNewsStatus": return toggleNewsStatus(data);
    // Holidays
    case "addHoliday": return addHoliday(data);
    case "updateHoliday": return updateHoliday(data);
    case "deleteHoliday": return deleteHoliday(data);
    // Items
    case "addItem": return addItem(data);
    case "updateItem": return updateItem(data);
    case "deleteItem": return deleteItem(data);
    case "toggleItemStatus": return toggleItemStatus(data);
    case "saveEventItems": return saveEventItems(data);
    case "saveSeasonItems": return saveSeasonItems(data);
    case "saveNewsItems": return saveNewsItems(data);
  }
  return null;
}

/****************************************************
 * doGet — BACA SAHAJA (awam)
 ****************************************************/
function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const action = clean(p.action) || "getEvents";
    if (action === "getBootstrap") return getBootstrap(p);
    if (READ_ACTIONS.indexOf(action) === -1) {
      return errorResponse("Action tidak dikenali.");
    }
    return ContentService
      .createTextOutput(cachedReadText_(action, p))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    console.error("GET Error:", err);
    return errorResponse("Ralat server. Cuba lagi.");
  }
}

/****************************************************
 * doPost — LOGIN / LOGOUT / TULIS (admin sahaja)
 ****************************************************/
function doPost(e) {
  try {
    const raw = e && e.postData ? String(e.postData.contents || "") : "";
    if (!raw) return errorResponse("POST data tidak diterima.");
    if (raw.length > MAX_BODY_CHARS) return errorResponse("Data terlalu besar.");

    let body;
    try { body = JSON.parse(raw); } catch (_) { return errorResponse("JSON tidak sah."); }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return errorResponse("Format data tidak sah.");
    }

    const action = clean(body.action);
    const data = (body.data && typeof body.data === "object" && !Array.isArray(body.data)) ? body.data : {};
    if (!action) return errorResponse("Action tidak diberikan.");

    // ---- Tanpa session ----
    if (action === "login") return login(data);
    if (action === "logout") return logout(body.sessionToken);

    // ---- Wajib session sah ATAU kunci ejen (AGENT_KEY_HASH) ----
    const session = getValidSession(body.sessionToken);
    const isAgent = !session && verifyAgentKey(body.agentKey);
    if (!session && !isAgent) return authError("Sesi tamat atau tidak sah. Sila login semula.");
    if (isAgent) console.log("[AGENT] " + action + " @ " + nowISO());

    if (action === "checkSession") {
      if (isAgent) return successResponse("Kunci ejen sah.", { email: "agent", expiresAt: null });
      return successResponse("Sesi sah.", { email: session.email, expiresAt: session.exp });
    }

    // Admin boleh baca semua (termasuk Draft) melalui POST
    if (READ_ACTIONS.indexOf(action) !== -1) {
      return runRead(action, data, true);
    }

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) return errorResponse("Server sibuk. Cuba lagi sekejap.");
    try {
      const result = runWrite(action, data);
      if (result === null) return errorResponse("Action tidak dikenali: " + action);
      // Data berubah -> cache lama tak dipakai lagi
      try {
        const parsed = JSON.parse(result.getContent());
        if (parsed && parsed.success) bumpCacheGen_();
      } catch (err) { /* abaikan */ }
      return result;
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    if (err && err.isValidation) return errorResponse(err.message);
    console.error("POST Error:", err);
    return errorResponse("Ralat server: " + (err && err.message ? err.message : err));
  }
}

/****************************************************
 * AUTH — Google ID token + session
 ****************************************************/
function login(data) {
  const idToken = clean(data.idToken);
  if (!idToken || idToken.length > 5000) return authError("Token Google tidak diberikan.");

  const payload = verifyGoogleIdToken(idToken);
  if (!payload) return authError("Token Google tidak sah atau sudah tamat. Cuba login semula.");

  const email = String(payload.email || "").toLowerCase();
  if (!isAdminEmail(email)) {
    return authError("Akses ditolak. Email " + email + " tidak dibenarkan.");
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    cleanupSessions(MAX_SESSIONS - 1);
    const token = newSessionToken();
    const now = Date.now();
    const exp = now + SESSION_HOURS * 60 * 60 * 1000;
    PropertiesService.getScriptProperties().setProperty(
      SESSION_PREFIX + sha256Hex(token),
      JSON.stringify({ email: email, created: now, exp: exp })
    );
    return successResponse("Login berjaya.", {
      sessionToken: token,
      expiresAt: exp,
      email: email,
      name: String(payload.name || ""),
      picture: String(payload.picture || "")
    });
  } finally {
    lock.releaseLock();
  }
}

function logout(sessionToken) {
  const token = clean(sessionToken);
  if (/^[a-f0-9]{64}$/.test(token)) {
    PropertiesService.getScriptProperties().deleteProperty(SESSION_PREFIX + sha256Hex(token));
  }
  return successResponse("Logout berjaya.");
}

function verifyGoogleIdToken(idToken) {
  const res = UrlFetchApp.fetch(
    "https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );
  if (res.getResponseCode() !== 200) return null;

  let p;
  try { p = JSON.parse(res.getContentText()); } catch (_) { return null; }

  if (p.aud !== GOOGLE_CLIENT_ID) return null;
  if (p.iss !== "accounts.google.com" && p.iss !== "https://accounts.google.com") return null;
  if (String(p.email_verified) !== "true") return null;
  if (!p.exp || Number(p.exp) * 1000 < Date.now()) return null;
  return p;
}

function getValidSession(sessionToken) {
  const token = clean(sessionToken);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;

  const props = PropertiesService.getScriptProperties();
  const key = SESSION_PREFIX + sha256Hex(token);
  const raw = props.getProperty(key);
  if (!raw) return null;

  let s;
  try { s = JSON.parse(raw); } catch (_) { props.deleteProperty(key); return null; }

  if (!s || !s.exp || Date.now() > Number(s.exp) || !isAdminEmail(s.email)) {
    props.deleteProperty(key);
    return null;
  }
  return s;
}

/** Buang session tamat, dan simpan paling banyak `keep` session terbaru. */
function cleanupSessions(keep) {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  const now = Date.now();
  const alive = [];

  Object.keys(all).forEach(function (k) {
    if (k.indexOf(SESSION_PREFIX) !== 0) return;
    let s = null;
    try { s = JSON.parse(all[k]); } catch (_) {}
    if (!s || !s.exp || now > Number(s.exp)) props.deleteProperty(k);
    else alive.push({ key: k, created: Number(s.created) || 0 });
  });

  alive.sort(function (a, b) { return b.created - a.created; });
  alive.slice(Math.max(0, keep)).forEach(function (x) { props.deleteProperty(x.key); });
}

/**
 * Jalankan manual dari editor Apps Script (pilih fungsi > Run)
 * untuk log keluar SEMUA peranti dengan serta-merta.
 */
function logoutAllSessions() {
  cleanupSessions(0);
  console.log("Semua session admin telah dibatalkan.");
}

function isAdminEmail(email) {
  return ADMIN_EMAILS.map(function (x) { return x.toLowerCase(); })
    .indexOf(String(email || "").toLowerCase()) !== -1;
}

function newSessionToken() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "").toLowerCase();
}

function verifyAgentKey(key) {
  if (!key || typeof key !== "string" || key.length > 200) return false;
  const stored = PropertiesService.getScriptProperties().getProperty(AGENT_KEY_PROP);
  if (!stored) return false;
  const hash = sha256Hex(key);
  if (hash.length !== stored.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ stored.charCodeAt(i);
  return diff === 0;
}

function sha256Hex(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ((b & 0xff) + 0x100).toString(16).slice(1); }).join("");
}

/****************************************************
 * HELPERS
 ****************************************************/
function getSpreadsheet() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function getSheet(sheetName) {
  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error("Sheet tidak dijumpai: " + sheetName);
  return sheet;
}

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function successResponse(message, data) {
  return jsonResponse({ success: true, message: message || "Success", data: data || null });
}

function errorResponse(message) {
  return jsonResponse({ success: false, message: message || "Unknown error" });
}

function authError(message) {
  return jsonResponse({ success: false, code: "AUTH_REQUIRED", message: message || "Sila login." });
}

function clean(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function isTrue(value) {
  if (value === true) return true;
  const v = String(value).trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes" || v === "y" || v === "on";
}

function nowISO() {
  return new Date().toISOString();
}

function generateId(prefix) {
  const ts = new Date().getTime();
  const rand = Math.floor(Math.random() * 1000000).toString().padStart(6, "0");
  return prefix + "-" + ts + "-" + rand;
}

/****************************************************
 * VALIDATION
 ****************************************************/
function badInput(message) {
  const e = new Error(message);
  e.isValidation = true;
  return e;
}

/** Teks biasa dengan had panjang. */
function txt(value, max, label) {
  const s = clean(value);
  if (s.length > max) throw badInput(label + " terlalu panjang (maks " + max + " aksara).");
  return s;
}

/** Teks wajib. */
function req(value, max, label) {
  const s = txt(value, max, label);
  if (!s) throw badInput(label + " diperlukan.");
  return s;
}

/** Pilih dari senarai (tak sensitif huruf besar/kecil). */
function oneOf(value, allowed, fallback, label) {
  const s = clean(value);
  if (!s) return fallback;
  for (let i = 0; i < allowed.length; i++) {
    if (allowed[i].toLowerCase() === s.toLowerCase()) return allowed[i];
  }
  throw badInput(label + " tidak sah: " + s.slice(0, 40));
}

/** Tarikh YYYY-MM-DD (boleh ada masa selepasnya). */
function dateStr(value, label, required) {
  const s = txt(value, 40, label);
  if (!s) {
    if (required) throw badInput(label + " diperlukan.");
    return "";
  }
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) throw badInput(label + " mesti format YYYY-MM-DD.");
  return s;
}

function colorStr(value, fallback) {
  const s = clean(value);
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : fallback;
}

function checkUrl(u, label) {
  const n = String(u).replace(/[\s\u0000-\u001f]/g, "").toLowerCase();
  if (/^(javascript|vbscript|file):/.test(n)) {
    throw badInput(label + " mengandungi URL yang tidak dibenarkan.");
  }
  if (/^data:/.test(n) && !/^data:image\/(png|jpe?g|gif|webp);/.test(n)) {
    throw badInput(label + " mengandungi URL yang tidak dibenarkan.");
  }
}

/** Satu URL. */
function urlStr(value, label, required) {
  const s = required ? req(value, LIMITS.url, label) : txt(value, LIMITS.url, label);
  if (s) checkUrl(s, label);
  return s;
}

/** Beberapa URL dipisah | atau baris baru (gambar). */
function urlList(value, label) {
  const s = txt(value, LIMITS.urls, label);
  s.split(/[\n|]/).forEach(function (u) { if (u.trim()) checkUrl(u.trim(), label); });
  return s;
}

/** Senarai Item ID. */
function idList(value) {
  if (!Array.isArray(value)) return [];
  if (value.length > LIMITS.itemIds) throw badInput("Terlalu banyak item (maks " + LIMITS.itemIds + ").");
  const seen = {};
  const out = [];
  value.forEach(function (v) {
    const id = txt(v, LIMITS.id, "Item ID");
    if (id && !seen[id]) { seen[id] = true; out.push(id); }
  });
  return out;
}

/** Elak formula injection: teks bermula = + - @ disimpan sebagai teks. */
function safeCell(v) {
  if (typeof v === "string" && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

function safeRow(row) {
  return row.map(safeCell);
}

function appendSafe(sheet, row) {
  sheet.appendRow(safeRow(row));
}

function setRowSafe(sheet, rowNumber, col, values) {
  sheet.getRange(rowNumber, col, 1, values.length).setValues([safeRow(values)]);
}

function setCellSafe(sheet, rowNumber, col, value) {
  sheet.getRange(rowNumber, col).setValue(safeCell(value));
}

/** Cari nombor baris (1-based) berdasarkan ID dalam kolum A. */
function findRowById(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2 || !id) return -1;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (clean(ids[i][0]) === id) return i + 2;
  }
  return -1;
}

/** Padam semua baris di mana kolum `colIndex` (0-based) == value. */
function deleteRowsWhere(sheetName, colIndex, value) {
  const sheet = getSheet(sheetName);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2 || !value) return 0;
  const values = sheet.getRange(2, 1, lastRow - 1, colIndex + 1).getValues();
  let n = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    if (clean(values[i][colIndex]) === clean(value)) {
      sheet.deleteRow(i + 2);
      n++;
    }
  }
  return n;
}

/** Ganti mapping (ownerId -> itemIds) dalam sheet mapping. */
function replaceMappings(sheetName, ownerId, itemIds) {
  deleteRowsWhere(sheetName, 0, ownerId);
  if (!itemIds.length) return;
  const sheet = getSheet(sheetName);
  const ts = nowISO();
  const rows = itemIds.map(function (id) { return safeRow([ownerId, id, ts]); });
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 3).setValues(rows);
}

/****************************************************
 * EVENTS
 ****************************************************/
const EVENT_STATUS = ["Published", "Draft"];
// Kolum 16..18 (P, Q, R) — tajuk ditambah automatik bila menulis.
const EVENT_EXTRA_HEADERS = ["Harga", "Masa Mula", "Tarikh Tutup Pendaftaran"];
const EVENT_BASE_COLS = 15;

/** Pastikan kolum P..R ada tajuk. Panggil sebelum menulis event. */
function ensureEventHeaders_(sheet) {
  try {
    const lastCol = sheet.getMaxColumns();
    if (lastCol < EVENT_BASE_COLS + EVENT_EXTRA_HEADERS.length) {
      sheet.insertColumnsAfter(lastCol, EVENT_BASE_COLS + EVENT_EXTRA_HEADERS.length - lastCol);
    }
    const range = sheet.getRange(1, EVENT_BASE_COLS + 1, 1, EVENT_EXTRA_HEADERS.length);
    const current = range.getValues()[0].map(function (v) { return clean(v); });
    const want = EVENT_EXTRA_HEADERS;
    let dirty = false;
    for (let i = 0; i < want.length; i++) {
      if (!current[i]) { current[i] = want[i]; dirty = true; }
    }
    if (dirty) range.setValues([current]);
  } catch (err) {
    console.warn("ensureEventHeaders:", err);
  }
}

/** Boleh dijalankan sekali dari editor Apps Script. */
function setupEventColumns() {
  ensureEventHeaders_(getSheet(SHEET_EVENTS));
  return "Kolum Harga / Masa Mula / Tarikh Tutup Pendaftaran siap.";
}

function getEvents(isAdmin) {
  const sheet = getSheet(SHEET_EVENTS);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return successResponse("Events loaded.", []);

  const cols = Math.max(EVENT_BASE_COLS, Math.min(sheet.getLastColumn(), EVENT_BASE_COLS + EVENT_EXTRA_HEADERS.length));
  const values = sheet.getRange(2, 1, lastRow - 1, cols).getValues();

  const events = values
    .filter(row => clean(row[0]) !== "" || clean(row[1]) !== "")
    .filter(row => isAdmin || clean(row[11]).toLowerCase() !== "draft")
    .map(row => ({
      "Event ID": row[0],
      "Event Name": row[1],
      "Start Date": row[2],
      "End Date": row[3],
      "Category": row[4],
      "Location": row[5],
      "Short Description": row[6],
      "Description": row[7],
      "Season ID": row[8],
      "Image URL": row[9],
      "Official Link": row[10],
      "Status": row[11],
      "Created": row[12],
      "Updated": row[13],
      "Negeri": row[14],
      "Harga": row[15] === undefined ? "" : row[15],
      "Masa Mula": row[16] === undefined ? "" : row[16],
      "Tarikh Tutup": row[17] === undefined ? "" : row[17]
    }));

  return successResponse("Events loaded.", events);
}

/** Masa mula: terima 5.30, 5:30, 05:30 → "05:30". Kosong dibenarkan. */
function timeStr(value, label) {
  const s = txt(value, 20, label);
  if (!s) return "";
  const m = s.replace("pagi", "").replace("petang", "").replace("malam", "").trim().match(/^(\d{1,2})[.:](\d{2})$/);
  if (!m) throw badInput(label + " mesti format HH:MM (contoh 05:30).");
  const h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
  if (h > 23 || mi > 59) throw badInput(label + " tidak sah.");
  return (h < 10 ? "0" : "") + h + ":" + (mi < 10 ? "0" : "") + mi;
}

function eventFields(data) {
  return [
    req(data.eventName, LIMITS.name, "Event Name"),
    dateStr(data.startDate, "Start Date", false),
    dateStr(data.endDate, "End Date", false),
    txt(data.category, LIMITS.small, "Category"),
    txt(data.location, LIMITS.name, "Location"),
    txt(data.shortDescription, LIMITS.short, "Short Description"),
    txt(data.description, LIMITS.text, "Description"),
    txt(data.seasonId, LIMITS.id, "Season ID"),
    urlList(data.imageUrl, "Image URL"),
    urlStr(data.officialLink, "Official Link", false),
    oneOf(data.status, EVENT_STATUS, "Draft", "Status")
  ];
}

/** Kolum P..R: Harga, Masa Mula, Tarikh Tutup Pendaftaran. */
function eventExtraFields(data) {
  return [
    txt(data.price, LIMITS.small, "Harga"),
    timeStr(data.startTime, "Masa Mula"),
    dateStr(data.registrationDeadline, "Tarikh Tutup Pendaftaran", false)
  ];
}

function addEvent(data) {
  const sheet = getSheet(SHEET_EVENTS);
  ensureEventHeaders_(sheet);
  const f = eventFields(data);
  const extra = eventExtraFields(data);
  const negeri = txt(data.negeri, LIMITS.small, "Negeri");
  const eventId = generateId("EVT");
  const created = nowISO();

  appendSafe(sheet, [eventId].concat(f, [created, created, negeri], extra));
  return successResponse("Event berjaya ditambah.", { eventId: eventId });
}

function updateEvent(data) {
  const sheet = getSheet(SHEET_EVENTS);
  ensureEventHeaders_(sheet);
  const eventId = req(data.eventId, LIMITS.id, "Event ID");
  const rowNumber = findRowById(sheet, eventId);
  if (rowNumber === -1) return errorResponse("Event tidak dijumpai.");

  const f = eventFields(data);
  const extra = eventExtraFields(data);
  const negeri = txt(data.negeri, LIMITS.small, "Negeri");

  setRowSafe(sheet, rowNumber, 2, f);              // B..L
  setCellSafe(sheet, rowNumber, 14, nowISO());     // N Updated
  setCellSafe(sheet, rowNumber, 15, negeri);       // O Negeri
  setRowSafe(sheet, rowNumber, EVENT_BASE_COLS + 1, extra); // P..R

  return successResponse("Event berjaya dikemaskini.");
}

function deleteEvent(data) {
  const sheet = getSheet(SHEET_EVENTS);
  const eventId = req(data.eventId, LIMITS.id, "Event ID");
  const rowNumber = findRowById(sheet, eventId);
  if (rowNumber === -1) return errorResponse("Event tidak dijumpai.");

  deleteRowsWhere(SHEET_PREPARATION, 1, eventId);
  deleteRowsWhere(SHEET_LINK, 1, eventId);
  deleteRowsWhere(SHEET_EVENT_ITEMS, 0, eventId);
  sheet.deleteRow(rowNumber);

  return successResponse("Event dan data berkaitan berjaya dipadam.");
}

/****************************************************
 * SEASONS
 ****************************************************/
const ACTIVE_STATUS = ["Active", "Inactive"];

function getSeasons() {
  const sheet = getSheet(SHEET_SEASONS);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return successResponse("Seasons loaded.", []);

  const values = sheet.getRange(2, 1, lastRow - 1, 9).getValues();
  const seasons = [];

  values.forEach(function (row) {
    if (!clean(row[0]) && !clean(row[1])) return;
    seasons.push({
      "Season ID": row[0],
      "Season Name": row[1],
      "Description": row[2],
      "Status": row[3],
      "Created": row[4],
      "Updated": row[5],
      "Show on Home": isTrue(row[6]),
      "Icon": row[7],
      "Color": row[8]
    });
  });

  return successResponse("Seasons loaded.", seasons);
}

function addSeason(data) {
  const sheet = getSheet(SHEET_SEASONS);
  const seasonName = req(data.seasonName, LIMITS.name, "Season Name");

  const existing = getSeasonRows();
  for (let i = 0; i < existing.length; i++) {
    if (clean(existing[i].values[1]).toLowerCase() === seasonName.toLowerCase()) {
      return errorResponse("Season dengan nama tersebut sudah wujud.");
    }
  }

  const showOnHome = isTrue(data.showOnHome);
  if (showOnHome && countHomeSeasons() >= MAX_HOME_SEASONS) {
    return errorResponse("Maksimum " + MAX_HOME_SEASONS + " season sahaja boleh dipaparkan di Home.");
  }

  const seasonId = generateId("SEASON");
  const timestamp = nowISO();

  appendSafe(sheet, [
    seasonId,
    seasonName,
    txt(data.description, LIMITS.text, "Description"),
    oneOf(data.status, ACTIVE_STATUS, "Active", "Status"),
    timestamp,
    timestamp,
    showOnHome,
    txt(data.icon, LIMITS.icon, "Icon") || "🌧️",
    colorStr(data.color, "#6366f1")
  ]);

  return successResponse("Season berjaya ditambah.", { seasonId: seasonId });
}

function updateSeason(data) {
  const sheet = getSheet(SHEET_SEASONS);
  const seasonId = req(data.seasonId, LIMITS.id, "Season ID");
  const rowInfo = findSeasonRow(seasonId);
  if (rowInfo === null) return errorResponse("Season tidak dijumpai.");

  const seasonName = req(data.seasonName, LIMITS.name, "Season Name");

  const existing = getSeasonRows();
  for (let i = 0; i < existing.length; i++) {
    const otherId = clean(existing[i].values[0]);
    const otherName = clean(existing[i].values[1]);
    if (otherId !== seasonId && otherName.toLowerCase() === seasonName.toLowerCase()) {
      return errorResponse("Season dengan nama tersebut sudah wujud.");
    }
  }

  // Kalau admin tak hantar showOnHome, kekalkan nilai sedia ada
  const currentHome = isTrue(rowInfo.values[6]);
  const showOnHome = (data.showOnHome === undefined || data.showOnHome === null)
    ? currentHome
    : isTrue(data.showOnHome);
  if (showOnHome && !currentHome && countHomeSeasons() >= MAX_HOME_SEASONS) {
    return errorResponse("Maksimum " + MAX_HOME_SEASONS + " season sahaja boleh dipaparkan di Home.");
  }

  const created = rowInfo.values[4] || nowISO();

  sheet.getRange(rowInfo.rowNumber, 1, 1, 9).setValues([safeRow([
    seasonId,
    seasonName,
    txt(data.description, LIMITS.text, "Description"),
    oneOf(data.status, ACTIVE_STATUS, "Active", "Status"),
    created,
    nowISO(),
    showOnHome,
    txt(data.icon, LIMITS.icon, "Icon") || "🌧️",
    colorStr(data.color, "#6366f1")
  ])]);
  return successResponse("Season berjaya dikemaskini.");
}

function toggleSeason(data) {
  const seasonId = req(data.seasonId, LIMITS.id, "Season ID");
  const rowInfo = findSeasonRow(seasonId);
  if (rowInfo === null) return errorResponse("Season tidak dijumpai.");

  const newValue = !isTrue(rowInfo.values[6]);
  if (newValue && countHomeSeasons() >= MAX_HOME_SEASONS) {
    return errorResponse("Maksimum " + MAX_HOME_SEASONS + " season sahaja boleh dipaparkan di Home.");
  }

  const sheet = getSheet(SHEET_SEASONS);
  sheet.getRange(rowInfo.rowNumber, 7).setValue(newValue);
  sheet.getRange(rowInfo.rowNumber, 6).setValue(nowISO());

  return successResponse(
    newValue ? "Season dipaparkan di Home." : "Season disembunyikan dari Home.",
    { showOnHome: newValue }
  );
}

function toggleSeasonStatus(data) {
  const seasonId = req(data.seasonId, LIMITS.id, "Season ID");
  const rowInfo = findSeasonRow(seasonId);
  if (rowInfo === null) return errorResponse("Season tidak dijumpai.");

  const sheet = getSheet(SHEET_SEASONS);
  const newStatus = clean(rowInfo.values[3]).toLowerCase() === "active" ? "Inactive" : "Active";

  sheet.getRange(rowInfo.rowNumber, 4).setValue(newStatus);
  sheet.getRange(rowInfo.rowNumber, 6).setValue(nowISO());

  return successResponse(
    newStatus === "Active" ? "Season diaktifkan." : "Season dinyahaktifkan.",
    { status: newStatus }
  );
}

function deleteSeason(data) {
  const seasonId = req(data.seasonId, LIMITS.id, "Season ID");
  const rowInfo = findSeasonRow(seasonId);
  if (rowInfo === null) return errorResponse("Season tidak dijumpai.");

  const linkedEvents = getEventsUsingSeason(seasonId);
  if (linkedEvents.length > 0) {
    return errorResponse("Season tidak boleh dipadam kerana " + linkedEvents.length + " event masih menggunakan season ini.");
  }

  deleteRowsWhere(SHEET_SEASON_ITEMS, 0, seasonId);
  getSheet(SHEET_SEASONS).deleteRow(rowInfo.rowNumber);
  return successResponse("Season berjaya dipadam.");
}

function getSeasonRows() {
  const sheet = getSheet(SHEET_SEASONS);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, 9).getValues();
  const rows = [];
  values.forEach(function (row, index) {
    if (!clean(row[0]) && !clean(row[1])) return;
    rows.push({ rowNumber: index + 2, values: row });
  });
  return rows;
}

function findSeasonRow(seasonId) {
  const rows = getSeasonRows();
  for (let i = 0; i < rows.length; i++) {
    if (clean(rows[i].values[0]) === seasonId) return rows[i];
  }
  return null;
}

function countHomeSeasons() {
  let count = 0;
  getSeasonRows().forEach(function (item) { if (isTrue(item.values[6])) count++; });
  return count;
}

function getEventsUsingSeason(seasonId) {
  const sheet = getSheet(SHEET_EVENTS);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, 14).getValues();
  const events = [];
  values.forEach(function (row) {
    const eventId = clean(row[0]);
    if (eventId && clean(row[8]) === seasonId) {
      events.push({ eventId: eventId, eventName: clean(row[1]) });
    }
  });
  return events;
}

/****************************************************
 * PREPARATION
 ****************************************************/
function getPreparation(eventId) {
  const sheet = getSheet(SHEET_PREPARATION);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return successResponse("Preparation loaded.", []);

  const values = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
  const preparation = values
    .filter(row => clean(row[1]) === clean(eventId))
    .map(row => ({
      "Preparation ID": row[0],
      "Event ID": row[1],
      "Item": row[2],
      "Reason": row[3]
    }));

  return successResponse("Preparation loaded.", preparation);
}

function addPreparation(data) {
  const sheet = getSheet(SHEET_PREPARATION);
  const eventId = req(data.eventId, LIMITS.id, "Event ID");
  const item = req(data.item, LIMITS.name, "Preparation Item");
  const reason = txt(data.reason, LIMITS.short, "Reason");

  const preparationId = generateId("PREP");
  appendSafe(sheet, [preparationId, eventId, item, reason]);
  return successResponse("Preparation berjaya ditambah.", { preparationId: preparationId });
}

function updatePreparation(data) {
  const sheet = getSheet(SHEET_PREPARATION);
  const preparationId = req(data.preparationId, LIMITS.id, "Preparation ID");
  const rowNumber = findRowById(sheet, preparationId);
  if (rowNumber === -1) return errorResponse("Preparation tidak dijumpai.");

  setRowSafe(sheet, rowNumber, 2, [
    req(data.eventId, LIMITS.id, "Event ID"),
    req(data.item, LIMITS.name, "Preparation Item"),
    txt(data.reason, LIMITS.short, "Reason")
  ]);
  return successResponse("Preparation berjaya dikemaskini.");
}

function deletePreparation(data) {
  const sheet = getSheet(SHEET_PREPARATION);
  const preparationId = req(data.preparationId, LIMITS.id, "Preparation ID");
  const rowNumber = findRowById(sheet, preparationId);
  if (rowNumber === -1) return errorResponse("Preparation tidak dijumpai.");

  sheet.deleteRow(rowNumber);
  return successResponse("Preparation berjaya dipadam.");
}

/****************************************************
 * LINKS
 ****************************************************/
function getLinks(eventId) {
  const sheet = getSheet(SHEET_LINK);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return successResponse("Links loaded.", []);

  const values = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
  const links = values
    .filter(row => clean(row[1]) === clean(eventId))
    .map(row => ({
      "Link ID": row[0],
      "Event ID": row[1],
      "Link Type": row[2],
      "Title": row[3],
      "URL": row[4]
    }));

  return successResponse("Links loaded.", links);
}

function addLink(data) {
  const sheet = getSheet(SHEET_LINK);
  const eventId = req(data.eventId, LIMITS.id, "Event ID");
  const title = req(data.title, LIMITS.name, "Link Title");
  const url = urlStr(data.url, "URL", true);
  const linkType = txt(data.linkType, LIMITS.small, "Link Type") || "Affiliate";

  const linkId = generateId("LINK");
  appendSafe(sheet, [linkId, eventId, linkType, title, url]);
  return successResponse("Link berjaya ditambah.", { linkId: linkId });
}

function updateLink(data) {
  const sheet = getSheet(SHEET_LINK);
  const linkId = req(data.linkId, LIMITS.id, "Link ID");
  const rowNumber = findRowById(sheet, linkId);
  if (rowNumber === -1) return errorResponse("Link tidak dijumpai.");

  setRowSafe(sheet, rowNumber, 2, [
    req(data.eventId, LIMITS.id, "Event ID"),
    txt(data.linkType, LIMITS.small, "Link Type") || "Affiliate",
    req(data.title, LIMITS.name, "Link Title"),
    urlStr(data.url, "URL", true)
  ]);
  return successResponse("Link berjaya dikemaskini.");
}

function deleteLink(data) {
  const sheet = getSheet(SHEET_LINK);
  const linkId = req(data.linkId, LIMITS.id, "Link ID");
  const rowNumber = findRowById(sheet, linkId);
  if (rowNumber === -1) return errorResponse("Link tidak dijumpai.");

  sheet.deleteRow(rowNumber);
  return successResponse("Link berjaya dipadam.");
}

/****************************************************
 * NEWS
 ****************************************************/
const NEWS_SEVERITY = ["Info", "Warning", "Danger"];

function getNews() {
  const sheet = getSheet(SHEET_NEWS);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return successResponse("News loaded.", []);

  const values = sheet.getRange(2, 1, lastRow - 1, 10).getValues();
  const news = values
    .filter(row => clean(row[0]) !== "" || clean(row[1]) !== "")
    .map(row => ({
      "News ID": row[0],
      "Title": row[1],
      "Body": row[2],
      "Image URL": row[3],
      "Link": row[4],
      "Credit": row[5],
      "Severity": row[6],
      "Status": row[7],
      "Created": row[8],
      "Updated": row[9]
    }));

  return successResponse("News loaded.", news);
}

function newsFields(data) {
  return [
    req(data.title, LIMITS.name, "Title"),
    txt(data.body, LIMITS.text, "Body"),
    urlList(data.imageUrl, "Image URL"),
    urlStr(data.link, "Link", false),
    txt(data.credit, LIMITS.name, "Credit"),
    oneOf(data.severity, NEWS_SEVERITY, "Info", "Severity"),
    oneOf(data.status, ACTIVE_STATUS, "Active", "Status")
  ];
}

function addNews(data) {
  const sheet = getSheet(SHEET_NEWS);
  const f = newsFields(data);
  const newsId = generateId("NEWS");
  const timestamp = nowISO();

  appendSafe(sheet, [newsId].concat(f, [timestamp, timestamp]));
  return successResponse("News berjaya ditambah.", { newsId: newsId });
}

function updateNews(data) {
  const sheet = getSheet(SHEET_NEWS);
  const newsId = req(data.newsId, LIMITS.id, "News ID");
  const rowNumber = findRowById(sheet, newsId);
  if (rowNumber === -1) return errorResponse("News tidak dijumpai.");

  setRowSafe(sheet, rowNumber, 2, newsFields(data));   // B..H
  setCellSafe(sheet, rowNumber, 10, nowISO());         // J Updated
  return successResponse("News berjaya dikemaskini.");
}

function deleteNews(data) {
  const sheet = getSheet(SHEET_NEWS);
  const newsId = req(data.newsId, LIMITS.id, "News ID");
  const rowNumber = findRowById(sheet, newsId);
  if (rowNumber === -1) return errorResponse("News tidak dijumpai.");

  deleteRowsWhere(SHEET_LINK, 1, newsId);
  deleteRowsWhere(SHEET_NEWS_ITEMS, 0, newsId);
  sheet.deleteRow(rowNumber);
  return successResponse("News berjaya dipadam.");
}

function toggleNewsStatus(data) {
  const sheet = getSheet(SHEET_NEWS);
  const newsId = req(data.newsId, LIMITS.id, "News ID");
  const rowNumber = findRowById(sheet, newsId);
  if (rowNumber === -1) return errorResponse("News tidak dijumpai.");

  const currentStatus = clean(sheet.getRange(rowNumber, 8).getValue());
  const newStatus = currentStatus.toLowerCase() === "active" ? "Inactive" : "Active";
  sheet.getRange(rowNumber, 8).setValue(newStatus);
  sheet.getRange(rowNumber, 10).setValue(nowISO());

  return successResponse(
    newStatus === "Active" ? "News diaktifkan." : "News dinyahaktifkan.",
    { status: newStatus }
  );
}

/****************************************************
 * HOLIDAYS
 ****************************************************/
function getHolidays() {
  const sheet = getSheet(SHEET_HOLIDAYS);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return successResponse("Holidays loaded.", []);

  const values = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
  const holidays = values
    .filter(row => clean(row[0]) !== "" || clean(row[1]) !== "")
    .map(row => ({
      "Holiday ID": row[0],
      "Name": row[1],
      "Start Date": row[2],
      "End Date": row[3],
      "Created": row[4]
    }));

  return successResponse("Holidays loaded.", holidays);
}

function holidayFields(data) {
  const name = req(data.name, LIMITS.name, "Nama cuti");
  const startDate = dateStr(data.startDate, "Tarikh mula", true);
  const endDate = dateStr(data.endDate, "Tarikh tamat", false) || startDate;
  return [name, startDate, endDate];
}

function addHoliday(data) {
  const sheet = getSheet(SHEET_HOLIDAYS);
  const f = holidayFields(data);
  const holidayId = generateId("HOL");

  appendSafe(sheet, [holidayId].concat(f, [nowISO()]));
  return successResponse("Cuti berjaya ditambah.", { holidayId: holidayId });
}

function updateHoliday(data) {
  const sheet = getSheet(SHEET_HOLIDAYS);
  const holidayId = req(data.holidayId, LIMITS.id, "Holiday ID");
  const rowNumber = findRowById(sheet, holidayId);
  if (rowNumber === -1) return errorResponse("Cuti tidak dijumpai.");

  setRowSafe(sheet, rowNumber, 2, holidayFields(data));
  return successResponse("Cuti berjaya dikemaskini.");
}

function deleteHoliday(data) {
  const sheet = getSheet(SHEET_HOLIDAYS);
  const holidayId = req(data.holidayId, LIMITS.id, "Holiday ID");
  const rowNumber = findRowById(sheet, holidayId);
  if (rowNumber === -1) return errorResponse("Cuti tidak dijumpai.");

  sheet.deleteRow(rowNumber);
  return successResponse("Cuti berjaya dipadam.");
}

/****************************************************
 * ITEMS MASTER
 ****************************************************/
function getItems() {
  const sheet = getSheet(SHEET_ITEMS);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return successResponse("Items loaded.", []);

  const values = sheet.getRange(2, 1, lastRow - 1, 9).getValues();
  const items = values
    .filter(row => clean(row[0]) !== "" || clean(row[1]) !== "")
    .map(row => ({
      "Item ID": row[0],
      "Name": row[1],
      "Icon": row[2],
      "Description": row[3],
      "URL": row[4],
      "Status": row[5],
      "Created": row[6],
      "Image URL": row[7],
      "Price": row[8]
    }));

  return successResponse("Items loaded.", items);
}

function itemFields(data) {
  return {
    name: req(data.name, LIMITS.name, "Nama item"),
    icon: txt(data.icon, LIMITS.icon, "Icon") || "🛍️",
    description: txt(data.description, LIMITS.text, "Description"),
    url: urlStr(data.url, "URL", true),
    status: oneOf(data.status, ACTIVE_STATUS, "Active", "Status"),
    imageUrl: urlList(data.imageUrl, "Image URL"),
    price: txt(data.price, LIMITS.small, "Price")
  };
}

function addItem(data) {
  const sheet = getSheet(SHEET_ITEMS);
  const f = itemFields(data);
  const itemId = generateId("ITEM");

  appendSafe(sheet, [itemId, f.name, f.icon, f.description, f.url, f.status, nowISO(), f.imageUrl, f.price]);
  return successResponse("Item berjaya ditambah.", { itemId: itemId });
}

function updateItem(data) {
  const sheet = getSheet(SHEET_ITEMS);
  const itemId = req(data.itemId, LIMITS.id, "Item ID");
  const rowNumber = findRowById(sheet, itemId);
  if (rowNumber === -1) return errorResponse("Item tidak dijumpai.");

  const f = itemFields(data);
  setRowSafe(sheet, rowNumber, 2, [f.name, f.icon, f.description, f.url, f.status]); // B..F
  setRowSafe(sheet, rowNumber, 8, [f.imageUrl, f.price]);                            // H..I
  return successResponse("Item berjaya dikemaskini.");
}

function deleteItem(data) {
  const sheet = getSheet(SHEET_ITEMS);
  const itemId = req(data.itemId, LIMITS.id, "Item ID");
  const rowNumber = findRowById(sheet, itemId);
  if (rowNumber === -1) return errorResponse("Item tidak dijumpai.");

  // Padam item dari SEMUA mapping
  deleteRowsWhere(SHEET_EVENT_ITEMS, 1, itemId);
  deleteRowsWhere(SHEET_SEASON_ITEMS, 1, itemId);
  deleteRowsWhere(SHEET_NEWS_ITEMS, 1, itemId);

  sheet.deleteRow(rowNumber);
  return successResponse("Item berjaya dipadam.");
}

function toggleItemStatus(data) {
  const sheet = getSheet(SHEET_ITEMS);
  const itemId = req(data.itemId, LIMITS.id, "Item ID");
  const rowNumber = findRowById(sheet, itemId);
  if (rowNumber === -1) return errorResponse("Item tidak dijumpai.");

  const currentStatus = clean(sheet.getRange(rowNumber, 6).getValue());
  const newStatus = currentStatus.toLowerCase() === "active" ? "Inactive" : "Active";
  sheet.getRange(rowNumber, 6).setValue(newStatus);

  return successResponse(
    newStatus === "Active" ? "Item diaktifkan." : "Item dinyahaktifkan.",
    { status: newStatus }
  );
}

/****************************************************
 * MAPPINGS (Event / Season / News -> Items)
 ****************************************************/
function readMapping(sheetName, ownerKey, ownerId) {
  const sheet = getSheet(sheetName);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  return values
    .filter(row => ownerId === null
      ? (clean(row[0]) !== "" && clean(row[1]) !== "")
      : clean(row[0]) === clean(ownerId))
    .map(row => {
      const o = {};
      o[ownerKey] = ownerId === null ? clean(row[0]) : row[0];
      o["Item ID"] = ownerId === null ? clean(row[1]) : row[1];
      return o;
    });
}

function getEventItems(eventId) {
  return successResponse("Event items loaded.", readMapping(SHEET_EVENT_ITEMS, "Event ID", eventId));
}
function getSeasonItems(seasonId) {
  return successResponse("Season items loaded.", readMapping(SHEET_SEASON_ITEMS, "Season ID", seasonId));
}
function getNewsItems(newsId) {
  return successResponse("News items loaded.", readMapping(SHEET_NEWS_ITEMS, "News ID", newsId));
}
function getAllEventItems() {
  return successResponse("All event items loaded.", readMapping(SHEET_EVENT_ITEMS, "Event ID", null));
}
function getAllSeasonItems() {
  return successResponse("All season items loaded.", readMapping(SHEET_SEASON_ITEMS, "Season ID", null));
}
function getAllNewsItems() {
  return successResponse("All news items loaded.", readMapping(SHEET_NEWS_ITEMS, "News ID", null));
}

function saveEventItems(data) {
  const eventId = req(data.eventId, LIMITS.id, "Event ID");
  const itemIds = idList(data.itemIds);
  replaceMappings(SHEET_EVENT_ITEMS, eventId, itemIds);
  return successResponse("Event items disimpan.", { count: itemIds.length });
}

function saveSeasonItems(data) {
  const seasonId = req(data.seasonId, LIMITS.id, "Season ID");
  const itemIds = idList(data.itemIds);
  replaceMappings(SHEET_SEASON_ITEMS, seasonId, itemIds);
  return successResponse("Season items disimpan.", { count: itemIds.length });
}

function saveNewsItems(data) {
  const newsId = req(data.newsId, LIMITS.id, "News ID");
  const itemIds = idList(data.itemIds);
  replaceMappings(SHEET_NEWS_ITEMS, newsId, itemIds);
  return successResponse("News items disimpan.", { count: itemIds.length });
}
