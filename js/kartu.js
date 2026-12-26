/**
 * ============================================================
 * ABSEN DIGITAL — js/kartu.js
 * Kartu presensi digital siswa, satu layar penuh di HP.
 *  - QR berganti tiap 30 detik, dihitung di HP (tanpa internet) dari rahasia milik siswa.
 *    Screenshot atau foto layar cepat tidak berlaku, jadi kartu tidak bisa dititipkan.
 *  - Kode tetap (TRG-…) tidak pernah ditampilkan di sini; kode itu hanya ada di kartu cetak.
 * Kartu disimpan di HP siswa setelah login, sehingga tetap bisa ditampilkan di gerbang
 * walaupun sesi berakhir atau tidak ada sinyal. Dihapus saat siswa menekan Keluar.
 * ============================================================
 */
(function () {
  const KUNCI = 'kartu';
  const layar = document.createElement('div');
  layar.id = 'kartuLayar';
  layar.hidden = true;
  layar.innerHTML = `<div class="kd">
    <div class="kd-atas"><div class="kd-logo"><img id="kdLogo" alt=""></div><div><b id="kdSekolah"></b><small>KARTU PRESENSI DIGITAL</small></div>
      <button type="button" class="kd-tutup" id="kartuTutup" aria-label="Tutup">✕</button></div>
    <div class="kd-orang"><div class="kd-foto" id="kdFoto"></div><div class="kd-data"><b id="kartuNama"></b><span id="kartuInfo"></span><em id="kdKelas"></em></div></div>
    <div class="kd-qr"><svg id="kartuQr" shape-rendering="crispEdges"></svg></div>
    <div class="kd-ganti"><div class="kd-bar"><i id="kdBar"></i></div><span id="kdGanti"></span></div>
    <div class="kd-bawah"><i class="kd-titik"></i><span id="kartuJam"></span></div></div>`;
  document.body.appendChild(layar);
  let kunciLayar = null, jam = null, langkahKini = 0, ganti = 0;

  /** Kartu tersimpan di HP ini. Kartu dari versi lama (kode tetap) diabaikan sampai siswa login lagi. */
  function data() { try { const k = JSON.parse(simpan.get(KUNCI, 'null')); return k && k.rahasia ? k : null; } catch (e) { return null; } }

  window.simpanKartu = function (p) { // dipanggil saat beranda siswa dimuat
    if (p && p.qr) {
      const lama = data();
      simpan.set(KUNCI, JSON.stringify({ nama: p.nama, nis: p.qr.nis, kelas: p.kelas, rahasia: p.qr.rahasia, detik: p.qr.detik,
        selisih: p.qr.serverMs - Date.now(), // jam HP yang meleset ikut dikoreksi
        foto: p.foto || '', gambar: p.foto && lama && lama.nis === p.qr.nis ? lama.gambar || '' : '' }));
      if (!layar.hidden) { langkahKini = 0; perbaruiQr(); }
    }
    aturTombol();
  };

  /** Sama dengan kodeQr_ di Kode.gs. */
  async function kodeQr(rahasia, langkah) {
    const huruf = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', t = new TextEncoder();
    const kunci = await crypto.subtle.importKey('raw', t.encode(rahasia), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const h = new Uint8Array(await crypto.subtle.sign('HMAC', kunci, t.encode(String(langkah))));
    return Array.from(h.slice(0, 7)).map((b) => huruf[b % 32]).join('');
  }
  async function perbaruiQr() {
    const k = data();
    if (!k) return;
    const detik = (Date.now() + (k.selisih || 0)) / 1000, langkah = Math.floor(detik / k.detik), sisa = k.detik - (detik % k.detik);
    $('kdBar').style.width = (sisa / k.detik) * 100 + '%';
    $('kdGanti').textContent = `QR berganti dalam ${Math.ceil(sisa)} detik`;
    if (langkah === langkahKini) return;
    langkahKini = langkah;
    const saya = ++ganti, kode = await kodeQr(k.rahasia, langkah);
    if (saya === ganti) gambarQr($('kartuQr'), `Q-${k.nis}-${kode}`);
  }

  // Dipakai juga oleh kartu cetak (js/app.js)
  window.gambarQr = function (svg, kode) {
    const q = qrcode(0, 'M'); // ukuran terkecil yang muat (21×21) → kotak paling besar → terbaca dari paling jauh
    q.addData(kode, 'Alphanumeric');
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) { // kotak bersebelahan digabung agar tidak ada garis tipis saat dicetak
        let p = 0;
        while (x + p < n && q.isDark(y, x + p)) p++;
        if (p) { d += `M${x} ${y}h${p}v1h-${p}z`; x += p; }
      }
    }
    svg.setAttribute('viewBox', `-2 -2 ${n + 4} ${n + 4}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.innerHTML = `<path d="${d}" fill="#000"/>`;
  };

  window.bukaKartu = function () {
    const k = data();
    if (!k) return toast('warn', 'Kartu belum tersedia', 'Muat ulang beranda saat ada internet. Bila tetap muncul, hubungi admin.');
    const b = brandBaca() || {};
    // Foto dari beranda disimpan agar tampil juga saat offline
    const f = k.foto && FOTO_CACHE.besar.get(k.foto);
    if (f && f !== k.gambar) { k.gambar = f; simpan.set(KUNCI, JSON.stringify(k)); }
    $('kdLogo').src = b.logo || './icon-192.png';
    $('kdSekolah').textContent = b.namaSekolah || 'SMA Triguna 1956 Jakarta';
    $('kartuNama').textContent = k.nama;
    $('kartuInfo').textContent = 'NIS ' + k.nis;
    $('kdKelas').textContent = k.kelas;
    $('kdFoto').style.backgroundImage = k.gambar ? `url('${k.gambar}')` : '';
    $('kdFoto').textContent = k.gambar ? '' : inisial(k.nama);
    $('kartuQr').innerHTML = '';
    langkahKini = 0;
    perbaruiQr();
    layar.hidden = false;
    document.body.style.overflow = 'hidden';
    const detak = () => { perbaruiQr(); $('kartuJam').textContent = `${tglPanjang(tglStr())} • ${jamStr()}`; };
    detak();
    clearInterval(jam);
    jam = setInterval(detak, 1000);
    tahanLayar();
  };

  function tahanLayar() { // layar HP tidak meredup selama kartu tampil
    if (navigator.wakeLock && !layar.hidden) navigator.wakeLock.request('screen').then((w) => { if (layar.hidden) w.release(); else kunciLayar = w; }).catch(() => {});
  }
  function tutup() {
    layar.hidden = true;
    document.body.style.overflow = '';
    clearInterval(jam);
    if (kunciLayar) kunciLayar.release().catch(() => {});
    kunciLayar = null;
  }
  $('kartuTutup').onclick = tutup;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !layar.hidden) tutup(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !layar.hidden) { perbaruiQr(); tahanLayar(); } });

  // Tombol di halaman login: hanya bila HP ini menyimpan kartu siswa
  const tb = document.createElement('button');
  tb.type = 'button';
  tb.className = 'btn btn-outline block mt';
  tb.id = 'kartuLogin';
  tb.onclick = () => bukaKartu();
  $('formLogin').insertAdjacentElement('afterend', tb);
  function aturTombol() {
    const k = data();
    tb.hidden = !k;
    if (k) tb.innerHTML = `<span class="ms">qr_code_2</span> Tampilkan kartu ${esc(k.nama.split(' ')[0])}`;
  }
  aturTombol();

  // Keluar dengan sengaja → kartu dihapus dari HP ini (sesi habis sendiri tidak menghapus)
  const asli = window.logout;
  window.logout = function () { simpan.del(KUNCI); tutup(); asli(); aturTombol(); };

  if (new URLSearchParams(location.search).get('buka') === 'barcode' && data()) {
    history.replaceState(null, '', location.pathname + '?app=siswa');
    bukaKartu();
  }
})();
