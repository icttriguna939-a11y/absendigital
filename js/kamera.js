/**
 * ============================================================
 * ABSEN DIGITAL — js/kamera.js
 * Scan barcode lewat kamera (HP, laptop, Interactive Flat Panel).
 * Dipakai Stasiun Scan (index.html) dan Layar Monitor (monitor.html).
 *
 * Cara kerja: kode yang terbaca kamera dimasukkan ke kolom input yang sama dengan
 * pemindai USB, jadi aturan masuk/pulang/duplikat persis sama dan pemindai USB tetap bisa dipakai.
 * Gambar kamera hanya diolah di perangkat ini: tidak direkam dan tidak dikirim ke server.
 * ============================================================
 */
(function () {
  const monitor = !!document.getElementById('monInput');
  const input = document.getElementById(monitor ? 'monInput' : 'scanInput');
  const tombol = document.getElementById(monitor ? 'monKamera' : 'scKamera');
  if (!input || !tombol) return;

  const K_AKTIF = 'absen_kamera_monitor';           // monitor: nyalakan lagi otomatis setelah dimuat ulang
  const K_PILIH = 'absen_kamera_pilih' + (monitor ? '_monitor' : '');
  const POLA = POLA_KODE_KARTU;
  const kunciKartu = (k) => k.replace(/^(Q-.+)-[A-Z2-9]{7}$/, '$1'); // QR HP berganti tiap 30 detik, tetapi tetap kartu yang sama
  const teksSiap = () => window.Wajah && Wajah.perlu() ? 'Lihat ke kamera. Tidak dikenali? Tunjukkan kartu' : 'Tunjukkan kartu atau layar HP ke kamera';
  const JEDA_SAMA = 5000;                           // kartu yang sama baru dibaca lagi setelah 5 detik hilang dari kamera
  const ls = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } }
  };

  // ── Tampilan ──
  const kotak = document.createElement('div');
  kotak.className = monitor ? 'kam kam-monitor' : 'kam';
  kotak.hidden = true;
  kotak.innerHTML = `<div class="kam-layar"><video playsinline muted autoplay></video><i class="kam-bidik"></i><canvas class="kam-kotak"></canvas>
      <button type="button" class="kam-tutup" title="Matikan kamera"><span class="ms">close</span></button></div>
    <div class="kam-bawah"><span class="kam-info">Menyalakan kamera…</span><span class="kam-wajah" hidden></span><select class="kam-pilih" title="Pilih kamera" hidden></select></div>`;
  if (monitor) document.getElementById('monitor').appendChild(kotak);
  else input.closest('form').insertAdjacentElement('afterend', kotak);
  const video = kotak.querySelector('video'), info = kotak.querySelector('.kam-info'), pilih = kotak.querySelector('.kam-pilih');
  const kanvas = document.createElement('canvas');
  const ctx = kanvas.getContext('2d', { willReadFrequently: true });

  let arus = null, giliran = 0, pustaka = null;
  const terakhir = {};

  function muatPustaka() {
    if (!pustaka) {
      pustaka = new Promise((ok, gagal) => {
        const s = document.createElement('script');
        s.src = 'vendor/zxing-reader.js';
        s.onload = ok;
        s.onerror = () => gagal(new Error('Berkas pembaca barcode tidak ditemukan (folder vendor belum ikut di-push).'));
        document.head.appendChild(s);
      }).then(() => ZXingWASM.prepareZXingModule({
        overrides: { locateFile: (p, awalan) => p.endsWith('.wasm') ? new URL('vendor/zxing_reader.wasm', document.baseURI).href : awalan + p },
        fireImmediately: true
      })).catch((e) => { pustaka = null; throw e; });
    }
    return pustaka;
  }

  function pesanGalat(e) {
    if (!navigator.mediaDevices) return 'Kamera hanya bisa dipakai lewat alamat https.';
    return ({
      NotAllowedError: 'Izin kamera ditolak. Ketuk ikon gembok/pengaturan di samping alamat situs, izinkan Kamera, lalu coba lagi.',
      NotFoundError: 'Kamera tidak ditemukan di perangkat ini.',
      NotReadableError: 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi itu, lalu coba lagi.'
    })[e.name] || e.message || 'Kamera tidak bisa dinyalakan.';
  }

  async function nyalakan() {
    const saya = ++giliran;
    hentikanArus();
    kotak.hidden = false;
    kotak.classList.remove('galat');
    info.textContent = 'Menyalakan kamera…';
    label(true);
    try {
      if (!navigator.mediaDevices) throw new Error('');
      // Layar monitor memakai resolusi tertinggi kamera (sampai 4K) agar kartu terbaca dari lebih jauh
      const ukuran = monitor ? { width: { ideal: 3840 }, height: { ideal: 2160 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } };
      const bawaan = Object.assign({ facingMode: { ideal: monitor ? 'user' : 'environment' } }, ukuran);
      const id = ls.get(K_PILIH);
      let a;
      try {
        a = await navigator.mediaDevices.getUserMedia({ audio: false, video: id ? Object.assign({ deviceId: { exact: id } }, ukuran) : bawaan });
      } catch (e) {
        if (!id || e.name === 'NotAllowedError') throw e;
        ls.set(K_PILIH, ''); // kamera pilihan sudah dicabut → pakai yang ada
        a = await navigator.mediaDevices.getUserMedia({ audio: false, video: bawaan });
      }
      if (saya !== giliran) { a.getTracks().forEach((t) => t.stop()); return; }
      arus = a;
      const jalur = a.getVideoTracks()[0], set = jalur.getSettings();
      jalur.addEventListener('ended', () => { if (arus === a) { hentikanArus(); galat('Kamera terputus. Nyalakan lagi.'); } });
      video.srcObject = a;
      // Kamera depan ditampilkan seperti cermin agar mudah mengarahkan kartu (yang dibaca tetap gambar asli)
      video.style.transform = set.facingMode === 'environment' || (!set.facingMode && !monitor) ? '' : 'scaleX(-1)';
      await video.play().catch(() => {});
      if (monitor) ls.set(K_AKTIF, '1');
      isiPilihan(set.deviceId);
      await muatPustaka();
      if (saya !== giliran) return;
      info.textContent = teksSiap();
      baca(saya);
      document.dispatchEvent(new Event('kamera-siap'));
    } catch (e) {
      if (saya !== giliran) return;
      hentikanArus();
      galat(pesanGalat(e));
    }
  }

  function galat(pesan) { kotak.classList.add('galat'); info.textContent = pesan; label(false); }
  function hentikanArus() {
    setTimeout(() => document.dispatchEvent(new Event('wajah-status')), 0); if (arus) arus.getTracks().forEach((t) => t.stop()); arus = null; video.srcObject = null; }
  function matikan() { giliran++; hentikanArus(); kotak.hidden = true; label(false); }
  function label(on) { tombol.innerHTML = `<span class="ms">${on ? 'videocam_off' : 'photo_camera'}</span> ${on ? 'Matikan kamera' : 'Scan pakai kamera'}`; }

  function isiPilihan(idKini) {
    navigator.mediaDevices.enumerateDevices().then((l) => {
      const kam = l.filter((d) => d.kind === 'videoinput');
      pilih.hidden = kam.length < 2;
      pilih.innerHTML = '';
      kam.forEach((d, i) => {
        const o = document.createElement('option');
        o.value = d.deviceId; o.textContent = d.label || 'Kamera ' + (i + 1); o.selected = d.deviceId === idKini;
        pilih.appendChild(o);
      });
    }).catch(() => {});
  }

  async function baca(saya) {
    if (saya !== giliran || !arus) return;
    if (!document.hidden && video.videoWidth) {
      try {
        const skala = Math.min(1, (monitor ? 3840 : 1920) / Math.max(video.videoWidth, video.videoHeight)) /* resolusi penuh agar QR terbaca dari jauh */;
        const w = Math.round(video.videoWidth * skala), h = Math.round(video.videoHeight * skala);
        if (kanvas.width !== w || kanvas.height !== h) { kanvas.width = w; kanvas.height = h; }
        ctx.drawImage(video, 0, 0, w, h);
        const hasil = await ZXingWASM.readBarcodes(ctx.getImageData(0, 0, w, h), { formats: ['QRCode', 'Code128'], tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 4 });
        if (saya !== giliran) return;
        // Beberapa kartu sekaligus: diproses satu per satu, sisanya di bingkai berikutnya
        const kode = Array.from(new Set(hasil.map((h) => String(h.text).trim().toUpperCase()).filter((t) => POLA.test(t))));
        let kirim = false;
        kode.forEach((k) => { if (terbaca(k, !kirim)) kirim = true; });
      } catch (e) { /* satu bingkai gagal dibaca: lanjut ke bingkai berikutnya */ }
    }
    setTimeout(() => baca(saya), 120);
  }

  function terbaca(kode, boleh) {
    const id = kunciKartu(kode), kini = Date.now(), baru = kini - (terakhir[id] || 0) > JEDA_SAMA;
    if (baru && !boleh) return false;
    terakhir[id] = kini;
    if (!baru) return false;
    const modal = document.getElementById('modal');
    if (!monitor && modal && !modal.hidden) return false;
    kotak.classList.add('kena');
    info.textContent = 'Terbaca: ' + kodeTampil(kode);
    setTimeout(() => { kotak.classList.remove('kena'); if (arus) info.textContent = teksSiap(); }, 1500);
    input.value = kode;
    input.dispatchEvent(new Event('input'));
    return true;
  }

  // Dipakai js/wajah.js
  window.Kamera = { aktif: () => !!arus, video, status: kotak.querySelector('.kam-wajah'), kotak: kotak.querySelector('.kam-kotak'), pesan: (t) => { info.textContent = t; }, siap: () => teksSiap() };

  tombol.addEventListener('click', () => { if (arus) { matikan(); ls.set(K_AKTIF, monitor ? '' : ls.get(K_AKTIF)); } else nyalakan(); });
  kotak.querySelector('.kam-tutup').addEventListener('click', () => { matikan(); if (monitor) ls.set(K_AKTIF, ''); });
  pilih.addEventListener('change', () => { ls.set(K_PILIH, pilih.value); nyalakan(); });
  kotak.addEventListener('keydown', (e) => e.stopPropagation());
  label(false);

  if (monitor) {
    if (ls.get(K_AKTIF)) nyalakan();
  } else {
    // Pindah menu atau logout → kamera langsung dimatikan
    const sec = document.getElementById('sec-scan'), staf = document.getElementById('viewStaf');
    const cek = () => { if (!kotak.hidden && (!sec.classList.contains('active') || staf.hidden)) matikan(); };
    new MutationObserver(cek).observe(sec, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(cek).observe(staf, { attributes: true, attributeFilter: ['hidden'] });
  }
})();
