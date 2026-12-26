/**
 * ============================================================
 * ABSEN DIGITAL — js/pwa.js
 * Aplikasi HP "Izin Siswa Triguna": tombol pasang, pintasan, dan info offline.
 * Hanya aktif untuk siswa. Dashboard admin/guru piket dan layar monitor tidak terpengaruh.
 * ============================================================
 */
(function () {
  const terpasang = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const param = new URLSearchParams(location.search);
  const modeSiswa = terpasang || param.get('app') === 'siswa'; // dibuka dari ikon atau tautan khusus siswa
  const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const hp = iOS || /Android/i.test(navigator.userAgent);
  let ajukan = ['Izin', 'Sakit'].includes(param.get('ajukan')) ? param.get('ajukan') : '';
  let ajakan = null;      // event pemasangan dari Chrome
  let sudahPasang = terpasang;

  // ── Service worker: baru didaftarkan bila yang memakai adalah siswa ──
  let terdaftar = false;
  function daftarSW() {
    if (terdaftar || !('serviceWorker' in navigator)) return;
    terdaftar = true;
    navigator.serviceWorker.register('./sw.js').catch(() => { terdaftar = false; });
  }

  // Selama font ikon belum termuat, nama ikon tidak boleh melebarkan layar HP
  const gaya = document.createElement('style');
  gaya.textContent = '#viewSiswa .ms,#viewLogin .ms,#modal .ms,.toast .ms{max-width:1em;overflow:hidden;white-space:nowrap}';
  document.head.appendChild(gaya);

  // ── Kartu "Pasang aplikasi" ──
  const kartu = document.createElement('div');
  kartu.className = 'card';
  kartu.id = 'pwaKartu';
  kartu.hidden = true;
  kartu.innerHTML = `<div class="row gap"><img src="./icon-192.png" alt="" width="48" height="48" style="border-radius:12px;flex:none">
      <div class="grow"><b>Pasang aplikasi Izin Siswa</b><div class="small muted">Lapor izin atau sakit langsung dari layar utama HP</div></div></div>
    <div class="row gap end mt"><button type="button" class="btn btn-ghost sm" id="pwaNanti">Nanti saja</button>
      <button type="button" class="btn btn-primary sm" id="pwaPasang"><span class="ms">download</span> Pasang</button></div>`;

  function ditunda() { return Number(simpan.get('pwa_nanti', 0)) > Date.now(); }

  function aturKartu() {
    const siswa = !$('viewSiswa').hidden;
    const login = !$('viewLogin').hidden && modeSiswa;
    const wadah = siswa ? $('ps-beranda') : login ? document.querySelector('.login-box') : null;
    if (wadah && kartu.parentNode !== wadah) wadah.insertBefore(kartu, siswa ? wadah.firstChild : $('formLogin').nextSibling);
    kartu.style.margin = siswa ? '' : '16px 0';
    kartu.hidden = !wadah || sudahPasang || ditunda() || !(ajakan || hp);
  }

  function panduan() {
    const langkah = iOS
      ? ['Buka halaman ini di <b>Safari</b>.', 'Ketuk tombol <b>Bagikan</b> (kotak dengan panah ke atas).', 'Gulir, lalu pilih <b>Tambah ke Layar Utama</b>.', 'Ketuk <b>Tambah</b>. Ikon <b>Izin Siswa</b> muncul di layar utama.']
      : ['Buka halaman ini di <b>Google Chrome</b>.', 'Ketuk menu <b>⋮</b> di kanan atas.', 'Pilih <b>Instal aplikasi</b> atau <b>Tambahkan ke layar utama</b>.', 'Ketuk <b>Instal</b>. Ikon <b>Izin Siswa</b> muncul di layar utama.'];
    modal(`<h2>Cara memasang</h2><ol style="padding-left:20px;line-height:1.9;margin-top:12px">${langkah.map((l) => `<li>${l}</li>`).join('')}</ol>
      <div class="modal-actions"><button class="btn btn-primary" onclick="tutupModal()">Mengerti</button></div>`);
  }

  kartu.querySelector('#pwaNanti').onclick = () => { simpan.set('pwa_nanti', Date.now() + 7 * 86400000); aturKartu(); };
  kartu.querySelector('#pwaPasang').onclick = () => {
    if (!ajakan) return panduan();
    const a = ajakan;
    ajakan = null; // hanya bisa dipakai sekali
    a.prompt();
    a.userChoice.then((r) => { if (r.outcome === 'accepted') sudahPasang = true; aturKartu(); });
  };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ajakan = e; aturKartu(); });
  window.addEventListener('appinstalled', () => { sudahPasang = true; aturKartu(); toast('sukses', 'Aplikasi terpasang', 'Buka lewat ikon Izin Siswa di layar utama.'); });

  // ── Info offline ──
  const pita = document.createElement('div');
  pita.id = 'pwaOffline';
  pita.hidden = true;
  pita.setAttribute('role', 'status');
  pita.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:9999;background:#B45309;color:#fff;text-align:center;font-weight:600;font-size:13px;padding:calc(8px + env(safe-area-inset-top)) 12px 8px';
  pita.textContent = 'Tidak ada internet. Pengajuan baru bisa dikirim setelah tersambung.';
  document.body.appendChild(pita);
  // Aplikasi dibuka tanpa sinyal: sesi masih tersimpan, tetapi server belum bisa dihubungi
  function menungguSinyal() {
    return modeSiswa && !S.token && !!simpan.get('token', '') && !$('viewLogin').hidden && !$('loginAlert').hidden
      && /terhubung ke server|terlalu lama merespons/.test($('loginAlertText').textContent);
  }
  function aturPita() {
    pita.hidden = !(menungguSinyal() || (!navigator.onLine && (modeSiswa || !$('viewSiswa').hidden)));
    $('toasts').style.marginTop = pita.hidden ? '' : pita.offsetHeight + 'px'; // notifikasi tidak tertutup pita
  }
  window.addEventListener('offline', aturPita);
  window.addEventListener('online', aturPita);
  let mencoba = false;
  setInterval(() => {
    aturPita();
    if (mencoba || document.hidden || !menungguSinyal() || $('loginSandi').value) return;
    mencoba = true;
    call('apiPing', simpan.get('token', ''))
      .then(() => { if (!$('loginSandi').value) location.reload(); }) // sesi masih berlaku → langsung masuk
      .catch((e) => { if (e.data && e.data.sesiHabis) { simpan.del('token'); tutupAlertLogin(); } })
      .finally(() => { mencoba = false; aturPita(); });
  }, 4000);

  // ── Reaksi saat halaman berganti (login ↔ portal siswa) ──
  let siswaTampil = false;
  function berganti() {
    const siswa = !$('viewSiswa').hidden;
    if (siswa && !siswaTampil) {
      daftarSW();
      if (S.sesi && S.sesi.nis) simpan.set('nis', S.sesi.nis);
      if (ajukan) { // dibuka dari pintasan ikon
        const jenis = ajukan;
        ajukan = '';
        history.replaceState(null, '', location.pathname + '?app=siswa');
        setTimeout(() => {
          navigateSiswa('ajukan');
          const r = document.querySelector(`input[name=jenis][value=${jenis}]`);
          if (r) r.checked = true;
        }, 0);
      }
    }
    siswaTampil = siswa;
    if (terpasang && !$('viewLogin').hidden && !$('loginUser').value && simpan.get('nis', '')) {
      $('loginUser').value = simpan.get('nis', '');
      setTimeout(() => $('loginSandi').focus(), 80);
    }
    aturKartu();
    aturPita();
  }
  new MutationObserver(berganti).observe($('viewSiswa'), { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(berganti).observe($('viewLogin'), { attributes: true, attributeFilter: ['hidden'] });
  if (modeSiswa) daftarSW();
  berganti();
})();
