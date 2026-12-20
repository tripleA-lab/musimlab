/*************************************************
 * MusimLab — Config
 * 
 * Semua config utama letak sini.
 * Senang nak tukar bila perlu.
 *************************************************/

const CONFIG = {
  // ============ API ============
  API_URL: "https://script.google.com/macros/s/AKfycbzu4qbKn_xYoTe27-bymq0ACqMj0LIVlhpUd-0kPIHYfvtQa2wfrdck_RuFA32Qf9HG/exec",
  // Tiada token di sini lagi. Tulis data perlu login Google,
  // dan server (Apps Script v7) yang sahkan.

  // ============ AUTH ============
  // Google OAuth Client ID
  GOOGLE_CLIENT_ID: "460361661839-oahpmu3dk1se3solsmbdj8dml5hgttvr.apps.googleusercontent.com",
  
  // Email admin yang dibenarkan
  ADMIN_EMAIL: "ammarhafiz2688@gmail.com",
  
  // Tempoh sesi ditentukan oleh server (SESSION_HOURS dalam Code.gs)
  
  // Nama key dalam localStorage
  SESSION_KEY: "musimlab_admin_session",

  // ============ URL ============
  LOGIN_URL: "/musimlab/mall-musimlab-26/",
  ADMIN_URL: "/musimlab/mall-musimlab-26/admin.html",

  // ============ VERSION ============
  VERSION: "2.0.0"
};
