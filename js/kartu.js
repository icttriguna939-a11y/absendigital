/**
 * ============================================================
 * ABSEN DIGITAL — js/kartu.js
 * Kartu presensi digital siswa, satu layar penuh di HP.
 *  - QR besar: dibaca kamera Interactive Flat Panel / HP guru dari jarak lebih jauh.
 *  - Barcode garis di bawahnya: untuk pemindai USB.
 * Isi keduanya sama dengan kartu cetak (TRG-XXXXXXXX).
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
    <div class="kd-garis"><svg id="kartuKode" preserveAspectRatio="none"></svg><b id="kartuTeks"></b></div>
    <div class="kd-bawah"><i class="kd-titik"></i><span id="kartuJam"></span></div></div>`;
  document.body.appendChild(layar);
  let kunciLayar = null, jam = null;

  function data() { try { return JSON.parse(simpan.get(KUNCI, 'null')); } catch (e) { return null; } }

  window.simpanKartu = function (p) { // dipanggil saat beranda siswa dimuat
    if (p && p.kode) {
      const lama = data();
      simpan.set(KUNCI, JSON.stringify({ nama: p.nama, nis: p.nis, kelas: p.kelas, kode: p.kode, foto: p.foto || '', gambar: p.foto && lama && lama.kode === p.kode ? lama.gambar || '' : '' }));
    }
    aturTombol();
  };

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
    $('kartuTeks').textContent = k.kode;
    gambarQr($('kartuQr'), k.kode);
    const svg = $('kartuKode');
    svg.parentNode.classList.toggle('kosong', !window.JsBarcode);
    if (window.JsBarcode) {
      JsBarcode(svg, k.kode, { format: 'CODE128', width: 2, height: 60, margin: 0, displayValue: false, background: '#ffffff', lineColor: '#000000' });
      if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${parseFloat(svg.getAttribute('width'))} ${parseFloat(svg.getAttribute('height'))}`);
      svg.removeAttribute('width'); svg.removeAttribute('height'); svg.removeAttribute('style'); // ukuran mengikuti layar
    }
    layar.hidden = false;
    document.body.style.overflow = 'hidden';
    // Jam berjalan: membedakan aplikasi asli dari tangkapan layar yang dikirim teman
    const detak = () => { $('kartuJam').textContent = `${tglPanjang(tglStr())} • ${jamStr()}`; };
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
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tahanLayar(); });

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
