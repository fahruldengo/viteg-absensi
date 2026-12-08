// Panel admin absensi
(() => {
  const $ = id => document.getElementById(id);
  const STATUS = ['Hadir', 'Terlambat', 'Dinas Luar', 'Izin', 'Sakit', 'Cuti', 'Alpa'];
  const HADIR = ['Hadir', 'Terlambat', 'Dinas Luar'];
  // Mode Panel Pantau (pantau.html): hanya lihat kehadiran & laporan kerja
  const PANTAU = document.body.dataset.mode === 'pantau';
  const KEY = PANTAU ? 'pnt' : 'adm';
  const S = { token: U.session.get(KEY + '_token'), karyawan: [], absensi: [], settings: null, tab: 'dashboard' };

  const today = () => U.isoDate(new Date());
  // Shift kerja (dari Pengaturan; hanya tersedia di panel admin)
  const shiftOn = () => !!(S.settings && S.settings.shift_aktif === 'ya');
  const shiftList = () => (S.settings && S.settings.shifts) || [];
  const shiftCari = kode => shiftList().find(x => x.kode === kode) || shiftList()[0];
  const chip = (kode, nama, masuk, pulang) => nama
    ? `<span class="shift-chip s-${U.esc(kode || 'S1')}" title="${U.esc(masuk)}–${U.esc(pulang)}">${U.esc(nama)} ${U.esc(masuk)}–${U.esc(pulang)}</span>` : '';

  /* ---------- API dengan token ---------- */
  async function adm(action, params = {}) {
    try {
      return await API.call(action, { ...params, token: S.token });
    } catch (e) {
      if (e.message === 'SESI_HABIS') {
        logoutLocal();
        U.toast('Sesi berakhir, silakan masuk lagi', 'err');
        throw new Error('Sesi berakhir');
      }
      throw e;
    }
  }

  /* ---------- Login ---------- */
  function showLogin() {
    $('app').classList.add('hidden');
    $('login').classList.remove('hidden');
    if (!API.configured()) {
      $('loginNotice').textContent = 'API_URL belum diisi di config.js.';
      $('loginNotice').classList.remove('hidden');
    }
    setTimeout(() => $('password').focus(), 50);
  }

  async function showApp() {
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('tInstansi').textContent = U.session.get(KEY + '_instansi') || '—';
    if (!PANTAU) await ensureSettings();
    await loadKaryawan(true);
    if (!S.token) return; // sesi habis → sudah kembali ke login
    switchTab(S.tab);
    if (S.tab !== 'dashboard') adm('menunggu').then(l => setKfCnt(l.length)).catch(() => {});
  }

  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('btnLogin');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Memeriksa…';
    try {
      const r = await API.call(PANTAU ? 'loginPantau' : 'login', { password: $('password').value });
      S.token = r.token;
      U.session.set(KEY + '_token', r.token);
      U.session.set(KEY + '_instansi', r.nama_instansi);
      $('password').value = '';
      showApp();
    } catch (err) {
      U.toast(err.message, 'err');
    } finally {
      btn.disabled = false; btn.textContent = 'Masuk';
    }
  });

  function logoutLocal() {
    S.token = null;
    U.session.del(KEY + '_token');
    showLogin();
  }

  $('btnLogout').addEventListener('click', async () => {
    try { await API.call('logout', { token: S.token }); } catch (e) {}
    logoutLocal();
  });

  /* ---------- Tabs ---------- */
  function switchTab(tab) {
    if (S.tab === 'jadwal' && tab !== 'jadwal' && J.ubah.size && !confirm('Perubahan jadwal belum disimpan dan akan hilang. Lanjutkan?')) return;
    if (tab !== 'jadwal') J.ubah.clear();
    S.tab = tab;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('hidden', p.id !== 'tab-' + tab));
    if (tab === 'dashboard') loadDashboard();
    if (tab === 'absensi' && !S.absensiLoaded) loadAbsensi();
    if (tab === 'karyawan') renderKaryawan();
    if (tab === 'laporan' && !S.laporanLoaded) loadLaporan();
    if (tab === 'konfirmasi') loadKonfirmasi();
    if (tab === 'jadwal') loadJadwal();
    if (tab === 'pengaturan') loadSettings();
  }
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

  /* ================= DASHBOARD ================= */
  $('dTanggal').value = today();
  $('dTanggal').addEventListener('change', loadDashboard);
  $('dToday').addEventListener('click', () => { $('dTanggal').value = today(); loadDashboard(); });
  $('dRefresh').addEventListener('click', loadDashboard);

  // Hari ini, jam sekarang belum masuk jam shift (dan bukan sisa shift malam kemarin)
  function belumMulai(sh, d) {
    if (!sh || d.tanggal !== d.hari_ini) return false;
    const now = U.toMin(U.time(new Date())), m = U.toMin(sh.masuk), p = U.toMin(sh.pulang);
    return p > m ? now < m : (now < m && now >= p);
  }

  async function loadDashboard() {
    const tgl = $('dTanggal').value || today();
    $('dTanggalLabel').textContent = U.fmtTgl(tgl);
    $('dBody').innerHTML = '<tr><td colspan="7" class="loading-row"><span class="spinner"></span></td></tr>';
    try {
      const d = await adm('dashboard', { tanggal: tgl });
      const c = d.ringkas;
      const pct = n => c.total ? Math.round(n / c.total * 100) + '%' : '0%';
      $('dStats').innerHTML = [
        ['Karyawan aktif', c.total, '', 's-none'],
        ['Hadir', c.hadir, pct(c.hadir) + ' · ' + c.pulang + ' sudah pulang', 's-ok'],
        ['Terlambat', c.terlambat, pct(c.terlambat), 's-late'],
        ['Izin / Sakit / Cuti', c.tidak, pct(c.tidak), 's-info'],
        ['Alpa', c.alpa, pct(c.alpa), 's-bad'],
        ['Belum absen', c.belum, pct(c.belum), 's-none']
      ].concat(c.menunggu ? [['Menunggu konfirmasi', c.menunggu, 'absen di luar area · klik untuk proses', 's-late konf-link']] : [])
        .map(([l, v, s, cls]) => `<div class="stat ${cls}"><span>${l}</span><b>${v}</b><small>${s}</small></div>`).join('');
      setKfCnt(c.menunggu);

      if (!d.list.length) {
        $('dBody').innerHTML = '<tr><td colspan="7" class="empty">Belum ada karyawan aktif. Tambahkan di tab Karyawan.</td></tr>';
        return;
      }
      $('dBody').innerHTML = d.list.map(x => {
        const r = x.rec;
        return `<tr>
          <td><b>${U.esc(x.nama)}</b><span class="sub">${U.esc(x.id)}${x.jabatan ? ' · ' + U.esc(x.jabatan) : ''}</span>${x.shift ? chip(x.shift.kode, x.shift.nama, x.shift.masuk, x.shift.pulang) : ''}</td>
          <td class="num">${r ? U.hm(r.jamMasuk) : '—'}${r && r.telat ? `<span class="sub" style="color:var(--late)">+${U.menit(r.telat)}</span>` : ''}</td>
          <td class="num">${r ? U.hm(r.jamPulang) : '—'}</td>
          <td class="num">${r ? U.durasi(r.jamMasuk, r.jamPulang) : '—'}</td>
          <td>${!r && belumMulai(x.shift, d) ? '<span class="badge b-none">Shift belum mulai</span>' : U.badge(r && r.status)}${U.verif(r)}</td>
          <td>${r && r.ket ? U.esc(r.ket) : '<span class="muted">—</span>'}</td>
          <td class="act">${r
            ? `<button class="btn btn-ghost btn-sm" data-detail="${U.esc(r.id)}">Detail</button>${PANTAU ? '' : `<button class="btn btn-ghost btn-sm" data-edit="${U.esc(r.id)}">Edit</button>`}`
            : (PANTAU ? '' : `<button class="btn btn-ghost btn-sm" data-isi="${U.esc(x.id)}">Isi</button>`)}</td>
        </tr>`;
      }).join('');
      S.dashList = d.list;
    } catch (e) {
      $('dBody').innerHTML = `<tr><td colspan="7" class="empty">${U.esc(e.message)}</td></tr>`;
    }
  }

  $('dBody').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const tgl = $('dTanggal').value || today();
    if (b.dataset.isi) openAbsensiForm({ tanggal: tgl, karyawanId: b.dataset.isi, status: 'Izin' }, loadDashboard);
    const id = b.dataset.edit || b.dataset.detail;
    const x = id && (S.dashList || []).find(i => i.rec && i.rec.id === id);
    if (x && b.dataset.edit) openAbsensiForm(x.rec, loadDashboard);
    if (x && b.dataset.detail) openDetail(x.rec);
  });

  /* ================= ABSENSI ================= */
  (function initFilter() {
    const t = today();
    $('aDari').value = t.slice(0, 8) + '01';
    $('aSampai').value = t;
    $('aStatus').innerHTML = '<option value="">Semua status</option>' + STATUS.map(s => `<option>${s}</option>`).join('');
  })();

  $('aLoad').addEventListener('click', loadAbsensi);
  $('aAdd')?.addEventListener('click', () => openAbsensiForm({ tanggal: today(), status: 'Hadir' }, loadAbsensi));
  $('aXlsx').addEventListener('click', e => unduh(e, 'absensi', 'xlsx'));
  $('aPdf').addEventListener('click', e => unduh(e, 'absensi', 'pdf'));

  async function loadAbsensi() {
    const dari = $('aDari').value, sampai = $('aSampai').value;
    if (dari && sampai && dari > sampai) return U.toast('Tanggal awal melebihi tanggal akhir', 'err');
    $('aBody').innerHTML = '<tr><td colspan="9" class="loading-row"><span class="spinner"></span></td></tr>';
    try {
      S.absensi = await adm('absensi', { dari, sampai, karyawanId: $('aKaryawan').value, status: $('aStatus').value });
      S.aQ = { dari, sampai, kar: $('aKaryawan').selectedIndex > 0 ? $('aKaryawan').options[$('aKaryawan').selectedIndex].text : '', status: $('aStatus').value };
      S.absensiLoaded = true;
      renderAbsensi();
    } catch (e) {
      $('aBody').innerHTML = `<tr><td colspan="9" class="empty">${U.esc(e.message)}</td></tr>`;
    }
  }

  function mapLink(loc, label) {
    return loc ? `<a class="loc-link" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${encodeURIComponent(loc)}">${label}</a>` : '';
  }

  function renderAbsensi() {
    const list = S.absensi;
    $('aInfo').textContent = `${list.length} catatan · ${U.fmtTgl($('aDari').value)} – ${U.fmtTgl($('aSampai').value)}`;
    if (!list.length) {
      $('aBody').innerHTML = '<tr><td colspan="9" class="empty">Tidak ada data pada filter ini.</td></tr>';
    } else {
      $('aBody').innerHTML = list.map(r => {
        const loc = [mapLink(r.lokasiMasuk, 'Masuk'), mapLink(r.lokasiPulang, 'Pulang')].filter(Boolean).join(' · ');
        return `<tr>
          <td class="num">${U.fmtTgl(r.tanggal)}</td>
          <td><b>${U.esc(r.nama)}</b><span class="sub">${U.esc(r.karyawanId)}</span>${chip(r.shiftKode, r.shiftNama, r.shiftMasuk, r.shiftPulang)}</td>
          <td class="num">${U.hm(r.jamMasuk)}${r.telat ? `<span class="sub" style="color:var(--late)">+${U.menit(r.telat)}</span>` : ''}</td>
          <td class="num">${U.hm(r.jamPulang)}</td>
          <td class="num">${U.durasi(r.jamMasuk, r.jamPulang)}</td>
          <td>${U.badge(r.status)}${U.verif(r)}</td>
          <td>${loc || '<span class="muted">—</span>'}${r.jarak ? `<span class="sub">${U.esc(r.jarak)} m</span>` : ''}</td>
          <td>${r.ket ? U.esc(r.ket) : '<span class="muted">—</span>'}</td>
          <td class="act"><button class="btn btn-ghost btn-sm" data-detail="${U.esc(r.id)}">Detail</button>${PANTAU ? '' : `<button class="btn btn-ghost btn-sm" data-edit="${U.esc(r.id)}">Edit</button><button class="btn btn-danger btn-sm" data-del="${U.esc(r.id)}">Hapus</button>`}</td>
        </tr>`;
      }).join('');
    }
    renderRekap();
  }

  function renderRekap() {
    const m = {};
    S.absensi.forEach(r => {
      const x = m[r.karyawanId] || (m[r.karyawanId] = { nama: r.nama, id: r.karyawanId, Hadir: 0, Terlambat: 0, 'Dinas Luar': 0, Izin: 0, Sakit: 0, Cuti: 0, Alpa: 0, telat: 0 });
      x[r.status] = (x[r.status] || 0) + 1;
      x.telat += r.telat || 0;
    });
    const rows = Object.values(m).sort((a, b) => a.nama.localeCompare(b.nama));
    $('rBody').innerHTML = rows.length ? rows.map(x => `<tr>
      <td><b>${U.esc(x.nama)}</b><span class="sub">${U.esc(x.id)}</span></td>
      <td class="num">${x.Hadir + x.Terlambat + x['Dinas Luar']}</td>
      <td class="num">${x.Terlambat}</td>
      <td class="num">${x.telat ? U.menit(x.telat) : '—'}</td>
      <td class="num">${x['Dinas Luar']}</td>
      <td class="num">${x.Izin}</td><td class="num">${x.Sakit}</td><td class="num">${x.Cuti}</td><td class="num">${x.Alpa}</td>
    </tr>`).join('') : '<tr><td colspan="9" class="empty">—</td></tr>';
  }

  $('aBody').addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.edit) {
      const r = S.absensi.find(x => x.id === b.dataset.edit);
      if (r) openAbsensiForm(r, loadAbsensi);
    }
    if (b.dataset.detail) {
      const r = S.absensi.find(x => x.id === b.dataset.detail);
      if (r) openDetail(r);
    }
    if (b.dataset.del) {
      const r = S.absensi.find(x => x.id === b.dataset.del);
      if (!r || !confirm(`Hapus absensi ${r.nama} tanggal ${U.fmtTgl(r.tanggal)}?`)) return;
      b.disabled = true;
      try {
        await adm('deleteAbsensi', { id: r.id });
        U.toast('Data absensi dihapus', 'ok');
        loadAbsensi();
      } catch (err) { U.toast(err.message, 'err'); b.disabled = false; }
    }
  });



  /* ---------- Form absensi (tambah / edit) ---------- */
  function openAbsensiForm(r, after) {
    const edit = !!r.id;
    const opts = S.karyawan
      .filter(k => k.status === 'Aktif' || k.id === r.karyawanId)
      .map(k => `<option value="${U.esc(k.id)}" ${k.id === r.karyawanId ? 'selected' : ''}>${U.esc(k.nama)} · ${U.esc(k.id)}</option>`).join('');
    openModal(`
      <h3>${edit ? 'Edit Absensi' : 'Tambah Absensi Manual'}</h3>
      <p class="muted" style="margin:0;font-size:13px">${edit ? U.esc(r.nama) + ' · ' + U.fmtTgl(r.tanggal) : 'Untuk izin, sakit, cuti, alpa, dinas luar, atau koreksi lupa absen.'}</p>
      <form id="fAbs">
        <div class="form-grid">
          <div class="full"><label class="lbl">Karyawan</label>
            <select name="karyawanId" class="inp" required ${edit ? 'disabled' : ''}><option value="">— Pilih —</option>${opts}</select></div>
          <div><label class="lbl">Tanggal</label><input name="tanggal" type="date" class="inp" value="${U.esc(r.tanggal || '')}" required ${edit ? 'disabled' : ''}></div>
          <div><label class="lbl">Status</label><select name="status" class="inp">${STATUS.map(s => `<option ${s === r.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
          ${shiftOn() ? `<div class="full"><label class="lbl">Shift</label><select name="shift" class="inp">${shiftList().map(x => `<option value="${x.kode}">${U.esc(x.nama)} (${x.masuk}–${x.pulang}, toleransi ${x.tol} mnt)</option>`).join('')}</select></div>` : ''}
          <div class="jam"><label class="lbl">Jam masuk</label><input name="jamMasuk" type="time" class="inp" value="${U.esc((r.jamMasuk || '').slice(0, 5))}"></div>
          <div class="jam"><label class="lbl">Jam pulang</label><input name="jamPulang" type="time" class="inp" value="${U.esc((r.jamPulang || '').slice(0, 5))}"></div>
          <div class="full"><label class="lbl">Keterangan</label><textarea name="ket" class="inp" maxlength="300" placeholder="Opsional">${U.esc(r.ket || '')}</textarea></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-close>Batal</button>
          <button type="submit" class="btn btn-primary">Simpan</button>
        </div>
      </form>`);
    const f = $('fAbs');
    const toggleJam = () => {
      const show = HADIR.includes(f.status.value);
      f.querySelectorAll('.jam').forEach(el => el.classList.toggle('hidden', !show));
      if (!show) { f.jamMasuk.value = ''; f.jamPulang.value = ''; }
    };
    // Shift terpilih: yang tercatat → default karyawan
    if (f.shift) {
      const defShift = () => (S.karyawan.find(k => k.id === (edit ? r.karyawanId : f.karyawanId.value)) || {}).shift || 'S1';
      f.shift.value = r.shiftKode || defShift();
      if (!edit) f.karyawanId.addEventListener('change', () => { f.shift.value = defShift(); autoStatus(); });
    }
    const autoStatus = () => {
      // Sarankan Hadir/Terlambat otomatis dari jam masuk & jam shift
      if (!S.settings || !['Hadir', 'Terlambat'].includes(f.status.value) || !f.jamMasuk.value) return;
      const sh = f.shift ? shiftCari(f.shift.value) : { masuk: S.settings.jam_masuk, pulang: S.settings.jam_pulang, tol: Number(S.settings.toleransi_menit) };
      const jm = U.toMin(f.jamMasuk.value), lintas = U.toMin(sh.pulang) <= U.toMin(sh.masuk);
      let d = jm - U.toMin(sh.masuk);
      if (d < 0 && lintas && jm < U.toMin(sh.pulang)) d += 1440;
      f.status.value = d > Number(sh.tol) ? 'Terlambat' : 'Hadir';
    };
    f.status.addEventListener('change', toggleJam);
    f.jamMasuk.addEventListener('change', autoStatus);
    if (f.shift) f.shift.addEventListener('change', autoStatus);
    toggleJam();
    ensureSettings();

    f.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
      try {
        await adm('saveAbsensi', {
          id: r.id || '',
          karyawanId: edit ? r.karyawanId : f.karyawanId.value,
          tanggal: edit ? r.tanggal : f.tanggal.value,
          status: f.status.value,
          jamMasuk: f.jamMasuk.value,
          jamPulang: f.jamPulang.value,
          ket: f.ket.value.trim(),
          shift: f.shift ? f.shift.value : ''
        });
        closeModal();
        U.toast('Absensi disimpan', 'ok');
        S.absensiLoaded = false;
        after && after();
      } catch (err) {
        U.toast(err.message, 'err');
        btn.disabled = false; btn.textContent = 'Simpan';
      }
    });
  }

  /* ---------- Detail foto & lokasi ---------- */
  const fotoCache = new Map();
  const hasDetail = r => !!r;

  function fotoBox(label, jam, fotoId, lokasi, alamat, extra) {
    return `<div class="foto-box">
      <div class="ph${fotoId ? '' : ' none'}" ${fotoId ? `data-foto="${U.esc(fotoId)}"` : ''}>${fotoId ? '<span class="spinner"></span>' : 'Tidak ada foto'}</div>
      <div class="meta"><b>${label} · ${U.hm(jam)}</b>
        ${alamat ? U.esc(alamat) + '<br>' : ''}
        ${lokasi ? `${U.esc(lokasi)} · ${mapLink(lokasi, 'Buka peta')}` : '<span class="muted">Lokasi tidak tercatat</span>'}
        ${extra || ''}
      </div></div>`;
  }

  function infoLuar(v, alasan) {
    if (!v) return '';
    const cls = { Menunggu: 'v-tunggu', Disetujui: 'v-ok', Ditolak: 'v-tolak' }[v] || '';
    return `<br><span class="verif ${cls}" style="margin:4px 0 0">Luar area · ${U.esc(v.toLowerCase())}</span>${alasan ? `<br><i>Alasan: ${U.esc(alasan)}</i>` : ''}`;
  }

  function openDetail(r) {
    openModal(`
      <h3>${U.esc(r.nama)}</h3>
      <p class="muted" style="margin:0;font-size:13px">${U.esc(r.karyawanId)} · ${U.fmtTgl(r.tanggal)} · ${U.badge(r.status)}</p>
      <div class="foto-grid">
        ${fotoBox('Masuk', r.jamMasuk, r.fotoMasuk, r.lokasiMasuk, r.alamatMasuk, (r.jarak ? `<br>${U.esc(r.jarak)} m dari kantor` : '') + infoLuar(r.verifMasuk, r.alasanMasuk))}
        ${fotoBox('Pulang', r.jamPulang, r.fotoPulang, r.lokasiPulang, r.alamatPulang, (r.jarakPulang ? `<br>${U.esc(r.jarakPulang)} m dari kantor` : '') + infoLuar(r.verifPulang, r.alasanPulang))}
      </div>
      ${r.verifCatatan ? `<div class="lap-note" style="margin-top:12px"><b>Riwayat konfirmasi:</b> ${U.esc(r.verifCatatan)}${r.verifOleh ? ` <span class="muted">(${U.esc(r.verifOleh)})</span>` : ''}</div>` : ''}
      <div class="lap-section"><div class="lbl">Laporan kerja</div><div id="dLap"><span class="spinner"></span></div></div>
      <div class="form-actions"><button type="button" class="btn btn-ghost" data-close>Tutup</button></div>`);
    $('modal').classList.add('wide');
    adm('laporan', { dari: r.tanggal, sampai: r.tanggal, karyawanId: r.karyawanId })
      .then(l => { const el = $('dLap'); if (el) el.innerHTML = Lap.view(l[0]); })
      .catch(e => { const el = $('dLap'); if (el) el.textContent = e.message; });
    $('modal').querySelectorAll('[data-foto]').forEach(async el => {
      const id = el.dataset.foto;
      try {
        if (!fotoCache.has(id)) fotoCache.set(id, await adm('foto', { id }));
        const f = fotoCache.get(id);
        el.innerHTML = `<img src="${f.data}" alt="Foto absen">`;
        if (!PANTAU) el.insertAdjacentHTML('afterend', `<div class="meta" style="padding-top:0"><a class="loc-link" href="${U.esc(f.url)}" target="_blank" rel="noopener">Buka di Google Drive</a></div>`);
      } catch (e) {
        el.textContent = e.message;
      }
    });
  }

  document.addEventListener('click', e => {
    const img = e.target.closest('.foto-box .ph img');
    if (img) {
      const z = document.createElement('div');
      z.className = 'zoom';
      z.innerHTML = `<img src="${img.src}" alt="">`;
      z.onclick = () => z.remove();
      document.body.appendChild(z);
      return;
    }
  });

  /* ================= LAPORAN KERJA ================= */
  (function initLapFilter() {
    $('lDari').value = $('lSampai').value = today();
  })();
  $('lLoad').addEventListener('click', loadLaporan);
  $('lXlsx').addEventListener('click', e => unduh(e, 'laporan', 'xlsx'));
  $('lPdf').addEventListener('click', e => unduh(e, 'laporan', 'pdf'));

  async function loadLaporan() {
    const dari = $('lDari').value, sampai = $('lSampai').value;
    if (dari && sampai && dari > sampai) return U.toast('Tanggal awal melebihi tanggal akhir', 'err');
    $('lBody').innerHTML = '<div class="loading-row"><span class="spinner"></span></div>';
    $('lMissing').innerHTML = '';
    try {
      S.laporan = await adm('laporan', { dari, sampai, karyawanId: $('lKaryawan').value });
      S.lQ = { dari, sampai, kar: $('lKaryawan').selectedIndex > 0 ? $('lKaryawan').options[$('lKaryawan').selectedIndex].text : '' };
      S.laporanLoaded = true;
      renderLaporan(dari, sampai);
    } catch (e) {
      $('lBody').innerHTML = `<div class="empty">${U.esc(e.message)}</div>`;
    }
  }

  function renderLaporan(dari, sampai) {
    const list = S.laporan;
    const nItem = list.reduce((a, l) => a + l.items.length, 0);
    const nKendala = list.reduce((a, l) => a + l.items.filter(i => i.s === 'Kendala').length, 0);
    const nLanjut = list.reduce((a, l) => a + l.items.filter(i => i.a && i.a < l.tanggal && i.s !== 'Selesai').length, 0);
    $('lInfo').textContent = `${list.length} laporan · ${nItem} pekerjaan${nKendala ? ` · ${nKendala} kendala` : ''}${nLanjut ? ` · ${nLanjut} lanjutan belum selesai` : ''} · ${U.fmtTgl(dari)}${dari !== sampai ? ' – ' + U.fmtTgl(sampai) : ''}`;

    // Satu hari tanpa filter karyawan → tampilkan yang belum mengisi
    if (dari === sampai && !$('lKaryawan').value) {
      const sudah = new Set(list.map(l => l.karyawanId));
      const belum = S.karyawan.filter(k => k.status === 'Aktif' && !sudah.has(k.id));
      $('lMissing').innerHTML = belum.length
        ? `<div class="lap-missing"><b>Belum mengisi (${belum.length}):</b> ${belum.map(k => U.esc(k.nama)).join(', ')}</div>` : '';
    }
    if (!list.length) { $('lBody').innerHTML = '<div class="card empty">Belum ada laporan kerja pada rentang ini.</div>'; return; }

    const groups = {};
    list.forEach(l => { (groups[l.tanggal] = groups[l.tanggal] || []).push(l); });
    $('lBody').innerHTML = Object.keys(groups).sort().reverse().map(tgl => `
      <div class="lap-group">
        <h3>${U.fmtTgl(tgl)} · ${groups[tgl].length} laporan</h3>
        <div class="lap-list">${groups[tgl].map(l => `
          <article class="card lap-item">
            <header><div><b>${U.esc(l.nama)}</b> <small>${U.esc(l.karyawanId)}</small></div><small>diubah ${U.esc(l.diubah.slice(11, 16))}</small></header>
            ${Lap.view(l)}
          </article>`).join('')}</div>
      </div>`).join('');
  }



  /* ================= KONFIRMASI ABSEN LUAR AREA ================= */
  function setKfCnt(n) {
    const el = $('kfCnt');
    el.textContent = n || '';
    el.classList.toggle('hidden', !n);
  }
  $('kfRefresh').addEventListener('click', loadKonfirmasi);
  $('dStats').addEventListener('click', e => { if (e.target.closest('.konf-link')) switchTab('konfirmasi'); });

  async function loadKonfirmasi() {
    $('kfBody').innerHTML = '<div class="loading-row"><span class="spinner"></span></div>';
    try {
      const list = S.konf = await adm('menunggu');
      const items = [];
      list.forEach(r => {
        if (r.verifMasuk === 'Menunggu') items.push({ r, bagian: 'masuk', jam: r.jamMasuk, foto: r.fotoMasuk, lok: r.lokasiMasuk, alamat: r.alamatMasuk, jarak: r.jarak, alasan: r.alasanMasuk });
        if (r.verifPulang === 'Menunggu') items.push({ r, bagian: 'pulang', jam: r.jamPulang, foto: r.fotoPulang, lok: r.lokasiPulang, alamat: r.alamatPulang, jarak: r.jarakPulang, alasan: r.alasanPulang });
      });
      setKfCnt(list.length);
      $('kfInfo').textContent = items.length
        ? `${items.length} absen di luar area kantor menunggu ${PANTAU ? 'konfirmasi admin' : 'persetujuan Anda'}.`
        : 'Tidak ada absen yang menunggu konfirmasi.';
      if (!items.length) { $('kfBody').innerHTML = '<div class="card empty">Semua absen sudah dikonfirmasi.</div>'; return; }
      $('kfBody').innerHTML = `<div class="konf-list">${items.map((x, i) => `
        <article class="card konf-item">
          <div class="ph" ${x.foto ? `data-kf="${U.esc(x.foto)}"` : ''}>${x.foto ? '<span class="spinner"></span>' : 'Tidak ada foto'}</div>
          <div class="konf-body">
            <div class="row"><b>${U.esc(x.r.nama)}</b><small>${U.esc(x.r.karyawanId)}</small></div>
            <div class="row"><span>${x.bagian === 'masuk' ? 'Absen masuk' : 'Absen pulang'} · <b>${U.hm(x.jam)}</b></span><small>${U.fmtTgl(x.r.tanggal)}</small></div>
            <div style="color:var(--late);font-weight:700">${x.jarak ? Number(x.jarak).toLocaleString('id-ID') + ' m dari kantor' : 'Jarak tidak diketahui'}</div>
            ${x.alamat ? `<small>${U.esc(x.alamat)}</small>` : ''}
            ${x.lok ? `<div>${mapLink(x.lok, 'Buka peta')}</div>` : ''}
            <div class="konf-alasan"><b>Alasan:</b> ${U.esc(x.alasan || '—')}</div>
          </div>
          ${PANTAU ? '' : `<div class="konf-actions">
            <button class="btn btn-danger btn-sm" data-tolak="${i}">Tolak</button>
            <button class="btn btn-primary btn-sm" data-setuju="${i}">Setujui</button>
          </div>`}
        </article>`).join('')}</div>`;
      S.konfItems = items;
      $('kfBody').querySelectorAll('[data-kf]').forEach(async el => {
        const id = el.dataset.kf;
        try {
          if (!fotoCache.has(id)) fotoCache.set(id, await adm('foto', { id }));
          el.innerHTML = `<img src="${fotoCache.get(id).data}" alt="Foto absen">`;
        } catch (e) { el.textContent = e.message; }
      });
    } catch (e) {
      $('kfBody').innerHTML = `<div class="empty">${U.esc(e.message)}</div>`;
    }
  }

  async function putuskan(x, keputusan, catatan, btn) {
    btn && (btn.disabled = true);
    try {
      await adm('verifikasi', { id: x.r.id, bagian: x.bagian, keputusan, catatan });
      const nama = x.r.nama.split(' ')[0];
      U.toast(keputusan === 'Disetujui' ? `Absen ${x.bagian} ${nama} disetujui`
        : x.bagian === 'masuk' ? `Absen masuk ${nama} ditolak · status menjadi Alpa` : `Absen pulang ${nama} ditolak · karyawan perlu absen pulang ulang`, 'ok');
      S.absensiLoaded = false;
      loadKonfirmasi();
    } catch (e) {
      U.toast(e.message, 'err');
      btn && (btn.disabled = false);
    }
  }

  $('kfBody').addEventListener('click', e => {
    const img = e.target.closest('.konf-item .ph img');
    if (img) {
      const z = document.createElement('div'); z.className = 'zoom';
      z.innerHTML = `<img src="${img.src}" alt="">`; z.onclick = () => z.remove();
      return document.body.appendChild(z);
    }
    const b = e.target.closest('button');
    if (!b || PANTAU) return;
    const x = S.konfItems && S.konfItems[b.dataset.setuju ?? b.dataset.tolak];
    if (!x) return;
    if (b.dataset.setuju !== undefined) {
      if (confirm(`Setujui absen ${x.bagian} ${x.r.nama} pukul ${U.hm(x.jam)} di luar area kantor?`)) putuskan(x, 'Disetujui', '', b);
      return;
    }
    openModal(`
      <h3>Tolak absen ${x.bagian}</h3>
      <p class="muted" style="margin:0;font-size:13px">${U.esc(x.r.nama)} · ${U.fmtTgl(x.r.tanggal)} · ${U.hm(x.jam)}</p>
      <p style="font-size:13px;margin:10px 0 0">${x.bagian === 'masuk' ? 'Kehadiran hari itu akan dicatat sebagai <b>Alpa</b>.' : 'Jam pulang akan dihapus sehingga karyawan perlu absen pulang ulang dari kantor.'}</p>
      <form id="fTolak">
        <label class="lbl">Alasan penolakan</label>
        <textarea name="catatan" class="inp" maxlength="300" required placeholder="mis. tidak ada penugasan ke lokasi tersebut"></textarea>
        <div class="form-actions"><button type="button" class="btn btn-ghost" data-close>Batal</button><button type="submit" class="btn btn-danger">Tolak absen</button></div>
      </form>`);
    $('fTolak').addEventListener('submit', async ev => {
      ev.preventDefault();
      const c = $('fTolak').catatan.value.trim();
      if (!c) return U.toast('Tulis alasan penolakan', 'err');
      closeModal();
      putuskan(x, 'Ditolak', c, b);
    });
  });

  /* ================= DOWNLOAD EXCEL / PDF ================= */
  async function unduh(e, jenis, format) {
    const isAbs = jenis === 'absensi';
    const list = isAbs ? S.absensi : S.laporan;
    if (!list || !list.length) return U.toast('Tidak ada data untuk diunduh. Klik Tampilkan dulu.', 'err');
    const q = (isAbs ? S.aQ : S.lQ) || {};
    const filter = [q.kar ? 'Karyawan: ' + q.kar : '', q.status ? 'Status: ' + q.status : ''].filter(Boolean).join(' · ');
    const meta = {
      instansi: $('tInstansi').textContent || '',
      dari: q.dari || list.reduce((m, x) => x.tanggal < m ? x.tanggal : m, '9999'),
      sampai: q.sampai || list.reduce((m, x) => x.tanggal > m ? x.tanggal : m, '0000'),
      filter
    };
    const btn = e.currentTarget, label = btn.textContent;
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
    try {
      await (isAbs ? Export.absensi(list, meta, format) : Export.laporan(list, meta, format));
    } catch (err) {
      U.toast(err.message || 'Gagal membuat file', 'err');
    } finally {
      btn.disabled = false; btn.textContent = label;
    }
  }

  /* ================= JADWAL SHIFT ================= */
  const J = { dari: null, data: null, ubah: new Map() }; // kunci "tgl|id" → kode ('' = kembali ke default)
  const senin = iso => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d)); t.setUTCDate(d - (t.getUTCDay() + 6) % 7); return t.toISOString().slice(0, 10); };
  const geser = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  const tglPendek = iso => { const [y, m, d] = iso.split('-').map(Number); return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d))); };
  const hariPendek = iso => { const [y, m, d] = iso.split('-').map(Number); return new Intl.DateTimeFormat('id-ID', { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d))); };

  $('jPrev')?.addEventListener('click', () => pindahMinggu(-7));
  $('jNext')?.addEventListener('click', () => pindahMinggu(7));
  $('jNow')?.addEventListener('click', () => pindahMinggu(0, true));
  $('jSave')?.addEventListener('click', simpanJadwal);
  $('jCopy')?.addEventListener('click', salinMingguLalu);

  function pindahMinggu(n, kini) {
    if (J.ubah.size && !confirm('Perubahan jadwal belum disimpan. Pindah minggu?')) return;
    J.dari = kini ? senin(today()) : geser(J.dari, n);
    loadJadwal();
  }

  async function loadJadwal() {
    if (!J.dari) J.dari = senin(today());
    J.ubah.clear();
    $('jLabel').textContent = `${tglPendek(J.dari)} – ${tglPendek(geser(J.dari, 6))} ${J.dari.slice(0, 4)}`;
    $('jBody').innerHTML = '<tr><td class="loading-row"><span class="spinner"></span></td></tr>';
    try {
      J.data = await adm('jadwal', { dari: J.dari, hari: 7 });
      renderJadwal();
    } catch (e) {
      $('jBody').innerHTML = `<tr><td class="empty">${U.esc(e.message)}</td></tr>`;
    }
  }

  function efektif(k, tgl) {
    const key = tgl + '|' + k.id;
    if (J.ubah.has(key)) return J.ubah.get(key) || k.shift;
    const o = J.data.override.find(x => x.tanggal === tgl && x.karyawanId === k.id);
    return o ? o.shift : k.shift;
  }

  function renderJadwal() {
    const d = J.data;
    $('jOff').classList.toggle('hidden', d.shift_aktif);
    $('jCard').classList.toggle('hidden', !d.shift_aktif);
    ['jPrev', 'jNext', 'jNow', 'jCopy'].forEach(id => { $(id).disabled = !d.shift_aktif; });
    if (!d.shift_aktif) return;
    const sh = d.shifts;
    $('jLg1').textContent = `${sh[0].nama} ${sh[0].masuk}–${sh[0].pulang}`;
    $('jLg2').textContent = `${sh[1].nama} ${sh[1].masuk}–${sh[1].pulang}`;
    const hari = today();
    $('jHead').innerHTML = `<tr><th>Karyawan</th><th>Default</th>${d.tanggal.map(t => `<th class="jd${t === hari ? ' today' : ''}">${hariPendek(t)}<br><span>${tglPendek(t)}</span></th>`).join('')}</tr>`;
    if (!d.karyawan.length) { $('jBody').innerHTML = `<tr><td colspan="${d.tanggal.length + 2}" class="empty">Belum ada karyawan aktif.</td></tr>`; return; }
    $('jBody').innerHTML = d.karyawan.map(k => `<tr>
      <td><b>${U.esc(k.nama)}</b><span class="sub">${U.esc(k.id)}</span></td>
      <td>${(s => chip(s.kode, s.nama, s.masuk, s.pulang))(sh.find(x => x.kode === k.shift) || sh[0])}</td>
      ${d.tanggal.map(t => {
        const v = efektif(k, t);
        return `<td class="jd"><select class="j-sel s-${v}${v !== k.shift ? ' ov' : ''}" data-k="${U.esc(k.id)}" data-t="${t}">
          ${sh.map(x => `<option value="${x.kode}" ${x.kode === v ? 'selected' : ''}>${U.esc(x.nama)}</option>`).join('')}</select></td>`;
      }).join('')}
    </tr>`).join('');
    infoJadwal();
  }

  function infoJadwal() {
    const n = J.ubah.size;
    $('jSave').disabled = !n;
    const nOv = J.data.override.length;
    $('jInfo').textContent = n ? `${n} perubahan belum disimpan.` : `${nOv} pengecualian shift minggu ini. Ubah sel lalu klik Simpan Jadwal.`;
  }

  $('jBody')?.addEventListener('change', e => {
    const sel = e.target.closest('.j-sel');
    if (!sel) return;
    const k = J.data.karyawan.find(x => x.id === sel.dataset.k);
    const key = sel.dataset.t + '|' + k.id;
    const asal = (J.data.override.find(x => x.tanggal === sel.dataset.t && x.karyawanId === k.id) || {}).shift || k.shift;
    if (sel.value === asal) J.ubah.delete(key); else J.ubah.set(key, sel.value === k.shift ? '' : sel.value);
    sel.className = `j-sel s-${sel.value}${sel.value !== k.shift ? ' ov' : ''}`;
    infoJadwal();
  });

  async function salinMingguLalu() {
    const btn = $('jCopy');
    btn.disabled = true;
    try {
      const prev = await adm('jadwal', { dari: geser(J.dari, -7), hari: 7 });
      let n = 0;
      J.data.karyawan.forEach(k => J.data.tanggal.forEach((t, i) => {
        const tp = prev.tanggal[i];
        const o = prev.override.find(x => x.tanggal === tp && x.karyawanId === k.id);
        const target = o ? o.shift : k.shift;
        if (target !== efektif(k, t)) {
          const asal = (J.data.override.find(x => x.tanggal === t && x.karyawanId === k.id) || {}).shift || k.shift;
          const key = t + '|' + k.id;
          if (target === asal) J.ubah.delete(key); else J.ubah.set(key, target === k.shift ? '' : target);
          n++;
        }
      }));
      renderJadwal();
      U.toast(n ? `${n} sel disalin dari minggu lalu. Klik Simpan Jadwal.` : 'Jadwal sudah sama dengan minggu lalu', n ? 'ok' : '');
    } catch (e) { U.toast(e.message, 'err'); }
    finally { btn.disabled = false; }
  }

  async function simpanJadwal() {
    const items = [...J.ubah].map(([key, shift]) => { const [tanggal, karyawanId] = key.split('|'); return { tanggal, karyawanId, shift }; });
    if (!items.length) return;
    const btn = $('jSave');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Menyimpan…';
    try {
      await API.post('simpanJadwal', { token: S.token, items });
      U.toast(`Jadwal disimpan (${items.length} perubahan)`, 'ok');
      await loadJadwal();
    } catch (e) {
      if (e.message === 'SESI_HABIS') { logoutLocal(); return; }
      U.toast(e.message, 'err');
      btn.disabled = false;
    } finally { btn.textContent = 'Simpan Jadwal'; infoJadwal(); }
  }
  window.addEventListener('beforeunload', e => { if (J.ubah.size) { e.preventDefault(); e.returnValue = ''; } });

  /* ================= KARYAWAN ================= */
  async function loadKaryawan(silent) {
    try {
      S.karyawan = await adm('karyawan');
      $('aKaryawan').innerHTML = $('lKaryawan').innerHTML = '<option value="">Semua karyawan</option>' +
        S.karyawan.map(k => `<option value="${U.esc(k.id)}">${U.esc(k.nama)} · ${U.esc(k.id)}</option>`).join('');
      if (S.tab === 'karyawan') renderKaryawan();
      return true;
    } catch (e) { if (!silent) U.toast(e.message, 'err'); return false; }
  }

  $('kCari')?.addEventListener('input', renderKaryawan);
  $('kAdd')?.addEventListener('click', () => openKaryawanForm(null));

  function renderKaryawan() {
    const q = $('kCari').value.trim().toLowerCase();
    const list = S.karyawan.filter(k => !q || [k.id, k.nama, k.jabatan, k.divisi].join(' ').toLowerCase().includes(q));
    const aktif = S.karyawan.filter(k => k.status === 'Aktif').length;
    $('kInfo').textContent = `${S.karyawan.length} karyawan · ${aktif} aktif`;
    $('kBody').innerHTML = list.length ? list.map(k => `<tr>
      <td class="num"><b>${U.esc(k.id)}</b></td>
      <td>${U.esc(k.nama)}</td>
      <td>${U.esc(k.jabatan) || '<span class="muted">—</span>'}</td>
      <td>${U.esc(k.divisi) || '<span class="muted">—</span>'}</td>
      <td>${shiftOn() ? (s => chip(s.kode, s.nama, s.masuk, s.pulang))(shiftCari(k.shift || 'S1')) : '<span class="muted">—</span>'}</td>
      <td>${k.status === 'Aktif' ? '<span class="badge b-ok">Aktif</span>' : '<span class="badge b-none">Nonaktif</span>'}</td>
      <td class="act"><button class="btn btn-ghost btn-sm" data-edit="${U.esc(k.id)}">Edit</button><button class="btn btn-danger btn-sm" data-del="${U.esc(k.id)}">Hapus</button></td>
    </tr>`).join('') : `<tr><td colspan="7" class="empty">${S.karyawan.length ? 'Tidak ada yang cocok.' : 'Belum ada karyawan. Klik “+ Tambah Karyawan”.'}</td></tr>`;
  }

  $('kBody')?.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    const k = S.karyawan.find(x => x.id === (b.dataset.edit || b.dataset.del));
    if (!k) return;
    if (b.dataset.edit) return openKaryawanForm(k);
    if (!confirm(`Hapus karyawan ${k.nama} (${k.id})?\n\nRiwayat absensinya tetap tersimpan. Jika hanya ingin menonaktifkan, gunakan Edit → Status Nonaktif.`)) return;
    b.disabled = true;
    try {
      await adm('deleteKaryawan', { id: k.id });
      U.toast('Karyawan dihapus', 'ok');
      loadKaryawan();
    } catch (err) { U.toast(err.message, 'err'); b.disabled = false; }
  });

  function openKaryawanForm(k) {
    const edit = !!k;
    k = k || { status: 'Aktif' };
    openModal(`
      <h3>${edit ? 'Edit Karyawan' : 'Tambah Karyawan'}</h3>
      <form id="fKar">
        <div class="form-grid">
          <div><label class="lbl">ID / NIK</label><input name="kid" class="inp" value="${U.esc(k.id || '')}" ${edit ? 'disabled' : ''} placeholder="Otomatis jika kosong" maxlength="20"></div>
          <div><label class="lbl">Status</label><select name="status" class="inp"><option ${k.status === 'Aktif' ? 'selected' : ''}>Aktif</option><option ${k.status === 'Nonaktif' ? 'selected' : ''}>Nonaktif</option></select></div>
          <div class="full"><label class="lbl">Nama lengkap</label><input name="nama" class="inp" value="${U.esc(k.nama || '')}" required></div>
          <div><label class="lbl">Jabatan</label><input name="jabatan" class="inp" value="${U.esc(k.jabatan || '')}"></div>
          <div><label class="lbl">Divisi</label><input name="divisi" class="inp" value="${U.esc(k.divisi || '')}"></div>
          ${shiftOn() ? `<div class="full"><label class="lbl">Shift default</label><select name="shift" class="inp">${shiftList().map(x => `<option value="${x.kode}" ${x.kode === (k.shift || 'S1') ? 'selected' : ''}>${U.esc(x.nama)} (${x.masuk}–${x.pulang})</option>`).join('')}</select>
            <div class="hint">Pergantian shift pada tanggal tertentu diatur di menu Jadwal Shift.</div></div>` : ''}
          <div class="full"><label class="lbl">PIN absen ${edit ? '' : '*'}</label>
            <input name="pin" class="inp" inputmode="numeric" maxlength="6" ${edit ? 'placeholder="Kosongkan jika tidak diubah"' : 'required placeholder="4–6 digit angka"'}>
            <div class="hint">Berikan PIN ini kepada karyawan. PIN disimpan terenkripsi (hash) dan tidak bisa dilihat lagi.</div></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-close>Batal</button>
          <button type="submit" class="btn btn-primary">Simpan</button>
        </div>
      </form>`);
    const f = $('fKar');
    f.pin.addEventListener('input', () => { f.pin.value = f.pin.value.replace(/\D/g, ''); });
    if (!edit) {
      const gen = document.createElement('button');
      gen.type = 'button'; gen.className = 'btn btn-ghost btn-sm'; gen.textContent = 'Buat PIN acak';
      gen.style.marginTop = '8px';
      gen.onclick = () => { f.pin.value = String(Math.floor(1000 + Math.random() * 9000)); };
      f.pin.after(gen);
    }
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const pin = f.pin.value.trim();
      if (pin && !/^\d{4,6}$/.test(pin)) return U.toast('PIN harus 4–6 digit angka', 'err');
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
      try {
        const res = await adm('saveKaryawan', {
          mode: edit ? 'edit' : 'baru',
          id: edit ? k.id : f.kid.value.trim(),
          nama: f.nama.value.trim(), jabatan: f.jabatan.value.trim(), divisi: f.divisi.value.trim(),
          status: f.status.value, pin,
          shift: f.shift ? f.shift.value : undefined
        });
        closeModal();
        U.toast(edit ? 'Data karyawan diperbarui' : `Karyawan ditambahkan dengan ID ${res.id}${pin ? ' · PIN ' + pin : ''}`, 'ok');
        loadKaryawan();
      } catch (err) {
        U.toast(err.message, 'err');
        btn.disabled = false; btn.textContent = 'Simpan';
      }
    });
  }

  /* ================= PENGATURAN ================= */
  async function ensureSettings() {
    if (!S.settings) { try { S.settings = await adm('settings'); } catch (e) {} }
    return S.settings;
  }

  async function loadSettings() {
    try {
      const s = S.settings = await adm('settings');
      $('s_nama').value = s.nama_instansi;
      $('s_masuk').value = s.jam_masuk;
      $('s_pulang').value = s.jam_pulang;
      $('s_tol').value = s.toleransi_menit;
      $('s_lat').value = s.kantor_lat;
      $('s_lng').value = s.kantor_lng;
      $('s_rad').value = s.radius_meter;
      $('s_foto').value = s.wajib_foto === 'tidak' ? 'tidak' : 'ya';
      $('s_acc').value = s.akurasi_maks;
      $('s_lap').value = s.wajib_laporan === 'ya' ? 'ya' : 'tidak';
      $('s_laphari').value = s.laporan_edit_hari;
      $('s_luar').value = s.luar_radius === 'tolak' ? 'tolak' : 'konfirmasi';
      $('s_shiftOn').value = s.shift_aktif === 'ya' ? 'ya' : 'tidak';
      (s.shifts || []).forEach((x, i) => {
        $(`sh${i + 1}_nama`).value = x.nama; $(`sh${i + 1}_masuk`).value = x.masuk;
        $(`sh${i + 1}_pulang`).value = x.pulang; $(`sh${i + 1}_tol`).value = x.tol;
      });
      modeJam();
      $('s_pw').value = $('s_pw2').value = '';
      renderPantauStatus(s);
    } catch (e) { U.toast(e.message, 'err'); }
  }

  function modeJam() {
    const on = $('s_shiftOn').value === 'ya';
    $('jamShift').classList.toggle('hidden', !on);
    $('jamUmum').classList.toggle('hidden', on);
  }
  $('s_shiftOn')?.addEventListener('change', modeJam);

  function renderPantauStatus(s) {
    const el = $('pantauStatus');
    if (!el) return;
    el.className = 'badge ' + (s.pantau_aktif ? 'b-ok' : 'b-none');
    el.textContent = s.pantau_aktif ? 'Aktif' : 'Belum aktif — isi password untuk mengaktifkan';
    $('s_ppw').value = $('s_ppw2').value = '';
    $('s_pnon').checked = false;
    $('s_pnon').disabled = !s.pantau_aktif;
  }

  $('sMyLoc')?.addEventListener('click', () => {
    if (!navigator.geolocation) return U.toast('Perangkat tidak mendukung lokasi', 'err');
    const b = $('sMyLoc'); b.disabled = true; b.textContent = 'Mendeteksi…';
    navigator.geolocation.getCurrentPosition(p => {
      $('s_lat').value = p.coords.latitude.toFixed(6);
      $('s_lng').value = p.coords.longitude.toFixed(6);
      U.toast(`Lokasi diisi (akurasi ±${Math.round(p.coords.accuracy)} m). Klik Simpan.`, 'ok');
      b.disabled = false; b.textContent = 'Gunakan lokasi saya sekarang';
    }, err => {
      U.toast(err.code === 1 ? 'Izin lokasi ditolak' : 'Gagal mendapatkan lokasi', 'err');
      b.disabled = false; b.textContent = 'Gunakan lokasi saya sekarang';
    }, { enableHighAccuracy: true, timeout: 15000 });
  });

  $('sForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const pw = $('s_pw').value;
    if (pw && pw !== $('s_pw2').value) return U.toast('Ulangi password tidak sama', 'err');
    const ppw = $('s_ppw').value, pnon = $('s_pnon').checked;
    if (ppw && ppw !== $('s_ppw2').value) return U.toast('Ulangi password Panel Pantau tidak sama', 'err');
    if (pnon && !confirm('Nonaktifkan Panel Pantau? Semua yang sedang masuk akan keluar.')) return;
    const btn = $('sSave');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Menyimpan…';
    try {
      const s = S.settings = await adm('saveSettings', {
        nama_instansi: $('s_nama').value.trim(),
        jam_masuk: $('s_masuk').value, jam_pulang: $('s_pulang').value,
        toleransi_menit: $('s_tol').value, radius_meter: $('s_rad').value,
        kantor_lat: $('s_lat').value.trim(), kantor_lng: $('s_lng').value.trim(),
        wajib_foto: $('s_foto').value, akurasi_maks: $('s_acc').value,
        wajib_laporan: $('s_lap').value, laporan_edit_hari: $('s_laphari').value,
        luar_radius: $('s_luar').value,
        shift_aktif: $('s_shiftOn').value,
        shifts: JSON.stringify([1, 2].map(i => ({ nama: $(`sh${i}_nama`).value.trim(), masuk: $(`sh${i}_masuk`).value,
          pulang: $(`sh${i}_pulang`).value, tol: $(`sh${i}_tol`).value }))),
        password_baru: pw,
        pantau_password_baru: pnon ? '' : ppw,
        pantau_nonaktif: pnon ? 'ya' : ''
      });
      renderPantauStatus(s);
      U.session.set(KEY + '_instansi', s.nama_instansi);
      $('tInstansi').textContent = s.nama_instansi;
      $('s_pw').value = $('s_pw2').value = '';
      U.toast('Pengaturan disimpan' + (pw ? ' · password admin diganti' : '') + (ppw && !pnon ? ' · password Panel Pantau diset' : '') + (pnon ? ' · Panel Pantau dinonaktifkan' : ''), 'ok');
    } catch (err) {
      U.toast(err.message, 'err');
    } finally {
      btn.disabled = false; btn.textContent = 'Simpan Pengaturan';
    }
  });

  /* ================= MODAL ================= */
  function openModal(html) {
    $('modal').classList.remove('wide');
    $('modal').innerHTML = html;
    $('modalWrap').classList.remove('hidden');
    const first = $('modal').querySelector('input:not([disabled]), select:not([disabled])');
    first && setTimeout(() => first.focus(), 30);
  }
  function closeModal() { $('modalWrap').classList.add('hidden'); $('modal').innerHTML = ''; $('modal').classList.remove('wide'); }
  $('modalWrap').addEventListener('click', e => {
    if (e.target.id === 'modalWrap' || e.target.closest('[data-close]')) closeModal();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('modalWrap').classList.contains('hidden')) closeModal(); });

  /* ================= INIT ================= */
  if (S.token) showApp(); else showLogin();
})();
