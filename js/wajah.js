/**
 * ============================================================
 * ABSEN DIGITAL — js/wajah.js
 * Absen dengan wajah (utama). Kartu QR/barcode menjadi cadangan bila wajah tidak dikenali.
 *
 * - Siswa hanya bisa dikenali bila orang tuanya memberi izin dan wajahnya sudah direkam admin.
 * - Gambar kamera diolah di perangkat ini. Yang dikirim ke server hanya 128 angka ciri wajah;
 *   fotonya tidak disimpan dan tidak dikirim.
 * - Server yang mencari siapa siswanya dan mencatat absen.
 * ============================================================
 */
window.Wajah = (function () {
  const el = (id) => document.getElementById(id);
  const aman = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let mode = 'mati', jumlah = 0, siap = null;

  /** Info dari server: {mode: 'mati' | 'uji' | 'utama', jumlah: banyaknya siswa yang wajahnya terekam} */
  function atur(w) {
    mode = (w && w.mode) || 'mati';
    jumlah = (w && w.jumlah) || 0;
    tampilStatus();
    if (perlu()) siapkan().catch(() => {});
  }
  function perlu() { return mode !== 'mati' && jumlah > 0 && !!window.Kamera && Kamera.aktif(); }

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

  /** Bekukan bingkai video lalu cari semua wajah, dari yang terbesar (terdekat). */
  async function cariWajah(video) {
    const c = document.createElement('canvas');
    c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    const semua = await faceapi.detectAllFaces(c, opsi());
    return { gambar: c, kotak: semua.map((d) => d.box).sort((a, b) => b.area - a.area) };
  }
  /** Hitung ciri satu wajah (128 angka) dari potongan gambarnya. */
  async function ciri(c, b) {
    const m = b.width * 0.6;
    const x = Math.max(0, b.x - m), y = Math.max(0, b.y - m), w = Math.min(c.width - x, b.width + 2 * m), h = Math.min(c.height - y, b.height + 2 * m);
    const k = document.createElement('canvas');
    k.width = Math.round(w); k.height = Math.round(h);
    k.getContext('2d').drawImage(c, x, y, w, h, 0, 0, k.width, k.height);
    const r = await faceapi.detectSingleFace(k, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 })).withFaceLandmarks().withFaceDescriptor();
    return r ? Array.from(r.descriptor) : null;
  }
  /** Untuk perekaman: satu wajah yang cukup dekat. */
  async function bacaBingkai(video, minLebar) {
    if (!video.videoWidth) return { jumlah: 0 };
    const h = await cariWajah(video);
    if (!h.kotak.length) return { jumlah: 0 };
    if (h.kotak[0].width < minLebar) return { jumlah: h.kotak.length };
    const v = await ciri(h.gambar, h.kotak[0]);
    return v ? { jumlah: h.kotak.length, wajah: { vektor: v } } : { jumlah: h.kotak.length };
  }
  function jarak(a, b) { let t = 0; for (let i = 0; i < 128; i++) t += (a[i] - b[i]) * (a[i] - b[i]); return Math.sqrt(t); }
  const bulat = (v) => v.map((x) => Math.round(x * 1000));

  // ════════════════ PENGENALAN OTOMATIS ════════════════
  // Wajah yang sudah diproses diingat sebentar agar siswa yang masih berdiri di depan kamera tidak diproses berulang.
  const SAMA = 0.38;
  let ingat = [];      // [{v, sampai, gagal}]
  let calon = null;    // wajah yang sedang dipastikan: {v, n, waktu}
  let kirimBerjalan = 0;

  async function kenali(h) {
    const kini = Date.now(), min = Math.max(60, h.gambar.width * 0.045);
    ingat = ingat.filter((x) => x.sampai > kini - 20000);
    for (const b of h.kotak.slice(0, 3)) {
      if (b.width < min) break;
      const v = await ciri(h.gambar, b);
      if (!v) continue;
      const kenal = ingat.find((x) => jarak(x.v, v) < SAMA);
      if (kenal && kenal.sampai > kini) { if (!kenal.gagal) kenal.sampai = Math.max(kenal.sampai, kini + 30000); continue; }
      // Wajah harus sama pada tiga bingkai berturut-turut, lalu dirata-rata
      if (!calon || kini - calon.waktu > 2500 || jarak(calon.v, v) > 0.4) { calon = { v, n: 1, waktu: kini }; return; }
      calon = { v: calon.v.map((x, i) => (x * calon.n + v[i]) / (calon.n + 1)), n: calon.n + 1, waktu: kini };
      if (calon.n < 3) return;
      const kirim = calon.v, catat = kenal || { gagal: 0 };
      calon = null;
      catat.v = kirim;
      catat.sampai = kini + 60000;
      if (!kenal) ingat.push(catat);
      proses(kirim, catat);
      return;
    }
  }

  function proses(v, catat) {
    if (typeof window.prosesWajah !== 'function') return;
    kirimBerjalan++;
    Kamera.pesan('Mengenali wajah…');
    window.prosesWajah(bulat(v), catat.gagal >= 2).then((r) => {
      const kini = Date.now();
      if (r.hasil === 'ok') { catat.gagal = 0; catat.sampai = kini + 120000; Kamera.pesan('Dikenali: ' + r.nama); }
      else if (r.hasil === 'sudah') { catat.gagal = 0; catat.sampai = kini + 120000; Kamera.pesan(r.pesan); }
      else if (r.hasil === 'asing') {
        // Coba tiga kali dulu; setelah itu siswa diminta memakai kartu dan wajah ini diistirahatkan
        catat.gagal++;
        catat.sampai = kini + (catat.gagal >= 3 ? 20000 : 300);
        Kamera.pesan(catat.gagal >= 3 ? 'Belum dikenali. Silakan tunjukkan kartu' : 'Lihat lurus ke kamera…');
        if (catat.gagal >= 3) catat.gagal = 0.5; // tetap dianggap belum dikenali
      } else { catat.sampai = kini + 8000; Kamera.pesan(r.pesan || 'Gagal menghubungi server'); }
      clearTimeout(proses.t);
      proses.t = setTimeout(() => { if (Kamera.aktif() && !kirimBerjalan) Kamera.pesan(Kamera.siap()); }, 5000);
    }).finally(() => { kirimBerjalan--; });
  }

  // ════════════════ PEREKAMAN (Data Siswa → Ubah) ════════════════
  function kartuForm(s) {
    const t = el('fsWajah');
    if (!t) return;
    t.innerHTML = `<h3><span class="ms">face</span> Absen dengan Wajah</h3>
      <p class="small muted mt">${s.wajah ? 'Wajah sudah direkam. Hapus bila orang tua mencabut izin.' : 'Belum direkam. Lakukan hanya setelah formulir persetujuan orang tua ditandatangani.'}</p>
      <div class="row gap wrap mt"><button type="button" class="btn btn-outline sm" id="wjRekam"><span class="ms">photo_camera</span> ${s.wajah ? 'Rekam ulang' : 'Rekam wajah'}</button>
      ${s.wajah ? '<button type="button" class="btn btn-ghost sm" id="wjHapus"><span class="ms">delete</span> Hapus data wajah</button>' : ''}</div>`;
    el('wjRekam').onclick = () => rekam(s);
    if (s.wajah) el('wjHapus').onclick = () => konfirmasi('Hapus data wajah?', `Data wajah ${aman(s.nama)} dihapus permanen. Siswa tetap bisa absen dengan kartu.`, 'Hapus', 'danger').then((ok) => {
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
        const r = await call('apiWajahSimpan', S.token, s.id, { vektor: sampel.map(bulat), ortu, tanggalIzin: tgl, setuju: true });
        stop(); tutupModal();
        toast('sukses', 'Wajah direkam', s.nama);
        if (r && r.mirip) toast('warn', 'Mirip siswa lain', `Wajah ini mirip ${r.mirip}. Bila kembar, keduanya akan diminta memakai kartu. Bila orang yang sama, hapus salah satu.`);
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

  // ════════════════ STATUS & KOTAK WAJAH DI TAMPILAN KAMERA ════════════════
  let galatMesin = '';
  function tampilStatus() {
    const s = window.Kamera && Kamera.status;
    if (!s) return;
    s.hidden = false;
    s.className = 'kam-wajah ' + (mode === 'mati' || !jumlah || galatMesin ? 'mati' : 'hidup');
    s.textContent = mode === 'mati' ? 'Absen wajah: mati, gunakan kartu'
      : !jumlah ? 'Absen wajah: belum ada siswa yang direkam'
        : galatMesin || `Absen wajah: ${mode === 'uji' ? 'uji coba (belum dicatat)' : 'aktif'} • ${jumlah} siswa`;
    if (Kamera.aktif() && !kirimBerjalan) Kamera.pesan(Kamera.siap());
    document.dispatchEvent(new Event('wajah-status'));
  }
  function gambarKotak(b) {
    const k = Kamera.kotak, v = Kamera.video, w = v.clientWidth, h = v.clientHeight;
    if (k.width !== w || k.height !== h) { k.width = w; k.height = h; }
    const x = k.getContext('2d');
    x.clearRect(0, 0, w, h);
    if (!b || !v.videoWidth) return;
    const z = Math.max(w / v.videoWidth, h / v.videoHeight); // sama dengan object-fit: cover
    const lebar = b.width * z, kiri = (w - v.videoWidth * z) / 2 + b.x * z, atas = (h - v.videoHeight * z) / 2 + b.y * z;
    x.strokeStyle = '#22C55E'; x.lineWidth = 3;
    x.strokeRect(v.style.transform ? w - kiri - lebar : kiri, atas, lebar, b.height * z);
  }
  let loop = 0;
  async function pantauWajah() {
    const saya = ++loop;
    tampilStatus();
    while (saya === loop && Kamera.aktif()) {
      if (perlu() && !document.hidden && Kamera.video.videoWidth) {
        try {
          await siapkan();
          if (galatMesin) { galatMesin = ''; tampilStatus(); }
          const h = await cariWajah(Kamera.video);
          if (saya !== loop || !Kamera.aktif()) break;
          gambarKotak(h.kotak[0]);
          if (kirimBerjalan < 3 && (monitorSiap() || !document.getElementById('monInput'))) await kenali(h);
        } catch (e) { galatMesin = e.message || 'Mesin pengenal wajah gagal dimuat'; tampilStatus(); await new Promise((ok) => setTimeout(ok, 10000)); }
      } else gambarKotak(null);
      await new Promise((ok) => setTimeout(ok, 120));
    }
    if (saya === loop) gambarKotak(null);
  }
  /** Layar monitor: tunggu sampai perangkat aktif dan layar sudah dimulai. */
  function monitorSiap() { const a = document.getElementById('monAktivasi'), m = document.getElementById('monStart'); return !!a && a.hidden && m.hidden; }
  document.addEventListener('kamera-siap', pantauWajah);

  return { atur, kartuForm, siapkan, perlu };
})();
