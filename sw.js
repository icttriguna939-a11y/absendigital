/**
 * ABSEN DIGITAL — sw.js (service worker aplikasi "Izin Siswa Triguna")
 * Prinsip: SELALU ambil versi terbaru dari internet; simpanan hanya dipakai saat offline.
 * Jadi setelah git push, siswa langsung mendapat versi baru tanpa menghapus cache.
 * Data absensi (script.google.com) dan layar monitor TIDAK pernah disentuh.
 */
const CACHE = 'izin-siswa-v3';
const INTI = ['./', './css/style.css', './js/config.js', './js/api.js', './js/app.js', './vendor/qrcode.js', './js/kartu.js', './js/kamera.js', './js/wajah.js', './js/pwa.js', './manifest.json', './icon-192.png',
  'https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js'];
const CDN = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.all(INTI.map((u) => c.add(u).catch(() => {}))).then(() => simpanFont(c).catch(() => {}))));
});

/** Simpan font & ikon Google sejak kunjungan pertama, agar tampilan tetap rapi saat offline. */
async function simpanFont(c) {
  const hal = await c.match('./');
  if (!hal) return;
  const css = (await hal.text()).match(/https:\/\/fonts\.googleapis\.com\/css2[^"']+/g) || [];
  await Promise.all(css.map(async (u) => {
    const res = await fetch(u);
    if (!res.ok) return;
    await c.put(u, res.clone());
    const font = (await res.text()).match(/https:\/\/fonts\.gstatic\.com\/[^)"']+/g) || [];
    await Promise.all(font.map((f) => c.add(f).catch(() => {})));
  }));
}

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('izin-siswa-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const lokal = url.origin === self.location.origin;
  if (lokal ? /\/monitor/.test(url.pathname) || /\/js\/monitor\.js$/.test(url.pathname) : !CDN.includes(url.hostname)) return;

  const halaman = req.mode === 'navigate';
  e.respondWith(fetch(req).then((res) => {
    if (res.ok || res.type === 'opaque') {
      const salin = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(halaman ? './' : req, salin)).catch(() => {}));
    }
    return res;
  }).catch(() => caches.match(halaman ? './' : req, { ignoreVary: true }).then((r) => r || Response.error())));
});
