// Ujian unit ringkas untuk lapisan cache Code.gs (jalan dengan: node tools/test_cache.js)
// Tidak memanggil Google — semua servis Google digantikan stub dalam memori.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const src = fs.readFileSync(path.join(__dirname, "..", "apps-script", "Code.gs"), "utf8");

const store = new Map();
const cacheService = {
  get: (k) => (store.has(k) ? store.get(k) : null),
  put: (k, v, ttl) => { store.set(k, String(v)); },
  getAll: (keys) => {
    const out = {};
    keys.forEach((k) => { if (store.has(k)) out[k] = store.get(k); });
    return out;
  },
  putAll: (obj) => { Object.keys(obj).forEach((k) => store.set(k, String(obj[k]))); },
  remove: (k) => store.delete(k)
};

const sandbox = {
  console,
  CacheService: { getScriptCache: () => cacheService },
  Utilities: {
    DigestAlgorithm: { MD5: "MD5", SHA_256: "SHA_256" },
    Charset: { UTF_8: "UTF_8" },
    computeDigest: (alg, text) => {
      const crypto = require("crypto");
      return Array.from(crypto.createHash("md5").update(String(text), "utf8").digest())
        .map((b) => (b > 127 ? b - 256 : b));
    }
  },
  ContentService: {
    MimeType: { JSON: "application/json" },
    createTextOutput: (t) => ({ getContent: () => t, setMimeType: function () { return this; } })
  },
  ScriptApp: {}, LockService: {}, PropertiesService: {}, SpreadsheetApp: {},
  UrlFetchApp: {}, Session: {}, Logger: { log: () => {} }
};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

function assert(name, cond) {
  if (!cond) { console.error("FAIL: " + name); process.exitCode = 1; }
  else console.log("ok: " + name);
}

// 1) chunking: teks besar (107KB) mesti keluar sama
const big = "x".repeat(107563);
const key = sandbox.cacheKeyFor_("getEvents", { action: "getEvents", t: "123" });
assert("cachePutText_ simpan teks 107KB", sandbox.cachePutText_(key, big) === true);
assert("cacheGetText_ pulangkan teks sama", sandbox.cacheGetText_(key) === big);
assert("chunk count = 2", store.get(key + "|n") === "2");

// 2) teks melebihi had (6 x 90KB) tidak dicache
assert("teks > 540KB ditolak", sandbox.cachePutText_(key + "big", "y".repeat(600000)) === false);

// 3) kunci berubah bila generation naik
const k1 = sandbox.cacheKeyFor_("getEvents", { t: "999" });
sandbox.bumpCacheGen_();
const k2 = sandbox.cacheKeyFor_("getEvents", { t: "999" });
assert("bumpCacheGen_ tukar kunci cache", k1 !== k2);
assert("parameter t diabaikan dalam kunci", sandbox.cacheKeyFor_("getEvents", { t: "1" }) === sandbox.cacheKeyFor_("getEvents", { t: "2" }));
assert("parameter lain masuk kunci", sandbox.cacheKeyFor_("getItems", { eventId: "A" }) !== sandbox.cacheKeyFor_("getItems", { eventId: "B" }));

// 4) cachedReadText_ guna cache pada panggilan kedua + getBootstrap gabungkan semua
let calls = 0;
sandbox.runRead = function (action) {
  calls++;
  const map = {
    getEvents: [{ "Event ID": "E1" }], getSeasons: [{ "Season ID": "S1" }], getHolidays: [],
    getNews: [], getItems: [], getAllEventItems: [], getAllSeasonItems: [], getAllNewsItems: []
  };
  return sandbox.successResponse("ok", map[action] || []);
};
const t1 = sandbox.cachedReadText_("getEvents", {});
const t2 = sandbox.cachedReadText_("getEvents", {});
assert("panggilan kedua dari cache (1 bacaan Sheet)", calls === 1 && t1 === t2);

calls = 0;
const boot = JSON.parse(sandbox.getBootstrap({}).getContent());
assert("getBootstrap success + 8 bahagian", boot.success === true && Object.keys(boot.data).length === 8);
assert("getBootstrap events betul", boot.data.events[0]["Event ID"] === "E1");
const callsFirst = calls;
calls = 0;
sandbox.getBootstrap({});
assert("getBootstrap kedua guna cache (0 bacaan Sheet)", calls === 0 && callsFirst <= 8);

// 5) tulisan berjaya menaikkan generation (cache invalid)
const before = sandbox.getCacheGen_();
sandbox.bumpCacheGen_();
assert("generation naik", sandbox.getCacheGen_() !== before);

console.log(process.exitCode ? "\nADA UJIAN GAGAL" : "\nSEMUA UJIAN LULUS");
