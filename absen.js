// Halaman absen karyawan (login ID + PIN, lalu absen tanpa PIN)
(() => {
  const $ = id => document.getElementById(id);
  const S = { info: null, offset: 0, karyawan: [], token: U.store.get('emp_token'), k: null, rec: null, shift: null, tglRec: null,
             pos: null, busy: false, resultTimer: null, stream: null, facing: 'environment', foto: null, semua: false, data: null };
  const LOGO_WM = new Image();
  LOGO_WM.src = 'assets/logo-mark-white.png';
  const FOTO_MAKS_UMUR = 3 * 60 * 1000; // foto harus diambil maks 3 menit sebelum absen
  const show = el => el.classList.remove('hidden');
  const hide = el => el.classList.add('hidden');
  const ic = n => window.ikon ? window.ikon(n) : '';
  Shell.init();

  /* ---------- Jam (disinkronkan dengan server) ---------- */
  const kini = () => new Date(Date.now() + S.offset);
  function tick() {
    const d = kini();
    $('clock').textContent = U.time(d);
    $('date').textContent = U.longDate(d);
    $('loginClock').textContent = U.time(d).slice(0, 5);
    $('loginDate').textContent = '· ' + U.longDate(d);
  }

  /* ---------- API karyawan (token) ---------- */
  async function emp(action, params = {}, post) {
    try {
      const body = { ...params, token: S.token };
      return post ? await API.post(action, body) : await API.call(action, body);
    } catch (e) {
      if (e.message === 'SESI_HABIS') {
        logoutLocal();
        U.toast('Sesi berakhir, silakan masuk lagi', 'err');
        throw new Error('Sesi berakhir');
      }
      throw e;
    }
  }

  /* ---------- Data awal (publik) ---------- */
  async function loadInfo() {
    if (!API.configured()) {
      showNotice('API_URL belum diisi di config.js. Hubungi admin.');
      return;
    }
    try {
      const t0 = Date.now();
      const info = await API.call('info');
      S.offset = info.server_ms + (Date.now() - t0) / 2 - Date.now();
      S.info = info;
      S.karyawan = info.karyawan || [];
      Tema.set(info.tema);
      $('instansi').textContent = info.nama_instansi;
      $('loginOrg').textContent = info.nama_instansi + ' · masuk dengan ID dan PIN absen Anda.';
      $('footYear').textContent = U.isoDate(kini()).slice(0, 4);
      document.title = 'Absensi — ' + info.nama_instansi;
      $('fotoReq').textContent = info.wajib_foto ? '(wajib)' : '(opsional)';
      $('fotoReq').classList.toggle('opt', !info.wajib_foto);
      $('lPin').placeholder = '•'.repeat(info.pin_min || 4);
      updateLocText();
    } catch (e) {
      showNotice(e.message);
    }
  }

  function showNotice(msg) {
    $('notice').textContent = msg;
    show($('notice'));
  }

  /* ---------- Login ---------- */
  function showLogin() {
    hide($('app')); show($('login'));
    resetFoto();
    const last = U.store.get('absen_last_id');
    if (last && !$('lId').value) $('lId').value = last;
    $('lBersama').checked = U.store.get('emp_bersama') === '1';
    setTimeout(() => ($('lId').value ? $('lPin') : $('lId')).focus(), 50);
  }

  function logoutLocal() {
    S.token = null; S.k = null; S.rec = null; S.data = null;
    U.store.del('emp_token');
    U.store.del('emp_foto');
    if (lapEd) lapEd.set([]);
    $('alasan').value = '';
    showLogin();
  }

  async function logout() {
    const t = S.token;
    logoutLocal();
    try { await API.call('logoutKaryawan', { token: t }); } catch (e) {}
  }
  $('btnLogout').addEventListener('click', logout);

  // ID bisa diketik langsung atau dipilih dari daftar nama
  function idDariInput() {
    const v = $('lId').value.trim();
    const k = S.karyawan.find(x => x.id.toUpperCase() === v.toUpperCase())
      || S.karyawan.find(x => x.nama.toLowerCase() === v.toLowerCase());
    return k ? k.id : v;
  }

  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const pin = $('lPin').value.trim(), min = (S.info && S.info.pin_min) || 4;
    if (!new RegExp(`^\\d{${Math.min(4, min)},6}$`).test(pin)) { $('lPin').focus(); return U.toast('Masukkan PIN absen Anda', 'err'); }
    const btn = $('btnLogin'), html = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Memeriksa…';
    try {
      const r = await API.post('loginKaryawan', { id: idDariInput(), pin });
      S.token = r.token;
      U.store.set('emp_token', r.token);
      U.store.set('absen_last_id', r.karyawan.id);
      U.store.set('emp_bersama', $('lBersama').checked ? '1' : '0');
      $('lPin').value = '';
      hide($('login')); show($('app'));
      loadBeranda(true);
    } catch (err) {
      U.toast(err.message, 'err');
    } finally {
      btn.disabled = false; btn.innerHTML = html;
    }
  });

  /* ---------- Daftar saran nama di kolom ID ---------- */
  let taIdx = -1, taItems = [];
  function renderTA(buka) {
    const list = $('taList');
    const q = $('lId').value.trim().toLowerCase();
    if (!buka || !S.karyawan.length || !q) { hide(list); $('lId').setAttribute('aria-expanded', 'false'); return; }
    taItems = S.karyawan.filter(k => k.nama.toLowerCase().includes(q) || k.id.toLowerCase().includes(q)).slice(0, 30);
    if (taItems.length === 1 && taItems[0].id.toLowerCase() === q) { hide(list); return; }
    taIdx = -1;
    list.innerHTML = taItems.length
      ? taItems.map(k => `<li role="option" data-id="${U.esc(k.id)}"><span>${U.esc(k.nama)}</span><small>${U.esc(k.id)}${k.jabatan ? ' · ' + U.esc(k.jabatan) : ''}</small></li>`).join('')
      : '<li class="kosong">Nama/ID tidak ditemukan</li>';
    show(list);
    $('lId').setAttribute('aria-expanded', 'true');
  }
  function sorotTA() {
    [...$('taList').children].forEach((li, i) => li.classList.toggle('on', i === taIdx));
    const on = $('taList').children[taIdx];
    on && on.scrollIntoView({ block: 'nearest' });
  }
  function pilihTA(id) {
    $('lId').value = id;
    renderTA(false);
    $('lPin').focus();
  }
  $('lId').addEventListener('input', () => renderTA(true));
  $('lId').addEventListener('blur', () => setTimeout(() => renderTA(false), 150));
  $('lId').addEventListener('keydown', e => {
    const buka = !$('taList').classList.contains('hidden');
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!buka) renderTA(true); taIdx = Math.min(taIdx + 1, taItems.length - 1); sorotTA(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); taIdx = Math.max(taIdx - 1, 0); sorotTA(); }
    else if (e.key === 'Enter' && buka && (taItems[taIdx] || taItems.length === 1)) { e.preventDefault(); pilihTA((taItems[taIdx] || taItems[0]).id); }
    else if (e.key === 'Escape') renderTA(false);
  });
  $('taList').addEventListener('mousedown', e => {
    const li = e.target.closest('li[data-id]');
    if (li) { e.preventDefault(); pilihTA(li.dataset.id); }
  });
  $('lPin').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, ''); });
  $('pinEye').addEventListener('click', () => {
    const p = $('lPin'), lihat = p.type === 'password';
    p.type = lihat ? 'text' : 'password';
    $('pinEye').setAttribute('aria-label', lihat ? 'Sembunyikan PIN' : 'Tampilkan PIN');
    $('pinEye').querySelector('use').setAttribute('href', lihat ? '#i-eyeoff' : '#i-eye');
  });

  /* ---------- Beranda karyawan ---------- */
  async function loadBeranda(awal) {
    try {
      const d = S.data = await emp('beranda');
      const baru = !S.k || S.k.id !== d.karyawan.id;
      S.k = d.karyawan; S.rec = d.rec; S.shift = d.shift; S.tglRec = d.tanggal;
      if (baru && S.foto && S.foto.id !== S.k.id) resetFoto(); // watermark berisi nama
      renderProfil();
      renderStatus();
      renderRingkas(d);
      if (awal || baru) Shell.foto(S.k, emp).then(src => { if (src && S.k) { pasangFoto(src); Shell.user(S.k.nama, src); } });
    } catch (e) {
      if (S.token) U.toast(e.message, 'err');
    }
  }

  function pasangFoto(src) {
    $('meFoto').outerHTML = `<img id="meFoto" class="me-foto" src="${src}" alt="Foto ${U.esc(S.k.nama)}">`;
  }

  function renderProfil() {
    const k = S.k, sh = S.shift;
    $('meNama').textContent = k.nama;
    $('meJab').textContent = k.jabatan || 'Karyawan';
    $('meId').textContent = 'ID ' + k.id;
    $('meDiv').textContent = k.divisi || '';
    $('meDivWrap').classList.toggle('hidden', !k.divisi);
    $('meShift').textContent = sh ? `${sh.nama ? sh.nama + ' · ' : ''}${sh.masuk}–${sh.pulang} (toleransi ${sh.tol} mnt)` : '—';
    if ($('meFoto').tagName !== 'IMG') $('meFoto').outerHTML = U.avatar(k.nama, 'me-foto').replace('<span class="av', '<span id="meFoto" class="av');
    Shell.user(k.nama, $('meFoto').tagName === 'IMG' ? $('meFoto').src : null);
  }

  function renderStatus() {
    const r = S.rec;
    $('stMasuk').textContent = r && r.jamMasuk ? U.hm(r.jamMasuk) : '—';
    $('stPulang').textContent = r && r.jamPulang ? U.hm(r.jamPulang) : '—';
    $('stStatus').textContent = r ? r.status : 'Belum absen';
    const tunggu = r && (r.verifMasuk === 'Menunggu' || r.verifPulang === 'Menunggu');
    const tolak = r && r.verifPulang === 'Ditolak' && !r.jamPulang;
    $('stInfo').textContent = tunggu ? 'Absen Anda di luar area kantor sedang menunggu konfirmasi admin.'
      : tolak ? 'Absen pulang di luar area ditolak admin. Silakan absen pulang ulang dari kantor.'
      : r && r.telat ? `Terlambat ${U.menit(r.telat)}.` : '';
    renderLaporan();
    setButtons();
  }

  function setButtons() {
    const r = S.rec;
    const lock = r && ['Izin', 'Sakit', 'Cuti', 'Alpa'].includes(r.status);
    $('btnMasuk').disabled = S.busy || !S.k || lock || !!(r && r.jamMasuk);
    $('btnPulang').disabled = S.busy || !S.k || lock || !(r && r.jamMasuk) || !!(r && r.jamPulang);
    // Tombol aktif berwarna utama, lainnya garis
    const pulang = !$('btnPulang').disabled;
    $('btnMasuk').className = 'btn btn-lg ' + (pulang ? 'btn-ghost' : 'btn-primary');
    $('btnPulang').className = 'btn btn-lg ' + (pulang ? 'btn-primary' : 'btn-ghost');
  }

  function renderRingkas(d) {
    const c = d.ringkas;
    const pct = n => c.aktif ? Math.round(n / c.aktif * 100) + '% dari ' + c.aktif + ' karyawan' : '';
    const kpi = (cls, i, l, v, s) => `<div class="kpi ${cls}"><span class="k-ic">${ic(i)}</span><div style="min-width:0"><span>${l}</span><b>${v}</b><small>${s}</small></div></div>`;
    $('ringkas').innerHTML = [
      kpi('k-green', 'okc', 'Hadir', c.hadir, pct(c.hadir)),
      kpi('k-amber', 'clock', 'Terlambat', c.terlambat, pct(c.terlambat)),
      kpi('k-blue', 'brief', 'Izin / Sakit / Cuti', c.tidak, pct(c.tidak)),
      kpi('k-gray', 'minus', 'Belum Absen', c.belum, pct(c.belum))
    ].join('');
    renderHariIni();
  }

  function renderHariIni() {
    const list = (S.data && S.data.hariIni) || [];
    const tampil = S.semua ? list : list.slice(0, 8);
    $('btnSemua').classList.toggle('hidden', list.length <= 8);
    $('btnSemua').innerHTML = (S.semua ? 'Ringkas' : `Lihat semua (${list.length})`) + ic(S.semua ? 'down' : 'right');
    $('hariIni').innerHTML = tampil.length ? tampil.map(x => `<tr${S.k && x.id === S.k.id ? ' style="background:var(--primary-soft)"' : ''}>
        <td><div class="who">${U.avatar(x.nama)}<div style="min-width:0"><b>${U.esc(x.nama)}</b><small>${U.esc(x.jabatan || x.id)}</small></div></div></td>
        <td class="num">${U.hm(x.masuk)}</td><td class="num">${U.hm(x.pulang)}</td><td>${U.badge(x.status)}</td></tr>`).join('')
      : '<tr><td colspan="4" class="empty">Belum ada yang absen hari ini.</td></tr>';
  }
  $('btnSemua').addEventListener('click', () => { S.semua = !S.semua; renderHariIni(); });

  /* ---------- Laporan kerja saat absen pulang ---------- */
  let lapEd = null;
  function renderLaporan() {
    const r = S.rec;
    const tampil = !!(r && r.jamMasuk && !r.jamPulang);
    $('lapSection').classList.toggle('hidden', !tampil);
    if (!tampil) return;
    if (!lapEd) lapEd = Lap.editor($('lapEditor'), [], { tanggal: () => S.tglRec || (S.info && S.info.tanggal) });
    const lapWajib = !!(S.info && S.info.wajib_laporan && !r.laporanCount);
    $('lapReq').textContent = lapWajib ? '(wajib)' : '(opsional)';
    $('lapReq').classList.toggle('opt', !lapWajib);
    $('lapInfo').textContent = r.laporanCount
      ? `Sudah ada ${r.laporanCount} pekerjaan tercatat hari ini. Isian di bawah akan ditambahkan.`
      : 'Tulis pekerjaan yang Anda kerjakan hari ini. Tersimpan saat Anda absen pulang.';
  }

  $('btnBawaan').addEventListener('click', async () => {
    const b = $('btnBawaan'), html = b.innerHTML;
    b.disabled = true; b.innerHTML = '<span class="spinner"></span> Memuat…';
    try {
      const r = await emp('bawaanAbsen', {}, true);
      const n = lapEd.add(r.items);
      U.toast(n ? `${n} pekerjaan lanjutan dari ${Lap.tglPendek(r.dari)} dimuat. Perbarui statusnya.` : 'Tidak ada pekerjaan belum selesai', n ? 'ok' : '');
    } catch (e) {
      U.toast(e.message, 'err');
    } finally {
      b.disabled = false; b.innerHTML = html;
    }
  });

  /* ---------- Lokasi ---------- */
  function startGeo() {
    if (!('geolocation' in navigator)) return setLoc('bad', 'Lokasi tidak didukung', 'Perangkat tidak mendukung lokasi.');
    navigator.geolocation.watchPosition(p => {
      S.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) };
      updateLocText();
    }, err => {
      S.pos = null;
      setLoc('bad', err.code === 1 ? 'Izin lokasi ditolak' : 'Lokasi tidak tersedia', err.code === 1 ? 'Aktifkan izin lokasi di pengaturan browser.' : 'Aktifkan GPS lalu klik perbarui.');
    }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
  }

  function updateLocText() {
    if (!S.pos) return;
    const i = S.info;
    let cls = 'ok', judul = 'Lokasi terdeteksi', txt = `Akurasi ±${S.pos.acc} m`;
    if (i && i.kantor_lat && i.kantor_lng) {
      const d = Math.round(U.dist(S.pos.lat, S.pos.lng, +i.kantor_lat, +i.kantor_lng));
      txt = `${d.toLocaleString('id-ID')} m dari kantor · akurasi ±${S.pos.acc} m`;
      if (i.radius_meter > 0) judul = 'Di area kantor';
      if (i.radius_meter > 0 && d > i.radius_meter) { cls = 'bad'; judul = 'Di luar area kantor'; txt += ` · radius ${i.radius_meter} m`; }
      else if (i.radius_meter > 0 && i.akurasi_maks > 0 && S.pos.acc > i.akurasi_maks) { cls = 'bad'; judul = 'Sinyal GPS lemah'; txt += ` (maks ${i.akurasi_maks} m)`; }
    }
    setLoc(cls, judul, txt);
    $('locKoord').textContent = `${S.pos.lat.toFixed(6)}, ${S.pos.lng.toFixed(6)}`;
    tampilLuar(cls === 'bad' && judul === 'Di luar area kantor');
  }

  // Di luar radius + mode konfirmasi → kolom alasan muncul (foto & alasan wajib)
  function tampilLuar(luar, pesan) {
    const bisa = S.info && S.info.radius_meter > 0 && S.info.luar_radius !== 'tolak';
    S.luar = !!(luar && bisa);
    $('luarBox').classList.toggle('hidden', !S.luar);
    if (pesan) $('luarText').textContent = pesan;
  }

  function setLoc(cls, judul, txt) {
    $('loc').className = 'loc ' + cls;
    $('locTitle').textContent = judul;
    $('locText').textContent = txt;
    $('hdrLok').querySelector('span').textContent = judul;
  }

  // Status koneksi internet
  function setNet() {
    const on = navigator.onLine !== false;
    $('hdrNet').className = 'chip' + (on ? '' : ' b-bad');
    $('hdrNet').querySelector('span').textContent = on ? 'Terhubung' : 'Tidak ada koneksi';
  }
  window.addEventListener('online', setNet);
  window.addEventListener('offline', setNet);
  setNet();

  function freshPosition() {
    return new Promise(resolve => {
      if (!('geolocation' in navigator)) return resolve(S.pos);
      navigator.geolocation.getCurrentPosition(
        p => { S.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }; updateLocText(); resolve(S.pos); },
        () => resolve(S.pos),
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 }
      );
    });
  }

  $('btnLoc').addEventListener('click', async () => {
    const b = $('btnLoc'), html = b.innerHTML;
    b.disabled = true; b.innerHTML = '<span class="spinner"></span>';
    if (!S.pos) setLoc('', 'Mendeteksi lokasi…', 'Mohon tunggu.');
    const pos = await freshPosition();
    b.disabled = false; b.innerHTML = html;
    if (!pos) U.toast('Lokasi belum didapat. Aktifkan GPS dan izinkan akses lokasi.', 'err');
  });

  /* ---------- Kirim absen ---------- */
  async function submit(tipe) {
    if (!S.k) return;
    if (S.info && S.info.wajib_foto && !S.foto) return U.toast('Ambil foto absen terlebih dahulu', 'err');
    if (S.foto && Date.now() - S.foto.at > FOTO_MAKS_UMUR) { resetFoto(); return U.toast('Foto sudah lebih dari 3 menit. Silakan ambil ulang.', 'err'); }
    if (S.luar && !S.foto) return U.toast('Di luar area kantor: ambil foto lokasi terlebih dahulu', 'err');
    if (S.luar && $('alasan').value.trim().length < 5) { $('alasan').focus(); return U.toast('Tulis alasan absen di luar area kantor', 'err'); }

    const laporan = tipe === 'pulang' && lapEd ? lapEd.get() : [];
    if (tipe === 'pulang' && S.info && S.info.wajib_laporan && !laporan.length && !(S.rec && S.rec.laporanCount)) {
      $('lapEditor').querySelector('.lap-t').focus();
      return U.toast('Isi laporan kerja hari ini sebelum absen pulang', 'err');
    }
    if (tipe === 'pulang' && S.shift && S.rec && S.rec.jamMasuk) {
      const now = U.time(kini());
      const dur = (a, b) => { const x = U.toMin(a), y = U.toMin(b); return y >= x ? y - x : y + 1440 - x; };
      if (dur(S.rec.jamMasuk, now) < dur(S.rec.jamMasuk, S.shift.pulang) &&
          !confirm(`Belum jam pulang (${S.shift.pulang}). Tetap absen pulang sekarang?`)) return;
    }

    S.busy = true; setButtons();
    const btn = tipe === 'masuk' ? $('btnMasuk') : $('btnPulang');
    const label = btn.innerHTML;
    btn.innerHTML = '<span class="spinner"></span> Memproses…';
    try {
      const pos = await freshPosition();
      if (S.info && S.info.radius_meter > 0 && !pos) throw new Error('Lokasi wajib aktif untuk absen. Izinkan akses lokasi.');
      const res = await emp('absen', {
        tipe,
        lat: pos ? pos.lat : '', lng: pos ? pos.lng : '', acc: pos ? pos.acc : '',
        foto: S.foto ? S.foto.data : '',
        alasan: $('alasan').value.trim(),
        laporan
      }, true);
      $('alasan').value = '';
      if (lapEd) lapEd.set([]);
      resetFoto();
      showResult(res);
      loadBeranda();
    } catch (e) {
      if (e.message.indexOf('LUAR_RADIUS:') === 0) {
        const pesan = e.message.replace('LUAR_RADIUS:', '').trim();
        S.info.luar_radius = 'konfirmasi';
        tampilLuar(true, pesan);
        $('luarBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (!S.foto) U.toast('Ambil foto lokasi lalu tulis alasan, kemudian absen lagi', 'err');
        else { $('alasan').focus(); U.toast('Tulis alasan, kemudian absen lagi', 'err'); }
      } else if (S.token) showError(e.message);
    } finally {
      S.busy = false;
      btn.innerHTML = label;
      setButtons();
    }
  }

  function showResult(r) {
    const late = r.tipe === 'masuk' && r.status === 'Terlambat';
    $('rIcon').className = 'result-icon ' + (late ? 'late' : 'ok');
    $('rIcon').textContent = late ? '!' : '✓';
    $('rTitle').textContent = r.tipe === 'masuk' ? `Selamat bekerja, ${r.nama.split(' ')[0]}` : `Terima kasih, ${r.nama.split(' ')[0]}`;
    $('rTime').textContent = U.hm(r.jam);
    let desc = r.tipe === 'masuk' ? 'Absen masuk tercatat' + (r.shift ? ` · shift ${r.shift}` : '') : 'Absen pulang tercatat';
    if (late) desc += ` · terlambat ${U.menit(r.telat)}`;
    if (r.tipe === 'pulang') desc += ` · durasi kerja ${U.menit(r.durasi)}${r.awal ? ' (pulang lebih awal)' : ''}`;
    if (r.tipe === 'pulang' && r.laporan) desc += ` · ${r.laporan} pekerjaan dilaporkan`;
    if (r.menunggu) {
      $('rIcon').className = 'result-icon late';
      $('rIcon').textContent = '⏳';
      desc += ` · di luar area kantor (${Number(r.jarak).toLocaleString('id-ID')} m), menunggu konfirmasi admin`;
    }
    S.keluarSetelah = U.store.get('emp_bersama') === '1';
    if (S.keluarSetelah) desc += ' · Anda akan keluar otomatis.';
    $('rDesc').textContent = desc;
    openResult();
  }

  function showError(msg) {
    $('rIcon').className = 'result-icon bad';
    $('rIcon').textContent = '✕';
    $('rTitle').textContent = 'Absen gagal';
    $('rTime').textContent = '';
    $('rDesc').textContent = msg;
    S.keluarSetelah = false;
    openResult();
  }

  function openResult() {
    show($('result'));
    $('rClose').focus();
    clearTimeout(S.resultTimer);
    S.resultTimer = setTimeout(closeResult, 7000);
  }
  function closeResult() {
    hide($('result')); clearTimeout(S.resultTimer);
    if (S.keluarSetelah) { S.keluarSetelah = false; logout(); }
  }
  $('rClose').addEventListener('click', closeResult);
  $('result').addEventListener('click', e => { if (e.target.id === 'result') closeResult(); });
  $('btnMasuk').addEventListener('click', () => submit('masuk'));
  $('btnPulang').addEventListener('click', () => submit('pulang'));

  /* ---------- Kamera & foto absen ---------- */
  async function openCamera() {
    if (!S.k) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return U.toast('Kamera tidak didukung browser ini. Gunakan Chrome/Safari terbaru (HTTPS).', 'err');
    }
    stopCamera();
    show($('camSheet'));
    $('btnShot').disabled = true;
    $('camHint').textContent = 'Membuka kamera…';
    const maks = (S.info && S.info.foto_maks) || 1280;
    try {
      S.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: S.facing }, width: { ideal: maks }, height: { ideal: maks } }, audio: false
      });
    } catch (e) {
      $('camHint').textContent = e.name === 'NotAllowedError'
        ? 'Izin kamera ditolak. Aktifkan izin kamera di pengaturan browser, lalu coba lagi.'
        : 'Kamera tidak dapat dibuka.';
      return;
    }
    const v = $('video');
    v.srcObject = S.stream;
    v.classList.toggle('mirror', S.facing === 'user');
    try { await v.play(); } catch (e) {}
    $('camHint').textContent = 'Arahkan kamera ke lokasi/wajah Anda, lalu ambil foto. Waktu & koordinat ditambahkan otomatis.';
    $('btnShot').disabled = false;
  }

  function stopCamera() {
    if (S.stream) S.stream.getTracks().forEach(t => t.stop());
    S.stream = null;
    $('video').srcObject = null;
  }
  function closeCamera() { stopCamera(); hide($('camSheet')); }

  function renderFotoTiles() {
    $('fotoTiles').innerHTML = S.foto
      ? `<div class="foto-tile"><img src="${S.foto.data}" alt="Foto absen"><span class="ok-mark">${ic('check')}</span></div>
         <button type="button" class="foto-tile foto-add" id="btnCam">${ic('refresh')}Ambil ulang</button>`
      : `<button type="button" class="foto-tile foto-add" id="btnCam">${ic('camera')}Ambil foto</button>
         <div class="foto-tile foto-empty">Waktu &amp; koordinat ditambahkan otomatis.</div>`;
  }

  function resetFoto() {
    closeCamera();
    S.foto = null;
    renderFotoTiles();
  }

  async function takePhoto() {
    const v = $('video');
    if (!v.videoWidth || !S.k) return U.toast('Kamera belum siap', 'err');
    $('btnShot').disabled = true;
    await freshPosition();

    const k = S.k;
    const maks = (S.info && S.info.foto_maks) || 1280;
    const scale = Math.min(1, maks / Math.max(v.videoWidth, v.videoHeight));
    const w = Math.round(v.videoWidth * scale), h = Math.round(v.videoHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (S.facing === 'user') { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(v, 0, 0, w, h);
    g.setTransform(1, 0, 0, 1, 0, 0);

    // Watermark
    const now = kini();
    const f = Math.max(13, Math.round(Math.min(w, h) / 24));
    const lines = [];
    let lokasi = 'Lokasi tidak tersedia';
    if (S.pos) {
      lokasi = `${S.pos.lat.toFixed(6)}, ${S.pos.lng.toFixed(6)} (±${S.pos.acc} m)`;
      const i = S.info;
      if (i && i.kantor_lat && i.kantor_lng) {
        lokasi += ` · ${Math.round(U.dist(S.pos.lat, S.pos.lng, +i.kantor_lat, +i.kantor_lng)).toLocaleString('id-ID')} m dari kantor`;
      }
    }
    lines.push([`${k.nama} · ${k.id}`, 700, f]);
    lines.push([lokasi, 500, Math.round(f * .8)]);
    lines.push([(S.info && S.info.nama_instansi) || '', 500, Math.round(f * .8)]);
    const big = Math.round(f * 1.9);
    const pad = Math.round(f * .9);
    const blockH = pad * 2 + big + lines.reduce((a, l) => a + l[2] * 1.35, 0) + f * .4;
    const grad = g.createLinearGradient(0, h - blockH - f * 2, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(.35, 'rgba(0,0,0,.55)');
    grad.addColorStop(1, 'rgba(0,0,0,.8)');
    g.fillStyle = grad;
    g.fillRect(0, h - blockH - f * 2, w, blockH + f * 2);

    const font = (wt, sz) => `${wt} ${sz}px "Plus Jakarta Sans", system-ui, sans-serif`;
    g.fillStyle = '#fff';
    g.textBaseline = 'alphabetic';
    let y = h - blockH + pad + big;
    g.font = font(800, big);
    const jam = U.time(now).slice(0, 5);
    g.fillText(jam, pad, y);
    const jw = g.measureText(jam).width;
    g.fillStyle = '#3b82f6'; g.fillRect(pad + jw + f * .6, y - big * .78, Math.max(3, f * .18), big * .8);
    g.fillStyle = '#fff'; g.font = font(600, Math.round(f * .85));
    const logoW = LOGO_WM.naturalWidth ? Math.round(LOGO_WM.naturalWidth * big * 1.25 / LOGO_WM.naturalHeight) + f : 0;
    g.fillText(fit(g, new Intl.DateTimeFormat('id-ID', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).format(now) + ' · WITA', w - pad * 2 - jw - f * 1.3 - logoW), pad + jw + f * 1.3, y - big * .12);
    if (LOGO_WM.complete && LOGO_WM.naturalWidth) {
      const lh = Math.round(big * 1.25), lw = Math.round(LOGO_WM.naturalWidth * lh / LOGO_WM.naturalHeight);
      g.globalAlpha = .92;
      g.drawImage(LOGO_WM, w - pad - lw, y - big * .95, lw, lh);
      g.globalAlpha = 1;
    }
    y += f * .4;
    lines.forEach(([t, wt, sz]) => {
      if (!t) return;
      y += sz * 1.35;
      g.font = font(wt, sz);
      g.fillText(fit(g, t, w - pad * 2), pad, y);
    });

    // Kompres sampai di bawah batas server (±1,4 MB base64)
    let q = .8, data = c.toDataURL('image/jpeg', q);
    while (data.length > 1400000 && q > .4) { q -= .1; data = c.toDataURL('image/jpeg', q); }

    S.foto = { data, at: Date.now(), id: k.id };
    closeCamera();
    renderFotoTiles();
    U.toast('Foto siap. Silakan absen.', 'ok');
  }

  function fit(g, t, max) {
    if (g.measureText(t).width <= max) return t;
    while (t.length > 4 && g.measureText(t + '…').width > max) t = t.slice(0, -1);
    return t + '…';
  }

  $('fotoTiles').addEventListener('click', e => {
    if (e.target.closest('#btnCam')) return openCamera();
    const img = e.target.closest('img');
    if (img) { const z = document.createElement('div'); z.className = 'zoom'; z.innerHTML = `<img src="${img.src}" alt="">`; z.onclick = () => z.remove(); document.body.appendChild(z); }
  });
  $('btnShot').addEventListener('click', takePhoto);
  $('btnCamClose').addEventListener('click', closeCamera);
  $('btnFlip').addEventListener('click', () => { S.facing = S.facing === 'user' ? 'environment' : 'user'; openCamera(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('camSheet').classList.contains('hidden')) closeCamera(); });

  // Muat ulang saat tab aktif kembali (tanggal bisa berganti)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (S.stream) closeCamera(); return; }
    if (S.info && U.isoDate(kini()) !== S.info.tanggal) loadInfo();
    if (S.token) loadBeranda();
  });
  setInterval(() => { if (S.token && document.visibilityState === 'visible' && !S.busy) loadBeranda(); }, 120000);

  /* ---------- Init ---------- */
  tick();
  setInterval(tick, 1000);
  startGeo();
  loadInfo();
  if (S.token && API.configured()) { show($('app')); loadBeranda(true); } else showLogin();
})();
