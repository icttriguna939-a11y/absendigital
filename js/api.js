/**
 * ============================================================
 * ABSEN DIGITAL — js/api.js
 * Penghubung frontend (GitHub Pages) ↔ backend (Google Apps Script REST API).
 *
 * Semua permintaan dikirim sebagai POST dengan Content-Type text/plain
 * agar browser TIDAK mengirim CORS preflight (OPTIONS) yang ditolak GAS.
 * Body: {"action":"apiXxx","args":[...]} → balasan {"success","data","message"}
 * ============================================================
 */

const API_TIMEOUT_MS = 60000;       // permintaan biasa
const API_TIMEOUT_SCAN_MS = 25000;  // scan: jangan biarkan antrean tertahan lama
const API_TIMEOUT_UNGGAH_MS = 120000; // permintaan berisi foto

/** URL /exec yang dibaca dari js/config.js (spasi/kutip berlebih dibuang). */
function gasUrl() {
  return typeof GAS_URL === 'string' ? GAS_URL.trim().replace(/^['"]|['"]$/g, '') : '';
}

/**
 * Terima semua bentuk URL Web App Apps Script:
 *   https://script.google.com/macros/s/ID/exec
 *   https://script.google.com/a/macros/domain-sekolah/s/ID/exec   (akun Google Workspace)
 */
function gasUrlSiap() {
  const u = gasUrl();
  return /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[A-Za-z0-9_-]{20,}\/exec\/?$/.test(u) && !/XXXX/.test(u);
}

/**
 * Panggil satu aksi di backend.
 * Resolve → data. Reject → Error (err.data berisi detail dari server, mis. {kode:'DUPLIKAT'}).
 */
async function call(action, ...args) {
  if (!gasUrlSiap()) {
    const u = gasUrl();
    if (!u || /XXXX/.test(u)) throw new Error('Alamat server belum diatur. Isi GAS_URL di file js/config.js dengan URL /exec dari Apps Script, lalu push ulang.');
    if (/\/dev\/?$/.test(u)) throw new Error('URL di js/config.js berakhiran /dev. Gunakan URL yang berakhiran /exec (dari Terapkan → Kelola deployment).');
    throw new Error('Format URL di js/config.js tidak dikenali: ' + u + ' — harus berawalan https://script.google.com/ dan berakhiran /exec.');
  }
  const body = JSON.stringify({ action, args });
  const ctrl = new AbortController();
  const lama = /^api(Kiosk)?Scan$/.test(action) ? API_TIMEOUT_SCAN_MS : body.length > 200000 ? API_TIMEOUT_UNGGAH_MS : API_TIMEOUT_MS;
  const batas = setTimeout(() => ctrl.abort(), lama);

  let res;
  try {
    res = await fetch(gasUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body,
      redirect: 'follow',
      signal: ctrl.signal
    });
  } catch (err) {
    clearTimeout(batas);
    if (err.name === 'AbortError') throw new Error('Server terlalu lama merespons. Coba lagi.');
    throw new Error('Tidak bisa terhubung ke server. Periksa koneksi internet.');
  }
  clearTimeout(batas);

  const teks = await res.text();
  let r;
  try {
    r = JSON.parse(teks);
  } catch (e) {
    // GAS mengembalikan halaman HTML (bukan JSON) bila deploy belum diatur "Siapa saja"
    throw new Error('Server tidak mengembalikan data yang benar. Pastikan Apps Script di-deploy sebagai Aplikasi web dengan akses "Siapa saja" dan URL di js/config.js benar.');
  }
  if (r && r.success) return r.data;
  const e = new Error((r && r.message) || 'Terjadi kesalahan di server.');
  e.data = (r && r.data) || {};
  if (e.data.sesiHabis && typeof sesiHabis === 'function') sesiHabis();
  throw e;
}

/* ============================================================
 * PENGENAL PERANGKAT — diberikan server setelah login berhasil.
 * Gunanya: bila orang lain salah menebak password berkali-kali, pemilik akun
 * tetap bisa masuk dari perangkat yang biasa ia pakai. Bukan pengganti password.
 * ============================================================ */
const PERANGKAT_KEY = 'absen_pengenal';

// Perbaikan: versi sebelumnya menyimpan pengenal di 'absen_perangkat', yaitu tempat nama perangkat Stasiun Scan
try {
  const lama = localStorage.getItem('absen_perangkat');
  if (lama && lama.charAt(0) === '{') {
    if (!localStorage.getItem(PERANGKAT_KEY)) localStorage.setItem(PERANGKAT_KEY, lama);
    localStorage.removeItem('absen_perangkat'); // nama perangkat kembali ke "Kiosk 01"
  }
} catch (e) { /* abaikan */ }

function perangkatSemua_() {
  try { return JSON.parse(localStorage.getItem(PERANGKAT_KEY) || '{}') || {}; } catch (e) { return {}; }
}
function perangkatAmbil(username) {
  return perangkatSemua_()[String(username).trim().toLowerCase()] || null;
}
function perangkatSimpan(username, d) {
  if (!d) return;
  const m = perangkatSemua_(), u = String(username).trim().toLowerCase();
  delete m[u];
  const kunci = Object.keys(m);
  if (kunci.length >= 20) delete m[kunci[0]]; // simpan 20 akun terakhir saja
  m[u] = d;
  try { localStorage.setItem(PERANGKAT_KEY, JSON.stringify(m)); } catch (e) { /* abaikan */ }
}

/* ============================================================
 * IDENTITAS APLIKASI (nama, nama sekolah, logo) — dipakai index.html & monitor.html
 * Disimpan di browser agar layar loading & favicon langsung memakai logo sekolah
 * pada kunjungan berikutnya, sebelum server sempat menjawab.
 * ============================================================ */
const BRAND_KEY = 'absen_brand';
const FAVICON_BAWAAN = (document.getElementById('favicon') || {}).href || '';

function brandBaca() {
  try { return JSON.parse(localStorage.getItem(BRAND_KEY) || 'null'); } catch (e) { return null; }
}

function brandSimpan(app) {
  if (!app) return;
  const lama = brandBaca() || {};
  const baru = {
    namaAplikasi: app.namaAplikasi || lama.namaAplikasi || 'Absen Digital',
    namaSekolah: app.namaSekolah || lama.namaSekolah || 'SMA Triguna 1956 Jakarta',
    logo: app.logo !== undefined ? app.logo : (lama.logo || ''),
    logoVer: app.logoVer !== undefined ? app.logoVer : (lama.logoVer || '')
  };
  try { localStorage.setItem(BRAND_KEY, JSON.stringify(baru)); } catch (e) {
    // Logo terlalu besar untuk penyimpanan browser: simpan tanpa logo
    try { localStorage.setItem(BRAND_KEY, JSON.stringify(Object.assign({}, baru, { logo: '' }))); } catch (e2) { /* abaikan */ }
  }
  return baru;
}

/** Terapkan nama & logo ke semua elemen bertanda + favicon + layar loading. */
function terapkanBrand(app) {
  if (!app) return;
  const nama = app.namaAplikasi || 'Absen Digital';
  const sek = app.namaSekolah || 'SMA Triguna 1956 Jakarta';
  document.querySelectorAll('.app-name').forEach((el) => { el.textContent = nama; });
  document.querySelectorAll('.app-upper').forEach((el) => { el.textContent = nama.toUpperCase(); });
  document.querySelectorAll('.school-name').forEach((el) => { el.textContent = sek; });
  document.querySelectorAll('.school-upper').forEach((el) => { el.textContent = sek.toUpperCase(); });
  document.querySelectorAll('.logo-ring').forEach((el) => {
    const img = el.querySelector('img');
    if (img && app.logo) img.src = app.logo;
    el.classList.toggle('has-logo', !!app.logo);
  });
  const lg = document.getElementById('loaderLogo');
  if (lg) {
    if (app.logo) lg.src = app.logo;
    lg.hidden = !app.logo;
    const ik = document.getElementById('loaderIkon');
    if (ik) ik.hidden = !!app.logo;
  }
  const fav = document.getElementById('favicon');
  if (fav) fav.href = app.logo || FAVICON_BAWAAN;
}

// Terapkan identitas tersimpan sesegera mungkin (sebelum server menjawab)
terapkanBrand(brandBaca());

/* ============================================================
 * PEMINDAI BARCODE USB — dipakai Stasiun Scan & Layar Monitor
 * Pemindai bekerja seperti keyboard. Kode diproses bila SALAH SATU terpenuhi:
 *  1. isi kolom sudah membentuk kode kartu lengkap (TRG-… atau QR berganti Q-…) → langsung,
 *     tidak peduli kecepatan pemindai atau ada/tidaknya Enter;
 *  2. pemindai mengirim Enter atau Tab;
 *  3. ketikan berhenti 0,6 detik dan isinya cukup panjang (kode format lain).
 * ============================================================ */
const POLA_KODE_KARTU = /^(TRG-[A-Z0-9]{8}|Q-[0-9.\-]+-[A-Z2-9]{7})$/i; // kartu cetak | QR berganti di HP siswa

/** Teks kode untuk ditampilkan: bagian QR yang berganti tidak ikut ditulis di layar. */
function kodeTampil(kode) { return String(kode || '').replace(/^Q-([0-9.\-]+)-[A-Z2-9]{7}$/i, 'NIS $1'); }

function pasangPemindai(input, onKode) {
  let jeda = null;
  const kirim = () => {
    clearTimeout(jeda);
    const v = input.value.trim().toUpperCase();
    input.value = '';
    if (v) onKode(v);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      if (input.value.trim()) { e.preventDefault(); kirim(); } else if (e.key === 'Enter') e.preventDefault();
    }
  });
  input.addEventListener('input', () => {
    clearTimeout(jeda);
    const v = input.value.trim();
    if (POLA_KODE_KARTU.test(v)) { jeda = setTimeout(kirim, 40); return; }   // kode lengkap → proses
    jeda = setTimeout(() => { if (input.value.trim().length >= 8) kirim(); }, 600);
  });
  return kirim;
}
