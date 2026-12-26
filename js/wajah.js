/**
 * ============================================================
 * ABSEN DIGITAL — js/wajah.js
 * Verifikasi wajah: barcode/QR dibaca dulu, lalu wajah dicocokkan dengan pemilik kartu.
 *
 * - Hanya untuk siswa yang orang tuanya sudah memberi izin dan wajahnya sudah direkam admin.
 * - Gambar kamera diolah di perangkat ini. Yang dikirim ke server hanya 128 angka ciri wajah;
 *   fotonya tidak disimpan dan tidak dikirim.
 * - Keputusan cocok/tidak dilakukan server.
 * ============================================================
 */
window.Wajah = (function () {
  const el = (id) => document.getElementById(id);
  const aman = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let mode = 'mati', kartu = new Set(), siap = null;

  /** Info dari server: {mode, kartu: [hash kode kartu yang wajahnya terekam]} */
  function atur(w) {
    mode = (w && w.mode) || 'mati';
    kartu = new Set((w && w.kartu) || []);
    if (perlu()) siapkan().catch(() => {});
  }
  function perlu() { return mode !== 'mati' && kartu.size > 0 && !!window.Kamera && Kamera.aktif(); }

  /** Muat mesin pengenal wajah (±8 MB, sekali saja; berikutnya dari cache browser). */
  function siapkan() {
    if (!siap) {
      siap = new Promise((ok, gagal) => {
        const s = document.createElement('script');
        s.src = 'vendor/face-api.js';
        s.onload = ok;
        s.onerror = () => gagal(new Error('Berkas pengenal wajah tidak ditemukan (folder vendor belum ikut di-push).'));
        document.head.appendChild(s);
      }).then(() => Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri('vendor/model'),
        faceapi.nets.faceLandmark68Net.loadFromUri('vendor/model'),
        faceapi.nets.faceRecognitionNet.loadFromUri('vendor/model')
      ])).then(async () => { // pemanasan, agar siswa pertama tidak menunggu
          const c = document.createElement('canvas');
          c.width = c.height = 160;
          c.getContext('2d').fillRect(0, 0, 160, 160);
          await faceapi.detectAllFaces(c, opsi());
          await faceapi.nets.faceLandmark68Net.detectLandmarks(c);
          await faceapi.nets.faceRecognitionNet.computeFaceDescriptor(c);
          return true;
        }).catch((e) => { siap = null; throw e; });
    }
    return siap;
  }
  function opsi() { return new faceapi.TinyFaceDetectorOptions({ inputSize: 512, scoreThreshold: 0.5 }); }

  /** Baca satu bingkai. Return {jumlah, wajah: {vektor, lebar}} — wajah terbesar (terdekat ke kamera). */
  async function bacaBingkai(video, minLebar) {
    if (!video.videoWidth) return { jumlah: 0 };
    const c = document.createElement('canvas'); // bekukan bingkai agar deteksi & ciri wajah dari gambar yang sama
    c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    const semua = await faceapi.detectAllFaces(c, opsi());
    if (!semua.length) return { jumlah: 0 };
    const besar = semua.reduce((a, b) => (b.box.width * b.box.height > a.box.width * a.box.height ? b : a));
    if (besar.box.width < minLebar) return { jumlah: semua.length, kecil: true };
    // Hanya wajah terbesar yang dihitung cirinya; orang lain di belakang tidak diproses
    const b = besar.box, m = b.width * 0.6;
    const x = Math.max(0, b.x - m), y = Math.max(0, b.y - m), w = Math.min(c.width - x, b.width + 2 * m), h = Math.min(c.height - y, b.height + 2 * m);
    const k = document.createElement('canvas');
    k.width = Math.round(w); k.height = Math.round(h);
    k.getContext('2d').drawImage(c, x, y, w, h, 0, 0, k.width, k.height);
    const r = await faceapi.detectSingleFace(k, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 })).withFaceLandmarks().withFaceDescriptor();
    return r ? { jumlah: semua.length, wajah: { vektor: Array.from(r.descriptor), lebar: b.width } } : { jumlah: semua.length };
  }
  function jarak(a, b) { let t = 0; for (let i = 0; i < 128; i++) t += (a[i] - b[i]) * (a[i] - b[i]); return Math.sqrt(t); }
  const bulat = (v) => v.map((x) => Math.round(x * 1000));

  async function kodeHash(kode) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('kartu|' + kode));
    return Array.from(new Uint8Array(h)).slice(0, 8).map((b) => ('0' + b.toString(16)).slice(-2)).join('');
  }

  /**
   * Ambil ciri wajah pemegang kartu. Return array 128 angka, atau null bila tidak perlu / tidak terlihat.
   * Siswa tanpa izin/rekaman wajah tidak diproses sama sekali.
   */
  async function untuk(kode, kabar) {
    try {
      if (!perlu() || !kartu.has(await kodeHash(String(kode).trim().toUpperCase()))) return null;
      const beri = (t) => { if (kabar) kabar(t); Kamera.pesan(t); };
      beri('Hadapkan wajah ke kamera…');
      await siapkan();
      const batas = Date.now() + 6000;
      let pertama = null;
      while (Date.now() < batas && Kamera.aktif()) {
        const r = await bacaBingkai(Kamera.video, 60);
        if (r.wajah) {
          // Dua bingkai yang konsisten dirata-rata agar hasil lebih stabil
          if (pertama && jarak(pertama, r.wajah.vektor) < 0.4) return bulat(pertama.map((x, i) => (x + r.wajah.vektor[i]) / 2));
          pertama = r.wajah.vektor;
        } else if (r.kecil) beri('Mendekat sedikit ke kamera…');
        await new Promise((ok) => setTimeout(ok, 60));
      }
      if (pertama) return bulat(pertama);
      // Monitor: kartu yang masih ditunjukkan otomatis dicoba lagi setelah pesan selesai tampil
      if (el('monInput') && mode === 'wajib') setTimeout(() => Kamera.lupakan(String(kode).trim().toUpperCase()), 4500);
      return null;
    } catch (e) {
      console.warn('Verifikasi wajah:', e);
      return null; // server yang memutuskan: di monitor ditolak, di Stasiun Scan dicatat "tidak diperiksa"
    }
  }

  // ════════════════ PEREKAMAN (Data Siswa → Ubah) ════════════════
  function kartuForm(s) {
    const t = el('fsWajah');
    if (!t) return;
    t.innerHTML = `<h3><span class="ms">face</span> Verifikasi Wajah</h3>
      <p class="small muted mt">${s.wajah ? 'Wajah sudah direkam. Hapus bila orang tua mencabut izin.' : 'Belum direkam. Lakukan hanya setelah formulir persetujuan orang tua ditandatangani.'}</p>
      <div class="row gap wrap mt"><button type="button" class="btn btn-outline sm" id="wjRekam"><span class="ms">photo_camera</span> ${s.wajah ? 'Rekam ulang' : 'Rekam wajah'}</button>
      ${s.wajah ? '<button type="button" class="btn btn-ghost sm" id="wjHapus"><span class="ms">delete</span> Hapus data wajah</button>' : ''}</div>`;
    el('wjRekam').onclick = () => rekam(s);
    if (s.wajah) el('wjHapus').onclick = () => konfirmasi('Hapus data wajah?', `Data wajah ${aman(s.nama)} dihapus permanen. Siswa tetap bisa absen dengan barcode.`, 'Hapus', 'danger').then((ok) => {
      if (ok) call('apiWajahHapus', S.token, s.id).then(() => { toast('sukses', 'Data wajah dihapus'); muatSiswa(); }).catch(gagal);
    });
  }

  function rekam(s) {
    let arus = null, hadap = 'user', jalan = 0;
    modal(`<h2>Rekam Wajah — ${aman(s.nama)}</h2>
      <div class="form-grid mt"><label class="field"><span>Nama orang tua/wali di formulir</span><input id="wjOrtu" maxlength="80" autofocus></label>
        <label class="field"><span>Tanggal persetujuan</span><input type="date" id="wjTgl" max="${tglStr()}"></label></div>
      <label class="row gap mt" style="align-items:flex-start;cursor:pointer"><input type="checkbox" id="wjSetuju" style="margin-top:4px"><span class="small">Formulir persetujuan <b>SETUJU</b> sudah ditandatangani orang tua/wali dan disimpan sekolah.</span></label>
      <div class="kam mt" id="wjKam" hidden><div class="kam-layar"><video id="wjVideo" playsinline muted autoplay></video></div>
        <div class="kam-bawah"><span class="kam-info" id="wjInfo"></span><button type="button" class="btn btn-soft sm" id="wjBalik"><span class="ms">cameraswitch</span> Ganti kamera</button></div></div>
      <div class="modal-actions"><button class="btn btn-ghost" onclick="tutupModal()">Batal</button><button class="btn btn-primary" id="wjMulai"><span class="ms">photo_camera</span> Mulai rekam</button></div>`, true);
    const v = el('wjVideo');
    const stop = () => { jalan++; if (arus) arus.getTracks().forEach((t) => t.stop()); arus = null; };
    // Modal ditutup atau diganti → kamera mati
    const pantau = setInterval(() => { if (!v.isConnected || el('modal').hidden) { stop(); clearInterval(pantau); } }, 300);
    const info = (t) => { if (v.isConnected) el('wjInfo').textContent = t; };

    async function mulai() {
      const ortu = el('wjOrtu').value.trim(), tgl = el('wjTgl').value;
      if (ortu.length < 3 || !tgl) return toast('warn', 'Lengkapi data', 'Isi nama orang tua/wali dan tanggal persetujuan.');
      if (!el('wjSetuju').checked) return toast('warn', 'Persetujuan belum dicentang');
      stop();
      const saya = jalan;
      el('wjKam').hidden = false; el('wjMulai').disabled = true;
      info('Menyiapkan kamera dan mesin pengenal wajah…');
      try {
        const a = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: hadap }, width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (saya !== jalan) { a.getTracks().forEach((t) => t.stop()); return; }
        arus = a; v.srcObject = a;
        v.style.transform = hadap === 'user' ? 'scaleX(-1)' : '';
        await v.play().catch(() => {});
        await siapkan();
        const sampel = [];
        const arahan = ['Lihat lurus ke kamera', 'Tetap lihat ke kamera', 'Menoleh sedikit ke kiri', 'Menoleh sedikit ke kanan', 'Lihat lurus lagi'];
        while (sampel.length < 5 && saya === jalan) {
          const r = await bacaBingkai(v, 110);
          if (saya !== jalan) return;
          if (!r.jumlah) info('Wajah belum terlihat');
          else if (r.jumlah > 1) info('Terlihat lebih dari satu orang. Pastikan hanya siswa ini di depan kamera');
          else if (!r.wajah) info('Mendekat ke kamera');
          else {
            if (sampel.length && jarak(sampel[0], r.wajah.vektor) > 0.4) info(arahan[sampel.length] + ' (belum jelas)');
            else { sampel.push(r.wajah.vektor); info(sampel.length < 5 ? `${sampel.length}/5 — ${arahan[sampel.length]}` : 'Menyimpan…'); }
          }
          await new Promise((ok) => setTimeout(ok, 650));
        }
        if (saya !== jalan) return;
        await call('apiWajahSimpan', S.token, s.id, { vektor: sampel.map(bulat), ortu, tanggalIzin: tgl, setuju: true });
        stop(); tutupModal();
        toast('sukses', 'Wajah direkam', s.nama);
        muatSiswa();
      } catch (e) {
        if (saya !== jalan) return;
        stop();
        if (v.isConnected) { info(e.name === 'NotAllowedError' ? 'Izin kamera ditolak. Izinkan kamera untuk situs ini, lalu coba lagi.' : e.name === 'NotFoundError' ? 'Kamera tidak ditemukan.' : e.message); el('wjMulai').disabled = false; }
      }
    }
    el('wjMulai').onclick = mulai;
    el('wjBalik').onclick = () => { hadap = hadap === 'user' ? 'environment' : 'user'; mulai(); };
  }

  document.addEventListener('kamera-siap', () => { if (perlu()) siapkan().catch(() => {}); });

  return { atur, untuk, kartuForm, siapkan, perlu };
})();
