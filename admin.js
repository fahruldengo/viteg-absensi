// Panel admin & Panel Pantau absensi
(() => {
  const $ = id => document.getElementById(id);
  const ic = (n, c) => window.ikon ? window.ikon(n, c) : '';
  const STATUS = ['Hadir', 'Terlambat', 'Dinas Luar', 'Izin', 'Sakit', 'Cuti', 'Alpa'];
  const HADIR = ['Hadir', 'Terlambat', 'Dinas Luar'];
  // Mode Panel Pantau (pantau.html): hanya lihat kehadiran & laporan
  const PANTAU = document.body.dataset.mode === 'pantau';
  const KEY = PANTAU ? 'pnt' : 'adm';
  const S = { token: U.session.get(KEY + '_token'), karyawan: [], absensi: [], settings: null, tab: 'dashboard', aPage: 1, aSize: 10, rPage: 1 };
  if (PANTAU) document.querySelectorAll('[data-admin]').forEach(el => el.remove());

  const today = () => U.isoDate(new Date());
  const shiftOn = () => !!(S.settings && S.settings.shift_aktif === 'ya');
  const shiftList = () => (S.settings && S.settings.shifts) || [];
  const shiftCari = kode => shiftList().find(x => x.kode === kode) || shiftList()[0];
  const chip = (kode, nama, masuk, pulang) => nama
    ? `<span class="shift-chip s-${U.esc(kode || 'S1')}" title="${U.esc(masuk)}–${U.esc(pulang)}">${U.esc(nama)} ${U.esc(masuk)}–${U.esc(pulang)}</span>` : '';
  const who = (nama, sub) => `<div class="who">${U.avatar(nama)}<div style="min-width:0"><b>${U.esc(nama)}</b>${sub ? `<small>${sub}</small>` : ''}</div></div>`;
  const kpi = (cls, icon, label, val, small, extra) =>
    `<div class="kpi ${cls}"${extra || ''}><span class="k-ic">${ic(icon)}</span><div style="min-width:0"><span>${label}</span><b>${val}</b>${small ? `<small>${small}</small>` : ''}</div></div>`;
  const bulanTeks = b => { const [y, m] = b.split('-').map(Number); return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1))); };
  const bulanPendek = b => { const [y, m] = b.split('-').map(Number); return new Intl.DateTimeFormat('id-ID', { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1))); };
  const akhirBulan = b => { const [y, m] = b.split('-').map(Number); return b + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0'); };
  const fmtPct = v => v === null || v === undefined ? '—' : String(v).replace('.', ',') + '%';

  /* ---------- API dengan token ---------- */
  function sesiHabis(e) {
    if (e.message === 'SESI_HABIS') {
      logoutLocal();
      U.toast('Sesi berakhir, silakan masuk lagi', 'err');
      throw new Error('Sesi berakhir');
    }
    throw e;
  }
  const adm = (action, params = {}) => API.call(action, { ...params, token: S.token }).catch(sesiHabis);
  const admPost = (action, body = {}) => API.post(action, { ...body, token: S.token }).catch(sesiHabis);

  // Tema dari pengaturan server (berlaku juga di Panel Pantau)
  API.configured() && API.call('info').then(i => Tema.set(i.tema)).catch(() => {});

  /* ---------- Login ---------- */
  function showLogin() {
    $('app').classList.add('hidden');
    $('login').classList.remove('hidden');
    if (!API.configured()) {
      $('loginNotice').textContent = 'API_URL belum diisi di config.js.';
      $('loginNotice').classList.remove('hidden');
    }
    clearInterval(S.notifTimer);
    setTimeout(() => $('password').focus(), 50);
  }

  async function showApp() {
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('tInstansi').textContent = U.session.get(KEY + '_instansi') || '—';
    $('userName').textContent = PANTAU ? 'Pantau' : 'Admin';
    $('userAv').textContent = PANTAU ? 'PT' : 'AD';
    if (!PANTAU) await ensureSettings();
    await loadKaryawan(true);
    if (!S.token) return; // sesi habis → sudah kembali ke login
    switchTab(S.tab);
    loadNotif();
    clearInterval(S.notifTimer);
    S.notifTimer = setInterval(loadNotif, 60000);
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

  /* ---------- Kerangka: sidebar, menu, popover ---------- */
  const shell = $('app');
  const lebar = () => window.innerWidth > 1024;
  if (U.store.get('side_mini') === '1') shell.classList.add('mini');
  $('btnMenu').addEventListener('click', () => {
    if (lebar()) { shell.classList.toggle('mini'); U.store.set('side_mini', shell.classList.contains('mini') ? '1' : '0'); }
    else shell.classList.toggle('open');
  });
  $('sideBackdrop').addEventListener('click', () => shell.classList.remove('open'));

  function togglePop(btn, pop) {
    const buka = pop.classList.contains('hidden');
    document.querySelectorAll('.pop').forEach(p => p.classList.add('hidden'));
    if (buka) pop.classList.remove('hidden');
    btn.setAttribute('aria-expanded', buka);
  }
  $('btnUser').addEventListener('click', e => { e.stopPropagation(); togglePop($('btnUser'), $('userPop')); });
  $('btnBell').addEventListener('click', e => { e.stopPropagation(); togglePop($('btnBell'), $('bellPop')); if (!$('bellPop').classList.contains('hidden')) loadNotif(); });
  $('rExport').addEventListener('click', e => { e.stopPropagation(); togglePop($('rExport'), $('rExportPop')); });
  document.addEventListener('click', e => {
    if (!e.target.closest('.pop')) document.querySelectorAll('.pop').forEach(p => p.classList.add('hidden'));
  });

  /* ---------- Navigasi ---------- */
  const JUDUL = { dashboard: 'Dashboard', konfirmasi: 'Konfirmasi', absensi: 'Data Absensi', rekap: 'Laporan Absensi', laporan: 'Laporan Kerja',
    karyawan: 'Karyawan', profil: 'Profil Karyawan', jadwal: 'Jadwal Shift', pengaturan: 'Pengaturan' };
  function switchTab(tab) {
    if (S.tab === 'jadwal' && tab !== 'jadwal' && J.ubah.size && !confirm('Perubahan jadwal belum disimpan dan akan hilang. Lanjutkan?')) return;
    if (tab !== 'jadwal') J.ubah.clear();
    if (!$('tab-' + tab)) tab = 'dashboard';
    S.tab = tab;
    const nav = tab === 'profil' ? 'karyawan' : tab;
    document.querySelectorAll('.side .nav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === nav));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('hidden', p.id !== 'tab-' + tab));
    $('topTitle').textContent = JUDUL[tab] || '';
    shell.classList.remove('open');
    window.scrollTo(0, 0);
    if (tab === 'dashboard') loadDashboard();
    if (tab === 'absensi' && !S.absensiLoaded) loadAbsensi();
    if (tab === 'rekap') loadRekap();
    if (tab === 'karyawan') renderKaryawan();
    if (tab === 'laporan' && !S.laporanLoaded) loadLaporan();
    if (tab === 'konfirmasi') loadKonfirmasi();
    if (tab === 'jadwal') loadJadwal();
    if (tab === 'pengaturan') loadSettings();
  }
  document.querySelectorAll('.side .nav-item').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  document.addEventListener('click', e => { const g = e.target.closest('[data-goto]'); if (g) { e.preventDefault(); switchTab(g.dataset.goto); } });

  /* ---------- Paginasi ---------- */
  function pager(el, total, page, size, onPage, onSize) {
    const pages = Math.max(1, Math.ceil(total / size));
    page = Math.min(Math.max(1, page), pages);
    if (!total) { el.innerHTML = ''; return page; }
    const a = (page - 1) * size + 1, b = Math.min(total, page * size);
    let nums = [];
    for (let i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - page) <= 1) nums.push(i);
    nums = nums.reduce((o, n, i) => { if (i && n - nums[i - 1] > 1) o.push('…'); o.push(n); return o; }, []);
    el.innerHTML = `<span>Menampilkan ${a}–${b} dari ${total} data</span>
      <div class="pg">
        <button data-p="1" ${page === 1 ? 'disabled' : ''} aria-label="Halaman pertama">${ic('dleft')}</button>
        <button data-p="${page - 1}" ${page === 1 ? 'disabled' : ''} aria-label="Sebelumnya">${ic('left')}</button>
        ${nums.map(n => n === '…' ? '<span>…</span>' : `<button data-p="${n}" class="${n === page ? 'on' : ''}">${n}</button>`).join('')}
        <button data-p="${page + 1}" ${page === pages ? 'disabled' : ''} aria-label="Berikutnya">${ic('right')}</button>
        <button data-p="${pages}" ${page === pages ? 'disabled' : ''} aria-label="Halaman terakhir">${ic('dright')}</button>
      </div>
      ${onSize ? `<label class="toolbar">Tampilkan <select class="inp">${[10, 25, 50, 100].map(n => `<option ${n === size ? 'selected' : ''}>${n}</option>`).join('')}</select> per halaman</label>` : ''}`;
    el.querySelectorAll('[data-p]').forEach(btn => btn.onclick = () => onPage(Number(btn.dataset.p)));
    const sel = el.querySelector('select');
    if (sel) sel.onchange = () => onSize(Number(sel.value));
    return page;
  }

  /* ================= NOTIFIKASI ================= */
  async function loadNotif() {
    if (!S.token) return;
    try {
      const n = await adm('notifikasi');
      const dot = $('bellDot');
      dot.textContent = n.jumlah > 99 ? '99+' : n.jumlah;
      dot.classList.toggle('hidden', !n.jumlah);
      const kf = n.items.find(x => x.tipe === 'konfirmasi');
      setKfCnt(kf ? kf.jumlah : 0);
      $('bellPop').innerHTML = `<h4>Notifikasi</h4>` + (n.items.length ? n.items.map(x => `
        <div class="notif-item ${x.tipe}" data-n="${x.tipe}" role="button" tabindex="0">
          <span class="k-ic">${ic(x.tipe === 'konfirmasi' ? 'pin' : 'clock')}</span>
          <div><b>${U.esc(x.judul)}</b><small>${U.esc(x.detail)}</small></div>
        </div>`).join('') : '<div class="empty" style="padding:20px">Tidak ada notifikasi baru.</div>');
    } catch (e) {}
  }
  $('bellPop').addEventListener('click', e => {
    const it = e.target.closest('[data-n]');
    if (!it) return;
    $('bellPop').classList.add('hidden');
    if (it.dataset.n === 'konfirmasi') switchTab('konfirmasi');
    else { $('dTanggal').value = today(); switchTab('dashboard'); }
  });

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
      const pct = n => c.total ? Math.round(n / c.total * 100) + '% dari total' : '';
      $('dStats').innerHTML = [
        kpi('k-navy', 'users', 'Karyawan Aktif', c.total, 'hari ini'),
        kpi('k-green', 'okc', 'Hadir', c.hadir, `${c.total ? Math.round(c.hadir / c.total * 100) + '% · ' : ''}${c.pulang} sudah pulang`),
        kpi('k-amber', 'clock', 'Terlambat', c.terlambat, pct(c.terlambat)),
        kpi('k-blue', 'brief', 'Izin / Sakit / Cuti', c.tidak, pct(c.tidak)),
        kpi('k-red', 'xc', 'Alpa', c.alpa, pct(c.alpa)),
        kpi('k-gray', 'minus', 'Belum Absen', c.belum, pct(c.belum))
      ].concat(c.menunggu ? [kpi('k-violet clickable konf-link', 'pin', 'Menunggu Konfirmasi', c.menunggu, 'klik untuk proses', ' role="button" tabindex="0"')] : []).join('');
      setKfCnt(c.menunggu);

      if (!d.list.length) {
        $('dBody').innerHTML = `<tr><td colspan="7" class="empty">Belum ada karyawan aktif.${PANTAU ? '' : ' Tambahkan di menu Karyawan.'}</td></tr>`;
        return;
      }
      $('dBody').innerHTML = d.list.map(x => {
        const r = x.rec;
        return `<tr>
          <td>${who(x.nama, U.esc(x.id) + (x.jabatan ? ' · ' + U.esc(x.jabatan) : ''))}${x.shift ? `<div style="margin:4px 0 0 44px">${chip(x.shift.kode, x.shift.nama, x.shift.masuk, x.shift.pulang)}</div>` : ''}</td>
          <td class="num">${r ? U.hm(r.jamMasuk) : '—'}${r && r.telat ? `<span class="sub" style="color:var(--late)">+${U.menit(r.telat)}</span>` : ''}</td>
          <td class="num">${r ? U.hm(r.jamPulang) : '—'}</td>
          <td class="num">${r ? U.durasi(r.jamMasuk, r.jamPulang) : '—'}</td>
          <td>${!r && belumMulai(x.shift, d) ? '<span class="badge b-none">Shift belum mulai</span>' : U.badge(r && r.status)}${U.verif(r)}</td>
          <td>${r && r.ket ? U.esc(r.ket) : '<span class="muted">—</span>'}</td>
          <td class="act">${r
            ? `<button class="icon-btn sm" data-detail="${U.esc(r.id)}" title="Detail" aria-label="Detail">${ic('eye')}</button>${PANTAU ? '' : `<button class="icon-btn sm" data-edit="${U.esc(r.id)}" title="Edit" aria-label="Edit">${ic('edit')}</button>`}`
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
  $('dStats').addEventListener('click', e => { if (e.target.closest('.konf-link')) switchTab('konfirmasi'); });
  $('dStats').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest('.konf-link')) switchTab('konfirmasi'); });

  /* ================= DATA ABSENSI ================= */
  function filterAwal() {
    const t = today();
    $('aDari').value = t.slice(0, 8) + '01';
    $('aSampai').value = t;
    ['aKaryawan', 'aShift', 'aStatus', 'aLokasi'].forEach(id => { $(id).value = ''; });
    $('aCari').value = '';
  }
  $('aStatus').innerHTML = '<option value="">Semua status</option>' + STATUS.map(s => `<option>${s}</option>`).join('');
  filterAwal();

  $('aLoad').addEventListener('click', loadAbsensi);
  $('aReset').addEventListener('click', () => { filterAwal(); loadAbsensi(); });
  $('aAdd')?.addEventListener('click', () => openAbsensiForm({ tanggal: today(), status: 'Hadir' }, loadAbsensi));
  $('aXlsx').addEventListener('click', e => unduh(e, 'absensi', 'xlsx'));
  $('aPdf').addEventListener('click', e => unduh(e, 'absensi', 'pdf'));
  $('aCari').addEventListener('input', () => { S.aPage = 1; renderAbsensi(); });
  ['aShift', 'aLokasi'].forEach(id => $(id).addEventListener('change', () => { S.aPage = 1; S.absensiLoaded && renderAbsensi(); }));

  const luarArea = r => !!(r.verifMasuk || r.verifPulang);
  const lokasiJenis = r => luarArea(r) ? 'luar' : (r.lokasiMasuk || r.lokasiPulang) ? 'dalam' : 'tanpa';

  async function loadAbsensi() {
    const dari = $('aDari').value, sampai = $('aSampai').value;
    if (dari && sampai && dari > sampai) return U.toast('Tanggal awal melebihi tanggal akhir', 'err');
    $('aBody').innerHTML = '<tr><td colspan="10" class="loading-row"><span class="spinner"></span></td></tr>';
    try {
      S.absensi = await adm('absensi', { dari, sampai, karyawanId: $('aKaryawan').value, status: $('aStatus').value });
      S.aQ = { dari, sampai, kar: $('aKaryawan').selectedIndex > 0 ? $('aKaryawan').options[$('aKaryawan').selectedIndex].text : '', status: $('aStatus').value };
      S.absensiLoaded = true;
      S.aPage = 1;
      isiOpsiShift();
      renderAbsensi();
    } catch (e) {
      $('aBody').innerHTML = `<tr><td colspan="10" class="empty">${U.esc(e.message)}</td></tr>`;
    }
  }

  // Opsi filter shift: dari pengaturan (admin) atau dari data yang dimuat (pantau)
  function isiOpsiShift() {
    const cur = $('aShift').value;
    const m = new Map();
    shiftList().forEach(x => m.set(x.kode, x.nama));
    S.absensi.forEach(r => { if (r.shiftKode && !m.has(r.shiftKode)) m.set(r.shiftKode, r.shiftNama); });
    $('aShift').innerHTML = '<option value="">Semua shift</option>' + [...m].map(([k, n]) => `<option value="${U.esc(k)}">${U.esc(n)}</option>`).join('');
    $('aShift').value = m.has(cur) ? cur : '';
    $('aShift').disabled = !m.size;
  }

  function absensiTersaring() {
    const q = $('aCari').value.trim().toLowerCase(), sh = $('aShift').value, lok = $('aLokasi').value;
    return S.absensi.filter(r => (!q || (r.nama + ' ' + r.karyawanId).toLowerCase().includes(q))
      && (!sh || r.shiftKode === sh) && (!lok || lokasiJenis(r) === lok));
  }

  function lokasiSel(r) {
    const j = lokasiJenis(r);
    if (j === 'tanpa') return '<span class="muted">Tanpa lokasi</span>';
    const peta = r.lokasiMasuk ? `<a class="loc-link" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${encodeURIComponent(r.lokasiMasuk)}">Lihat peta</a>` : '';
    if (j === 'luar') return `<span class="lokv luar">${ic('alert')}Di luar area</span>${r.jarak ? `<span class="sub">${Number(r.jarak).toLocaleString('id-ID')} m · ${peta}</span>` : `<span class="sub">${peta}</span>`}`;
    return `<span class="lokv">${ic('okc')}Di area kantor</span><span class="sub">${r.jarak ? Number(r.jarak).toLocaleString('id-ID') + ' m · ' : ''}${peta}</span>`;
  }

  function renderAbsensi() {
    const all = S.absensi;
    const n = s => all.filter(r => r.status === s).length;
    const tot = all.length, hadir = all.filter(r => HADIR.includes(r.status)).length;
    const pct = v => tot ? Math.round(v / tot * 100) + '%' : '';
    $('aStats').innerHTML = [
      kpi('k-navy', 'users', 'Total Catatan', tot, 'pada periode terpilih'),
      kpi('k-green', 'okc', 'Hadir', hadir, pct(hadir)),
      kpi('k-amber', 'clock', 'Terlambat', n('Terlambat'), pct(n('Terlambat'))),
      kpi('k-blue', 'brief', 'Izin / Sakit / Cuti', n('Izin') + n('Sakit') + n('Cuti'), pct(n('Izin') + n('Sakit') + n('Cuti'))),
      kpi('k-red', 'xc', 'Alpa', n('Alpa'), pct(n('Alpa'))),
      kpi('k-violet', 'pin', 'Di Luar Area', all.filter(luarArea).length, 'dengan konfirmasi')
    ].join('');

    const list = absensiTersaring();
    if (!list.length) {
      $('aBody').innerHTML = `<tr><td colspan="10" class="empty">${all.length ? 'Tidak ada data yang cocok dengan pencarian/filter.' : 'Tidak ada data pada periode ini.'}</td></tr>`;
      $('aPager').innerHTML = '';
      return;
    }
    S.aPage = pager($('aPager'), list.length, S.aPage, S.aSize, p => { S.aPage = p; renderAbsensi(); }, s => { S.aSize = s; S.aPage = 1; renderAbsensi(); });
    const start = (S.aPage - 1) * S.aSize;
    $('aBody').innerHTML = list.slice(start, start + S.aSize).map((r, i) => `<tr>
      <td class="c muted">${start + i + 1}</td>
      <td class="num">${U.fmtTgl(r.tanggal)}</td>
      <td>${who(r.nama, U.esc(r.karyawanId))}</td>
      <td>${chip(r.shiftKode, r.shiftNama, r.shiftMasuk, r.shiftPulang) || '<span class="muted">—</span>'}</td>
      <td class="num">${U.hm(r.jamMasuk)}${r.telat ? `<span class="sub" style="color:var(--late)">+${U.menit(r.telat)}</span>` : ''}</td>
      <td class="num">${U.hm(r.jamPulang)}</td>
      <td class="num">${U.durasi(r.jamMasuk, r.jamPulang)}</td>
      <td>${U.badge(r.status)}${U.verif(r)}</td>
      <td>${lokasiSel(r)}</td>
      <td class="act"><button class="icon-btn sm" data-detail="${U.esc(r.id)}" title="Detail" aria-label="Detail">${ic('eye')}</button>${PANTAU ? '' : `<button class="icon-btn sm" data-more="${U.esc(r.id)}" title="Lainnya" aria-label="Lainnya" aria-haspopup="true">${ic('more')}</button>`}</td>
    </tr>`).join('');
  }

  $('aBody').addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    const r = S.absensi.find(x => x.id === (b.dataset.detail || b.dataset.more));
    if (!r) return;
    if (b.dataset.detail) return openDetail(r);
    if (b.dataset.more) {
      // Menu baris diletakkan di body (position fixed) agar tidak terpotong tabel yang bisa digulir
      e.stopPropagation();
      let pop = $('rowPop');
      if (!pop) { pop = document.createElement('div'); pop.id = 'rowPop'; pop.className = 'pop hidden'; pop.style.position = 'fixed'; document.body.appendChild(pop); pop.addEventListener('click', ev => { const x = ev.target.closest('button'); if (x) aksiBaris(x.dataset.act, x.dataset.id); }); }
      const buka = pop.classList.contains('hidden') || pop.dataset.id !== r.id;
      document.querySelectorAll('.pop').forEach(p => p.classList.add('hidden'));
      if (!buka) return;
      pop.dataset.id = r.id;
      pop.innerHTML = `<button data-act="edit" data-id="${U.esc(r.id)}">${ic('edit')}Edit absensi</button><button class="danger" data-act="del" data-id="${U.esc(r.id)}">${ic('trash')}Hapus</button>`;
      const rc = b.getBoundingClientRect();
      pop.classList.remove('hidden');
      pop._buka = Date.now();
      pop.style.top = Math.min(rc.bottom + 6, window.innerHeight - pop.offsetHeight - 8) + 'px';
      pop.style.left = Math.max(8, rc.right - pop.offsetWidth) + 'px';
      return;
    }
  });
  // Tutup menu baris saat halaman/tabel digulir (abaikan guliran sesaat setelah dibuka)
  window.addEventListener('scroll', () => { const p = $('rowPop'); if (p && Date.now() - (p._buka || 0) > 250) p.classList.add('hidden'); }, true);

  async function aksiBaris(act, id) {
    $('rowPop').classList.add('hidden');
    const r = S.absensi.find(x => x.id === id);
    if (!r) return;
    if (act === 'edit') return openAbsensiForm(r, loadAbsensi);
    if (act === 'del') {
      if (!confirm(`Hapus absensi ${r.nama} tanggal ${U.fmtTgl(r.tanggal)}?`)) return;
      try {
        await adm('deleteAbsensi', { id: r.id });
        U.toast('Data absensi dihapus', 'ok');
        loadAbsensi();
      } catch (err) { U.toast(err.message, 'err'); }
    }
  }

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
          <button type="submit" class="btn btn-primary">${ic('save')}Simpan</button>
        </div>
      </form>`);
    const f = $('fAbs');
    const toggleJam = () => {
      const show = HADIR.includes(f.status.value);
      f.querySelectorAll('.jam').forEach(el => el.classList.toggle('hidden', !show));
      if (!show) { f.jamMasuk.value = ''; f.jamPulang.value = ''; }
    };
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
        btn.disabled = false; btn.innerHTML = ic('save') + 'Simpan';
      }
    });
  }

  /* ---------- Detail foto & lokasi ---------- */
  const fotoCache = new Map();
  function mapLink(loc, label) {
    return loc ? `<a class="loc-link" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${encodeURIComponent(loc)}">${label}</a>` : '';
  }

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
      <div style="display:flex;gap:12px;align-items:center">${U.avatar(r.nama, 'lg')}<div><h3>${U.esc(r.nama)}</h3>
      <p class="muted" style="margin:0;font-size:13px">${U.esc(r.karyawanId)} · ${U.fmtTgl(r.tanggal)} · ${U.badge(r.status)} ${chip(r.shiftKode, r.shiftNama, r.shiftMasuk, r.shiftPulang)}</p></div></div>
      <div class="foto-grid">
        ${fotoBox('Masuk', r.jamMasuk, r.fotoMasuk, r.lokasiMasuk, r.alamatMasuk, (r.jarak ? `<br>${U.esc(r.jarak)} m dari kantor` : '') + infoLuar(r.verifMasuk, r.alasanMasuk))}
        ${fotoBox('Pulang', r.jamPulang, r.fotoPulang, r.lokasiPulang, r.alamatPulang, (r.jarakPulang ? `<br>${U.esc(r.jarakPulang)} m dari kantor` : '') + infoLuar(r.verifPulang, r.alasanPulang))}
      </div>
      ${r.ket ? `<div class="lap-note" style="margin-top:12px"><b>Keterangan:</b> ${U.esc(r.ket)}</div>` : ''}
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

  function zoom(src) {
    const z = document.createElement('div');
    z.className = 'zoom';
    z.innerHTML = `<img src="${src}" alt="">`;
    z.onclick = () => z.remove();
    document.body.appendChild(z);
  }
  document.addEventListener('click', e => {
    const img = e.target.closest('.foto-box .ph img, .konf-item .ph img');
    if (img) zoom(img.src);
  });

  /* ================= LAPORAN ABSENSI ================= */
  $('rBulan').value = today().slice(0, 7);
  $('rBulan').addEventListener('change', loadRekap);
  $('rDivisi').addEventListener('change', loadRekap);
  $('rCari').addEventListener('input', () => { S.rPage = 1; renderRekapTabel(); });
  $('rExportPop').addEventListener('click', async e => {
    const b = e.target.closest('[data-fmt]');
    if (!b) return;
    $('rExportPop').classList.add('hidden');
    if (!S.rekap) return U.toast('Data laporan belum dimuat', 'err');
    const d = S.rekap, btn = $('rExport'), html = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Membuat file…';
    try {
      await Export.rekap(d, { instansi: $('tInstansi').textContent || '', dari: d.bulan + '-01', sampai: akhirBulan(d.bulan), filter: d.divisi ? 'Divisi: ' + d.divisi : '' }, b.dataset.fmt);
    } catch (err) { U.toast(err.message || 'Gagal membuat file', 'err'); }
    finally { btn.disabled = false; btn.innerHTML = html; }
  });

  async function loadRekap() {
    const bulan = $('rBulan').value || today().slice(0, 7);
    $('rBody').innerHTML = '<tr><td colspan="11" class="loading-row"><span class="spinner"></span></td></tr>';
    try {
      const d = S.rekap = await adm('laporanAbsensi', { bulan, divisi: $('rDivisi').value });
      const cur = $('rDivisi').value;
      $('rDivisi').innerHTML = '<option value="">Semua divisi</option>' + d.divisiList.map(x => `<option>${U.esc(x)}</option>`).join('');
      $('rDivisi').value = d.divisiList.includes(cur) ? cur : '';
      renderRekap();
    } catch (e) {
      $('rBody').innerHTML = `<tr><td colspan="11" class="empty">${U.esc(e.message)}</td></tr>`;
    }
  }

  function renderRekap() {
    const d = S.rekap, c = d.ringkas;
    const pct = n => c.total ? fmtPct(Math.round(n / c.total * 1000) / 10) + ' dari catatan' : '—';
    $('rStats').innerHTML = [
      kpi('k-navy', 'users', 'Total Karyawan', d.totalKaryawan, 'karyawan aktif'),
      kpi('k-blue', 'cal', 'Hari Kerja', d.hariKerja, bulanTeks(d.bulan)),
      kpi('k-green', 'calcheck', 'Total Hadir', c.hadir, fmtPct(c.tingkat) + ' kehadiran'),
      kpi('k-amber', 'clock', 'Terlambat', c.terlambat, pct(c.terlambat)),
      kpi('k-teal', 'brief', 'Izin / Sakit / Cuti', c.izin + c.sakit + c.cuti, pct(c.izin + c.sakit + c.cuti)),
      kpi('k-red', 'calx', 'Alpa', c.alpa, pct(c.alpa))
    ].join('');
    $('rTren').innerHTML = chartTren(d.tren, d.bulan);
    $('rDonut').innerHTML = donut(c);
    $('rGauge').innerHTML = gauge(c.ketepatan, d.ringkasLalu.ketepatan);
    const baris = [
      ['okc', 'ok', 'Hadir (tepat waktu)', c.tepat], ['clock', 'late', 'Terlambat', c.terlambat], ['brief', 'info', 'Dinas Luar', c.dinas],
      ['file', 'vio', 'Izin', c.izin], ['bed', 'warn', 'Sakit', c.sakit], ['plane', 'info', 'Cuti', c.cuti], ['xc', 'bad', 'Alpa', c.alpa]
    ];
    const p = n => c.total ? fmtPct(Math.round(n / c.total * 1000) / 10) : '—';
    $('rRingkas').innerHTML = baris.map(([i, cl, l, n]) => `<tr><td><span class="lokv rk-ic ${cl}">${ic(i)}<span style="color:var(--ink)">${l}</span></span></td><td class="c num">${n}</td><td class="c num">${p(n)}</td></tr>`).join('')
      + `<tr class="tbl-foot"><td>Total</td><td class="c num">${c.total}</td><td class="c">${c.total ? '100%' : '—'}</td></tr>`;
    renderRekapTabel();
  }

  function renderRekapTabel() {
    if (!S.rekap) return;
    const q = $('rCari').value.trim().toLowerCase();
    const list = S.rekap.rekap.filter(x => !q || (x.nama + ' ' + x.id + ' ' + x.divisi).toLowerCase().includes(q));
    if (!list.length) { $('rBody').innerHTML = '<tr><td colspan="11" class="empty">Tidak ada data.</td></tr>'; $('rPager').innerHTML = ''; return; }
    S.rPage = pager($('rPager'), list.length, S.rPage, 10, p => { S.rPage = p; renderRekapTabel(); });
    const st = (S.rPage - 1) * 10;
    $('rBody').innerHTML = list.slice(st, st + 10).map((x, i) => {
      const cls = x.tingkat === null ? 'mid' : x.tingkat >= 90 ? '' : x.tingkat >= 75 ? 'mid' : 'low';
      return `<tr>
        <td class="c muted">${st + i + 1}</td><td class="num">${U.esc(x.id)}</td><td>${who(x.nama)}</td><td>${U.esc(x.divisi) || '<span class="muted">—</span>'}</td>
        <td class="c num">${x.hadir}</td><td class="c num">${x.terlambat}</td><td class="c num">${x.izin}</td><td class="c num">${x.sakit}</td>
        <td class="c num">${x.cuti}</td><td class="c num">${x.alpa}</td>
        <td class="c">${x.tingkat === null ? '<span class="muted">—</span>' : `<span class="pct ${cls}">${fmtPct(x.tingkat)}</span>`}</td></tr>`;
    }).join('');
  }

  // Grafik batang + garis tren tingkat kehadiran 12 bulan
  function chartTren(tren, bulan) {
    const W = 470, H = 240, L = 36, R = 6, T = 22, B = 26, w = (W - L - R) / tren.length;
    const y = v => T + (H - T - B) * (1 - v / 100);
    const pts = tren.map((t, i) => t.tingkat === null ? null : [L + w * i + w / 2, y(t.tingkat), t.tingkat]);
    let path = '', go = false;
    pts.forEach(p => { if (!p) { go = false; return; } path += (go ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); go = true; });
    return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tren tingkat kehadiran 12 bulan">
      <defs><linearGradient id="gBar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset="1" stop-color="#bfdbfe" stop-opacity=".7"/></linearGradient></defs>
      ${[0, 25, 50, 75, 100].map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`).join('')}
      <line x1="${L}" x2="${W - R}" y1="${y(90)}" y2="${y(90)}" stroke="var(--ok)" stroke-dasharray="5 4" stroke-width="1.4"/>
      ${tren.map((t, i) => {
        const x = L + w * i + w * .2, bw = w * .6, cur = t.bulan === bulan;
        return (t.tingkat === null ? '' : `<rect class="bar${cur ? ' cur' : ''}" x="${x.toFixed(1)}" y="${y(t.tingkat).toFixed(1)}" width="${bw.toFixed(1)}" height="${(H - B - y(t.tingkat)).toFixed(1)}" rx="4"><title>${bulanTeks(t.bulan)}: ${fmtPct(t.tingkat)} (${t.total} catatan)</title></rect>`)
          + `<text x="${(L + w * i + w / 2).toFixed(1)}" y="${H - 9}" text-anchor="middle" style="${cur ? 'fill:var(--ink);font-weight:800' : ''}">${bulanPendek(t.bulan)}</text>`;
      }).join('')}
      ${path ? `<path class="tline" d="${path}"/>` : ''}
      ${pts.map(p => p ? `<circle class="tdot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.5"/><text x="${p[0].toFixed(1)}" y="${(p[1] - 8).toFixed(1)}" text-anchor="middle" style="font-weight:700;fill:var(--ink-2);font-size:10px">${Math.round(p[2])}%</text>` : '').join('')}
      ${pts.every(p => !p) ? `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">Belum ada data</text>` : ''}
    </svg>`;
  }

  function donut(c) {
    const seg = [['Hadir', c.tepat, '#2563eb'], ['Terlambat', c.terlambat, '#f59e0b'], ['Dinas Luar', c.dinas, '#14b8a6'],
      ['Izin', c.izin, '#8b5cf6'], ['Sakit', c.sakit, '#eab308'], ['Cuti', c.cuti, '#38bdf8'], ['Alpa', c.alpa, '#ef4444']];
    const R = 15.9155, tot = c.total;
    let off = 0;
    const arcs = tot ? seg.filter(s => s[1]).map(([, n, col]) => {
      const p = n / tot * 100;
      const a = `<circle r="${R}" cx="21" cy="21" fill="none" stroke="${col}" stroke-width="6" stroke-dasharray="${p} ${100 - p}" stroke-dashoffset="${-off}"/>`;
      off += p; return a;
    }).join('') : '';
    return `<div class="donut"><svg viewBox="0 0 42 42" aria-hidden="true"><circle r="${R}" cx="21" cy="21" fill="none" stroke="var(--line)" stroke-width="6"/>${arcs}</svg>
      <div class="ctr"><b>${tot}</b><span>Total catatan</span></div></div>
      <ul class="dleg">${seg.map(([l, n, col]) => `<li><i style="background:${col}"></i><span>${l}</span><b>${n} <small>(${tot ? fmtPct(Math.round(n / tot * 1000) / 10) : '0%'})</small></b></li>`).join('')}</ul>`;
  }

  function gauge(v, lalu) {
    const val = v === null ? 0 : v;
    const a = Math.PI * (1 - val / 100), r = 80, cx = 100, cy = 95;
    const x = cx + r * Math.cos(a), y = cy - r * Math.sin(a);
    const warna = val >= 90 ? 'var(--ok)' : val >= 75 ? 'var(--late)' : 'var(--bad)';
    let delta = '<div class="delta netral"><b>—</b>Belum ada pembanding bulan lalu</div>';
    if (v !== null && lalu !== null && lalu !== undefined) {
      const dl = Math.round((v - lalu) * 10) / 10;
      delta = `<div class="delta ${dl > 0 ? '' : dl < 0 ? 'turun' : 'netral'}"><b>${dl ? ic('up') : ''}${dl > 0 ? '+' : ''}${fmtPct(dl)}</b>dibanding bulan lalu (${fmtPct(lalu)})</div>`;
    }
    return `<svg viewBox="0 0 200 110" aria-hidden="true">
        <path d="M20 95 A80 80 0 0 1 180 95" fill="none" stroke="var(--line)" stroke-width="16" stroke-linecap="round"/>
        ${val > 0 ? `<path d="M20 95 A80 80 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}" fill="none" stroke="${warna}" stroke-width="16" stroke-linecap="round"/>` : ''}
      </svg>
      <div class="g-val">${v === null ? '—' : fmtPct(v)}</div>
      <div class="g-lbl">Tepat waktu</div>
      ${delta}`;
  }

  /* ================= LAPORAN KERJA ================= */
  $('lDari').value = $('lSampai').value = today();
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

  function lapKartu(list, namaTampil) {
    const groups = {};
    list.forEach(l => { (groups[l.tanggal] = groups[l.tanggal] || []).push(l); });
    return Object.keys(groups).sort().reverse().map(tgl => `
      <div class="lap-group">
        <h3>${U.fmtTgl(tgl)} · ${groups[tgl].length} laporan</h3>
        <div class="lap-list">${groups[tgl].map(l => `
          <article class="card lap-item">
            <header>${namaTampil ? who(l.nama, U.esc(l.karyawanId)) : '<b>Laporan kerja</b>'}<small>diubah ${U.esc(l.diubah.slice(11, 16))}</small></header>
            ${Lap.view(l)}
          </article>`).join('')}</div>
      </div>`).join('');
  }

  function renderLaporan(dari, sampai) {
    const list = S.laporan;
    const nItem = list.reduce((a, l) => a + l.items.length, 0);
    const nKendala = list.reduce((a, l) => a + l.items.filter(i => i.s === 'Kendala').length, 0);
    const nLanjut = list.reduce((a, l) => a + l.items.filter(i => i.a && i.a < l.tanggal && i.s !== 'Selesai').length, 0);
    $('lInfo').textContent = `${list.length} laporan · ${nItem} pekerjaan${nKendala ? ` · ${nKendala} kendala` : ''}${nLanjut ? ` · ${nLanjut} lanjutan belum selesai` : ''} · ${U.fmtTgl(dari)}${dari !== sampai ? ' – ' + U.fmtTgl(sampai) : ''}`;
    if (dari === sampai && !$('lKaryawan').value) {
      const sudah = new Set(list.map(l => l.karyawanId));
      const belum = S.karyawan.filter(k => k.status === 'Aktif' && !sudah.has(k.id));
      $('lMissing').innerHTML = belum.length
        ? `<div class="lap-missing"><b>Belum mengisi (${belum.length}):</b> ${belum.map(k => U.esc(k.nama)).join(', ')}</div>` : '';
    }
    $('lBody').innerHTML = list.length ? lapKartu(list, true) : '<div class="card empty">Belum ada laporan kerja pada rentang ini.</div>';
  }

  /* ================= KONFIRMASI ABSEN LUAR AREA ================= */
  function setKfCnt(n) {
    const el = $('kfCnt');
    el.textContent = n || '';
    el.classList.toggle('hidden', !n);
  }
  $('kfRefresh').addEventListener('click', loadKonfirmasi);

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
            <div class="row">${who(x.r.nama, U.esc(x.r.karyawanId))}</div>
            <div class="row"><span>${x.bagian === 'masuk' ? 'Absen masuk' : 'Absen pulang'} · <b>${U.hm(x.jam)}</b></span><small>${U.fmtTgl(x.r.tanggal)}</small></div>
            <div style="color:var(--late);font-weight:700">${x.jarak ? Number(x.jarak).toLocaleString('id-ID') + ' m dari kantor' : 'Jarak tidak diketahui'}</div>
            ${x.alamat ? `<small>${U.esc(x.alamat)}</small>` : ''}
            ${x.lok ? `<div>${mapLink(x.lok, 'Buka peta')}</div>` : ''}
            <div class="konf-alasan"><b>Alasan:</b> ${U.esc(x.alasan || '—')}</div>
          </div>
          ${PANTAU ? '' : `<div class="konf-actions">
            <button class="btn btn-danger btn-sm" data-tolak="${i}">${ic('x')}Tolak</button>
            <button class="btn btn-primary btn-sm" data-setuju="${i}">${ic('check')}Setujui</button>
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
      loadNotif();
    } catch (e) {
      U.toast(e.message, 'err');
      btn && (btn.disabled = false);
    }
  }

  $('kfBody').addEventListener('click', e => {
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
    const list = isAbs ? absensiTersaring() : S.laporan;
    if (!list || !list.length) return U.toast('Tidak ada data untuk diunduh. Terapkan filter dulu.', 'err');
    const q = (isAbs ? S.aQ : S.lQ) || {};
    const lokTeks = { dalam: 'Di area kantor', luar: 'Di luar area', tanpa: 'Tanpa lokasi' };
    const filter = [q.kar ? 'Karyawan: ' + q.kar : '', q.status ? 'Status: ' + q.status : '',
      isAbs && $('aShift').value ? 'Shift: ' + $('aShift').options[$('aShift').selectedIndex].text : '',
      isAbs && $('aLokasi').value ? 'Lokasi: ' + lokTeks[$('aLokasi').value] : '',
      isAbs && $('aCari').value.trim() ? 'Cari: ' + $('aCari').value.trim() : ''].filter(Boolean).join(' · ');
    const meta = {
      instansi: $('tInstansi').textContent || '',
      dari: q.dari || list.reduce((m, x) => x.tanggal < m ? x.tanggal : m, '9999'),
      sampai: q.sampai || list.reduce((m, x) => x.tanggal > m ? x.tanggal : m, '0000'),
      filter
    };
    const btn = e.currentTarget, html = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Membuat file…';
    try {
      await (isAbs ? Export.absensi(list, meta, format) : Export.laporan(list, meta, format));
    } catch (err) {
      U.toast(err.message || 'Gagal membuat file', 'err');
    } finally {
      btn.disabled = false; btn.innerHTML = html;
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
      <td>${who(k.nama, U.esc(k.id))}</td>
      <td>${(s => chip(s.kode, s.nama, s.masuk, s.pulang))(sh.find(x => x.kode === k.shift) || sh[0])}</td>
      ${d.tanggal.map(t => {
        const v = efektif(k, t);
        return `<td class="jd"><select class="j-sel s-${v}${v !== k.shift ? ' ov' : ''}" data-k="${U.esc(k.id)}" data-t="${t}" aria-label="Shift ${U.esc(k.nama)} ${t}">
          ${sh.map(x => `<option value="${x.kode}" ${x.kode === v ? 'selected' : ''}>${U.esc(x.nama)}</option>`).join('')}</select></td>`;
      }).join('')}
    </tr>`).join('');
    infoJadwal();
  }

  function infoJadwal() {
    const n = J.ubah.size;
    $('jSave').disabled = !n;
    const nOv = J.data ? J.data.override.length : 0;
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
      await admPost('simpanJadwal', { items });
      U.toast(`Jadwal disimpan (${items.length} perubahan)`, 'ok');
      await loadJadwal();
    } catch (e) {
      U.toast(e.message, 'err');
    } finally { btn.innerHTML = ic('save') + 'Simpan Jadwal'; infoJadwal(); }
  }
  window.addEventListener('beforeunload', e => { if (J.ubah.size) { e.preventDefault(); e.returnValue = ''; } });

  /* ================= KARYAWAN ================= */
  async function loadKaryawan(silent) {
    try {
      S.karyawan = await adm('karyawan');
      const opsi = '<option value="">Semua karyawan</option>' + S.karyawan.map(k => `<option value="${U.esc(k.id)}">${U.esc(k.nama)} · ${U.esc(k.id)}</option>`).join('');
      ['aKaryawan', 'lKaryawan'].forEach(id => { const v = $(id).value; $(id).innerHTML = opsi; $(id).value = v; });
      if (S.tab === 'karyawan') renderKaryawan();
      if (S.tab === 'profil' && S.profilId) renderProfil();
      return true;
    } catch (e) { if (!silent) U.toast(e.message, 'err'); return false; }
  }

  $('kCari')?.addEventListener('input', renderKaryawan);
  $('kAdd')?.addEventListener('click', () => openKaryawanForm(null));

  function renderKaryawan() {
    if (PANTAU) return;
    const q = $('kCari').value.trim().toLowerCase();
    const list = S.karyawan.filter(k => !q || [k.id, k.nama, k.jabatan, k.divisi].join(' ').toLowerCase().includes(q));
    const aktif = S.karyawan.filter(k => k.status === 'Aktif').length;
    $('kInfo').textContent = `${S.karyawan.length} karyawan · ${aktif} aktif`;
    $('kBody').innerHTML = list.length ? list.map(k => `<tr>
      <td><a href="#" data-profil="${U.esc(k.id)}" style="text-decoration:none">${who(k.nama, U.esc(k.email || k.hp || ''))}</a></td>
      <td class="num"><b>${U.esc(k.id)}</b></td>
      <td>${U.esc(k.jabatan) || '<span class="muted">—</span>'}</td>
      <td>${U.esc(k.divisi) || '<span class="muted">—</span>'}</td>
      <td>${shiftOn() ? (s => chip(s.kode, s.nama, s.masuk, s.pulang))(shiftCari(k.shift || 'S1')) : '<span class="muted">—</span>'}</td>
      <td>${k.status === 'Aktif' ? '<span class="badge b-ok">Aktif</span>' : '<span class="badge b-none">Nonaktif</span>'}</td>
      <td class="act"><button class="icon-btn sm" data-profil="${U.esc(k.id)}" title="Lihat profil" aria-label="Lihat profil">${ic('eye')}</button><button class="icon-btn sm" data-edit="${U.esc(k.id)}" title="Edit" aria-label="Edit">${ic('edit')}</button><button class="icon-btn sm" data-del="${U.esc(k.id)}" title="Hapus" aria-label="Hapus" style="color:var(--bad)">${ic('trash')}</button></td>
    </tr>`).join('') : `<tr><td colspan="7" class="empty">${S.karyawan.length ? 'Tidak ada yang cocok.' : 'Belum ada karyawan. Klik “Tambah Karyawan”.'}</td></tr>`;
  }

  $('kBody')?.addEventListener('click', async e => {
    const b = e.target.closest('[data-profil], button');
    if (!b) return;
    e.preventDefault();
    if (b.dataset.profil) return bukaProfil(b.dataset.profil);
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

  // Ubah gambar menjadi JPEG persegi ≤ 512 px
  function kecilkanFoto(file) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(img.naturalWidth, img.naturalHeight), n = Math.min(512, s);
        const c = document.createElement('canvas'); c.width = c.height = n;
        c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, n, n);
        URL.revokeObjectURL(img.src);
        res(c.toDataURL('image/jpeg', .85));
      };
      img.onerror = () => rej(new Error('File bukan gambar yang didukung'));
      img.src = URL.createObjectURL(file);
    });
  }

  function openKaryawanForm(k) {
    const edit = !!k;
    k = k || { status: 'Aktif' };
    const pmin = Number((S.settings && S.settings.pin_min) || 4);
    const v = x => U.esc(k[x] || '');
    openModal(`
      <h3>${edit ? 'Edit Profil Karyawan' : 'Tambah Karyawan'}</h3>
      <p class="muted" style="margin:0;font-size:13px">${edit ? U.esc(k.nama) + ' · ' + U.esc(k.id) : 'Kolom bertanda * wajib diisi.'}</p>
      <form id="fKar">
        ${edit ? `<div style="display:flex;gap:14px;align-items:center;margin-top:14px">
          <div id="fFoto">${U.avatar(k.nama, 'lg')}</div>
          <div class="toolbar"><label class="btn btn-ghost btn-sm" style="cursor:pointer">${ic('camera')}Ganti foto<input type="file" accept="image/*" id="fFotoIn" hidden></label>
          ${k.foto ? `<button type="button" class="btn btn-danger btn-sm" id="fFotoDel">${ic('trash')}Hapus foto</button>` : ''}</div></div>` : ''}
        <div class="form-grid">
          <div><label class="lbl">ID karyawan</label><input name="kid" class="inp" value="${v('id')}" ${edit ? 'disabled' : ''} placeholder="Otomatis jika kosong" maxlength="20"></div>
          <div><label class="lbl">Status</label><select name="status" class="inp"><option ${k.status === 'Aktif' ? 'selected' : ''}>Aktif</option><option ${k.status === 'Nonaktif' ? 'selected' : ''}>Nonaktif</option></select></div>
          <div class="full"><label class="lbl">Nama lengkap *</label><input name="nama" class="inp" value="${v('nama')}" required maxlength="80"></div>
          <div><label class="lbl">Jabatan</label><input name="jabatan" class="inp" value="${v('jabatan')}" maxlength="60"></div>
          <div><label class="lbl">Divisi</label><input name="divisi" class="inp" value="${v('divisi')}" maxlength="60" list="dlDivisi"></div>
          <datalist id="dlDivisi">${[...new Set(S.karyawan.map(x => x.divisi).filter(Boolean))].map(d => `<option value="${U.esc(d)}">`).join('')}</datalist>
          <div><label class="lbl">Tanggal bergabung</label><input name="tanggalMasuk" type="date" class="inp" value="${v('tanggalMasuk')}"></div>
          ${shiftOn() ? `<div><label class="lbl">Shift default</label><select name="shift" class="inp">${shiftList().map(x => `<option value="${x.kode}" ${x.kode === (k.shift || 'S1') ? 'selected' : ''}>${U.esc(x.nama)} (${x.masuk}–${x.pulang})</option>`).join('')}</select></div>` : '<div></div>'}
          <div><label class="lbl">NIK (KTP)</label><input name="nik" class="inp" value="${v('nik')}" maxlength="20" inputmode="numeric"></div>
          <div><label class="lbl">Jenis kelamin</label><select name="jk" class="inp"><option value="">—</option>${['Laki-laki', 'Perempuan'].map(x => `<option ${k.jk === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          <div><label class="lbl">Tempat lahir</label><input name="tempatLahir" class="inp" value="${v('tempatLahir')}" maxlength="60"></div>
          <div><label class="lbl">Tanggal lahir</label><input name="tanggalLahir" type="date" class="inp" value="${v('tanggalLahir')}"></div>
          <div><label class="lbl">Email</label><input name="email" type="email" class="inp" value="${v('email')}" maxlength="100"></div>
          <div><label class="lbl">No. HP</label><input name="hp" type="tel" class="inp" value="${v('hp')}" maxlength="20"></div>
          <div class="full"><label class="lbl">Alamat</label><textarea name="alamat" class="inp" maxlength="300" rows="2">${v('alamat')}</textarea></div>
          <div class="full"><label class="lbl">Kontak darurat</label><input name="kontakDarurat" class="inp" value="${v('kontakDarurat')}" maxlength="100" placeholder="Nama (hubungan) · nomor"></div>
          ${edit ? '' : `<div class="full"><label class="lbl">PIN absen *</label>
            <div class="toolbar" style="flex-wrap:nowrap"><input name="pin" class="inp pin" inputmode="numeric" maxlength="6" required placeholder="${pmin}–6 digit angka"><button type="button" class="btn btn-ghost" id="pinAcak">Acak</button></div>
            <div class="hint">Berikan PIN ini kepada karyawan. PIN disimpan terenkripsi (hash) dan tidak bisa dilihat lagi.</div></div>`}
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-close>Batal</button>
          <button type="submit" class="btn btn-primary">${ic('save')}Simpan</button>
        </div>
      </form>`);
    $('modal').classList.add('wide');
    const f = $('fKar');
    if (f.pin) {
      f.pin.addEventListener('input', () => { f.pin.value = f.pin.value.replace(/\D/g, ''); });
      $('pinAcak').onclick = () => { f.pin.value = String(Math.floor(10 ** (pmin - 1) + Math.random() * 9 * 10 ** (pmin - 1))); };
    }
    if (edit) {
      if (k.foto) fotoProfil(k).then(src => { const el = $('fFoto'); if (src && el) el.innerHTML = `<img src="${src}" class="u-foto" style="width:56px;height:56px" alt="">`; });
      $('fFotoIn').addEventListener('change', async ev => {
        const file = ev.target.files[0];
        if (!file) return;
        const el = $('fFoto'); el.innerHTML = '<span class="spinner"></span>';
        try {
          const data = await kecilkanFoto(file);
          const r = await admPost('fotoProfil', { id: k.id, foto: data });
          profilFoto.set(k.id, { file: r.foto, src: data });
          el.innerHTML = `<img src="${data}" class="u-foto" style="width:56px;height:56px" alt="">`;
          U.toast('Foto profil diperbarui', 'ok');
          loadKaryawan(true);
        } catch (err) { U.toast(err.message, 'err'); el.innerHTML = U.avatar(k.nama, 'lg'); }
      });
      $('fFotoDel')?.addEventListener('click', async ev => {
        if (!confirm('Hapus foto profil?')) return;
        ev.currentTarget.disabled = true;
        try {
          await admPost('fotoProfil', { id: k.id, hapus: 'ya' });
          profilFoto.delete(k.id);
          $('fFoto').innerHTML = U.avatar(k.nama, 'lg');
          ev.currentTarget.remove();
          U.toast('Foto profil dihapus', 'ok');
          loadKaryawan(true);
        } catch (err) { U.toast(err.message, 'err'); ev.currentTarget.disabled = false; }
      });
    }
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const pin = f.pin ? f.pin.value.trim() : '';
      if (f.pin && !new RegExp(`^\\d{${pmin},6}$`).test(pin)) return U.toast(`PIN harus ${pmin}–6 digit angka`, 'err');
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
      const data = { mode: edit ? 'edit' : 'baru', id: edit ? k.id : f.kid.value.trim(), status: f.status.value, pin };
      ['nama', 'jabatan', 'divisi', 'tanggalMasuk', 'nik', 'jk', 'tempatLahir', 'tanggalLahir', 'email', 'hp', 'alamat', 'kontakDarurat']
        .forEach(n => { data[n] = f[n].value.trim(); });
      if (f.shift) data.shift = f.shift.value;
      try {
        const res = await admPost('saveKaryawan', data);
        closeModal();
        U.toast(edit ? 'Data karyawan diperbarui' : `Karyawan ditambahkan dengan ID ${res.id} · PIN ${pin}`, 'ok');
        await loadKaryawan();
      } catch (err) {
        U.toast(err.message, 'err');
        btn.disabled = false; btn.innerHTML = ic('save') + 'Simpan';
      }
    });
  }

  function openPinForm(k) {
    const pmin = Number((S.settings && S.settings.pin_min) || 4);
    openModal(`
      <h3>Ubah PIN Absen</h3>
      <p class="muted" style="margin:0;font-size:13px">${U.esc(k.nama)} · ${U.esc(k.id)}</p>
      <form id="fPin">
        <label class="lbl">PIN baru</label>
        <div class="toolbar" style="flex-wrap:nowrap"><input name="pin" class="inp pin" inputmode="numeric" maxlength="6" required placeholder="${pmin}–6 digit angka"><button type="button" class="btn btn-ghost" id="pinAcak2">Acak</button></div>
        <div class="hint">Berikan PIN baru ini kepada karyawan. Sesi login karyawan di perangkat lain tetap berlaku sampai keluar.</div>
        <div class="form-actions"><button type="button" class="btn btn-ghost" data-close>Batal</button><button type="submit" class="btn btn-primary">${ic('lock')}Simpan PIN</button></div>
      </form>`);
    const f = $('fPin');
    f.pin.addEventListener('input', () => { f.pin.value = f.pin.value.replace(/\D/g, ''); });
    $('pinAcak2').onclick = () => { f.pin.value = String(Math.floor(10 ** (pmin - 1) + Math.random() * 9 * 10 ** (pmin - 1))); };
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const pin = f.pin.value.trim();
      if (!new RegExp(`^\\d{${pmin},6}$`).test(pin)) return U.toast(`PIN harus ${pmin}–6 digit angka`, 'err');
      const btn = f.querySelector('[type=submit]'); btn.disabled = true;
      try {
        await admPost('saveKaryawan', { mode: 'edit', id: k.id, nama: k.nama, jabatan: k.jabatan, divisi: k.divisi, status: k.status, shift: k.shift || undefined, pin });
        closeModal();
        U.toast(`PIN ${k.nama} diganti · PIN baru ${pin}`, 'ok');
      } catch (err) { U.toast(err.message, 'err'); btn.disabled = false; }
    });
  }

  /* ================= PROFIL KARYAWAN ================= */
  const profilFoto = new Map(); // id → { file, src }
  async function fotoProfil(k) {
    if (!k.foto) return null;
    const c = profilFoto.get(k.id);
    if (c && c.file === k.foto) return c.src;
    try {
      const r = await adm('fotoProfilGet', { id: k.id });
      profilFoto.set(k.id, { file: k.foto, src: r.data });
      return r.data;
    } catch (e) { return null; }
  }

  function bukaProfil(id) {
    S.profilId = id;
    S.pTab = 'profil';
    S.pBulan = today().slice(0, 7);
    document.querySelectorAll('[data-ptab]').forEach(b => b.classList.toggle('on', b.dataset.ptab === 'profil'));
    switchTab('profil');
    renderProfil();
  }
  document.querySelectorAll('[data-ptab]').forEach(b => b.addEventListener('click', () => {
    S.pTab = b.dataset.ptab;
    document.querySelectorAll('[data-ptab]').forEach(x => x.classList.toggle('on', x === b));
    renderProfilBody();
  }));
  $('pEdit')?.addEventListener('click', () => { const k = S.karyawan.find(x => x.id === S.profilId); k && openKaryawanForm(k); });
  $('pPin')?.addEventListener('click', () => { const k = S.karyawan.find(x => x.id === S.profilId); k && openPinForm(k); });

  const umur = iso => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number), t = today().split('-').map(Number);
    return t[0] - y - ((t[1] < m || (t[1] === m && t[2] < d)) ? 1 : 0);
  };
  const lamaKerja = iso => {
    if (!iso) return '';
    const [y, m] = iso.split('-').map(Number), t = today().split('-').map(Number);
    const bln = (t[0] - y) * 12 + (t[1] - m);
    if (bln < 0) return '';
    return [Math.floor(bln / 12) ? Math.floor(bln / 12) + ' tahun' : '', bln % 12 ? bln % 12 + ' bulan' : ''].filter(Boolean).join(' ') || 'kurang dari 1 bulan';
  };
  const baris = (l, v) => `<div><span>${l}</span><b>${v || '<span class="muted" style="font-weight:400">—</span>'}</b></div>`;

  function renderProfil() {
    const k = S.karyawan.find(x => x.id === S.profilId);
    if (!k) { $('pHero').innerHTML = '<div class="empty" style="color:#fff">Karyawan tidak ditemukan.</div>'; $('pBody').innerHTML = ''; return; }
    const sh = shiftOn() ? shiftCari(k.shift || 'S1') : null;
    $('pHero').innerHTML = `
      <div class="h-foto" id="pFoto">${U.esc(U.inisial(k.nama))}</div>
      <div style="min-width:0">
        <h2>${U.esc(k.nama)}</h2>
        <div class="h-chips"><span>ID: ${U.esc(k.id)}</span><span class="${k.status === 'Aktif' ? 'akt' : 'non'}">${U.esc(k.status)}</span>${sh ? `<span style="background:rgba(255,255,255,.18)">${U.esc(sh.nama)} ${sh.masuk}–${sh.pulang}</span>` : ''}</div>
        <div class="h-meta">
          <span>${ic('brief')}${U.esc(k.jabatan || 'Jabatan belum diisi')}</span>
          <span>${ic('building')}${U.esc(k.divisi || 'Divisi belum diisi')}</span>
          ${k.tanggalMasuk ? `<span>${ic('cal')}Bergabung ${U.fmtTgl(k.tanggalMasuk)} · ${lamaKerja(k.tanggalMasuk)}</span>` : ''}
        </div>
      </div>`;
    fotoProfil(k).then(src => { if (src && S.profilId === k.id && $('pFoto')) $('pFoto').outerHTML = `<img class="h-foto" id="pFoto" src="${src}" alt="Foto ${U.esc(k.nama)}">`; });
    renderProfilBody();
  }

  function bulanSelect() {
    const opts = [];
    const [y, m] = today().split('-').map(Number);
    for (let i = 0; i < 12; i++) { const d = new Date(Date.UTC(y, m - 1 - i, 1)); const b = d.toISOString().slice(0, 7); opts.push(`<option value="${b}" ${b === S.pBulan ? 'selected' : ''}>${bulanTeks(b)}</option>`); }
    return `<select class="inp" id="pBulan" style="width:auto">${opts.join('')}</select>`;
  }

  function renderProfilBody() {
    const k = S.karyawan.find(x => x.id === S.profilId);
    if (!k) return;
    if (S.pTab === 'profil') {
      $('pBody').innerHTML = `
        <div class="info-grid">
          <div class="panel"><div class="panel-head"><h2>${ic('user')}Informasi Pribadi</h2></div><div class="info-list">
            ${baris('Nama lengkap', U.esc(k.nama))}${baris('NIK', U.esc(k.nik))}
            ${baris('Tempat, tgl lahir', [U.esc(k.tempatLahir), k.tanggalLahir ? U.fmtTgl(k.tanggalLahir) : ''].filter(Boolean).join(', '))}
            ${baris('Usia', k.tanggalLahir ? umur(k.tanggalLahir) + ' tahun' : '')}${baris('Jenis kelamin', U.esc(k.jk))}
          </div></div>
          <div class="panel"><div class="panel-head"><h2>${ic('brief')}Informasi Pekerjaan</h2></div><div class="info-list">
            ${baris('ID karyawan', U.esc(k.id))}${baris('Jabatan', U.esc(k.jabatan))}${baris('Divisi', U.esc(k.divisi))}
            ${baris('Tanggal bergabung', k.tanggalMasuk ? U.fmtTgl(k.tanggalMasuk) : '')}${baris('Masa kerja', lamaKerja(k.tanggalMasuk))}
            ${baris('Status', k.status === 'Aktif' ? '<span class="badge b-ok">Aktif</span>' : '<span class="badge b-none">Nonaktif</span>')}
          </div></div>
          <div class="panel"><div class="panel-head"><h2>${ic('phone')}Kontak</h2></div><div class="info-list">
            ${baris('Email', k.email ? `<a href="mailto:${U.esc(k.email)}">${U.esc(k.email)}</a>` : '')}
            ${baris('No. HP', k.hp ? `<a href="tel:${U.esc(k.hp.replace(/[^+\d]/g, ''))}">${U.esc(k.hp)}</a>` : '')}
            ${baris('Alamat', U.esc(k.alamat))}${baris('Kontak darurat', U.esc(k.kontakDarurat))}
          </div></div>
        </div>
        <div class="panel" style="margin-top:16px">
          <div class="panel-head"><h2>${ic('chart')}Ringkasan Absensi</h2>${bulanSelect()}</div>
          <div id="pRingkas"><div class="loading-row"><span class="spinner"></span></div></div>
        </div>`;
    } else {
      $('pBody').innerHTML = `<div class="panel"><div class="panel-head"><h2>${ic(S.pTab === 'absensi' ? 'cal' : 'file')}${S.pTab === 'absensi' ? 'Riwayat Absensi' : 'Laporan Kerja'}</h2>${bulanSelect()}</div><div id="pIsi"><div class="loading-row"><span class="spinner"></span></div></div></div>`;
    }
    $('pBulan').addEventListener('change', e => { S.pBulan = e.target.value; renderProfilBody(); });
    muatProfilData(k);
  }

  async function muatProfilData(k) {
    const b = S.pBulan, dari = b + '-01', sampai = akhirBulan(b), tab = S.pTab;
    const masih = () => S.profilId === k.id && S.pTab === tab && S.pBulan === b;
    try {
      if (tab === 'kerja') {
        const l = await adm('laporan', { dari, sampai, karyawanId: k.id });
        if (masih()) $('pIsi').innerHTML = l.length ? lapKartu(l, false) : '<div class="empty">Belum ada laporan kerja pada bulan ini.</div>';
        return;
      }
      const list = (await adm('absensi', { dari, sampai, karyawanId: k.id })).sort((x, y) => x.tanggal.localeCompare(y.tanggal));
      if (!masih()) return;
      S.pAbs = list;
      if (tab === 'absensi') {
        $('pIsi').innerHTML = list.length ? `<div class="table-scroll"><table><thead><tr><th>Tanggal</th><th>Shift</th><th>Masuk</th><th>Pulang</th><th>Durasi</th><th>Status</th><th>Lokasi</th><th></th></tr></thead><tbody>
          ${list.slice().reverse().map(r => `<tr><td class="num">${U.fmtTgl(r.tanggal)}</td><td>${chip(r.shiftKode, r.shiftNama, r.shiftMasuk, r.shiftPulang) || '<span class="muted">—</span>'}</td>
            <td class="num">${U.hm(r.jamMasuk)}${r.telat ? `<span class="sub" style="color:var(--late)">+${U.menit(r.telat)}</span>` : ''}</td><td class="num">${U.hm(r.jamPulang)}</td>
            <td class="num">${U.durasi(r.jamMasuk, r.jamPulang)}</td><td>${U.badge(r.status)}${U.verif(r)}</td><td>${lokasiSel(r)}</td>
            <td class="act"><button class="icon-btn sm" data-pd="${U.esc(r.id)}" aria-label="Detail">${ic('eye')}</button></td></tr>`).join('')}
          </tbody></table></div>` : '<div class="empty">Belum ada catatan absensi pada bulan ini.</div>';
        return;
      }
      const n = s => list.filter(r => r.status === s).length;
      const hadir = list.filter(r => HADIR.includes(r.status)).length;
      const tepat = n('Hadir'), telat = n('Terlambat');
      $('pRingkas').innerHTML = `
        <div class="mini-kpis">
          <div class="mk-ok">${ic('calcheck')}<div><span>Hadir</span><b>${hadir} hari</b></div></div>
          <div class="mk-late">${ic('clock')}<div><span>Terlambat</span><b>${telat} hari</b></div></div>
          <div class="mk-info">${ic('brief')}<div><span>Izin / Cuti</span><b>${n('Izin') + n('Cuti')} hari</b></div></div>
          <div class="mk-vio">${ic('bed')}<div><span>Sakit</span><b>${n('Sakit')} hari</b></div></div>
          <div class="mk-bad">${ic('calx')}<div><span>Alpa</span><b>${n('Alpa')} hari</b></div></div>
        </div>
        <div class="muted" style="font-size:13px;margin-bottom:8px">Tingkat kehadiran ${list.length ? fmtPct(Math.round(hadir / list.length * 1000) / 10) : '—'} · ketepatan waktu ${tepat + telat ? fmtPct(Math.round(tepat / (tepat + telat) * 1000) / 10) : '—'} · durasi kerja per hari:</div>
        ${chartHarian(list, b)}
        <div class="legend"><span><i style="background:#3b82f6"></i>Tepat waktu</span><span><i style="background:#f59e0b"></i>Terlambat</span><span><i style="background:#14b8a6"></i>Dinas luar</span><span><i style="background:#cbd5e1"></i>Izin/Sakit/Cuti</span><span><i style="background:#ef4444"></i>Alpa</span></div>`;
    } catch (e) {
      const el = $('pRingkas') || $('pIsi');
      if (el && masih()) el.innerHTML = `<div class="empty">${U.esc(e.message)}</div>`;
    }
  }
  $('pBody')?.addEventListener('click', e => {
    const b = e.target.closest('[data-pd]');
    const r = b && (S.pAbs || []).find(x => x.id === b.dataset.pd);
    if (r) openDetail(r);
  });

  // Batang per tanggal: tinggi = durasi kerja (jam), warna = status
  function chartHarian(list, bulan) {
    const n = Number(akhirBulan(bulan).slice(8)), W = 900, H = 200, L = 30, B = 22, T = 10, w = (W - L) / n;
    const m = {}; list.forEach(r => { m[Number(r.tanggal.slice(8))] = r; });
    const warna = { Hadir: '#3b82f6', Terlambat: '#f59e0b', 'Dinas Luar': '#14b8a6', Izin: '#cbd5e1', Sakit: '#cbd5e1', Cuti: '#cbd5e1', Alpa: '#ef4444' };
    const y = j => T + (H - T - B) * (1 - Math.min(j, 12) / 12);
    let bars = '';
    for (let d = 1; d <= n; d++) {
      const r = m[d], x = L + w * (d - 1);
      if (r) {
        const mn = U.toMin(r.jamMasuk), mp = U.toMin(r.jamPulang);
        const jam = HADIR.includes(r.status) ? (mn !== null && mp !== null ? ((mp >= mn ? mp - mn : mp + 1440 - mn) / 60) : 2) : 12;
        const top = HADIR.includes(r.status) ? y(jam) : y(1.2);
        bars += `<rect x="${(x + w * .18).toFixed(1)}" y="${top.toFixed(1)}" width="${(w * .64).toFixed(1)}" height="${(H - B - top).toFixed(1)}" rx="2.5" fill="${warna[r.status] || '#cbd5e1'}"><title>${U.fmtTgl(r.tanggal)} · ${r.status}${r.jamMasuk ? ' · ' + U.hm(r.jamMasuk) + '–' + U.hm(r.jamPulang) : ''}</title></rect>`;
      }
      if (d === 1 || d % 5 === 0) bars += `<text x="${(x + w / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${d}</text>`;
    }
    return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik absensi harian">
      ${[0, 4, 8, 12].map(j => `<line class="grid" x1="${L}" x2="${W}" y1="${y(j)}" y2="${y(j)}"/><text x="${L - 4}" y="${y(j) + 4}" text-anchor="end">${j}j</text>`).join('')}${bars}</svg>`;
  }

  /* ================= PENGATURAN ================= */
  async function ensureSettings() {
    if (!S.settings) { try { S.settings = await adm('settings'); } catch (e) {} }
    return S.settings;
  }

  const DEF = { nama_instansi: '', jam_masuk: '08:00', jam_pulang: '17:00', toleransi_menit: '15', toleransi_pulang: '0', radius_meter: '0', akurasi_maks: '100',
    wajib_foto: 'ya', wajib_laporan: 'tidak', laporan_edit_hari: '3', luar_radius: 'konfirmasi', pin_min: '4', kualitas_foto: 'standar', tema: 'terang',
    shift_aktif: 'tidak', shifts: [{ nama: 'Pagi', masuk: '08:00', pulang: '16:00', tol: 15 }, { nama: 'Siang', masuk: '15:00', pulang: '23:00', tol: 15 }] };

  function isiForm(s) {
    $('s_nama').value = s.nama_instansi;
    $('s_masuk').value = s.jam_masuk;
    $('s_pulang').value = s.jam_pulang;
    $('s_tol').value = s.toleransi_menit;
    $('s_tolp').value = s.toleransi_pulang || 0;
    $('s_lat').value = s.kantor_lat || '';
    $('s_lng').value = s.kantor_lng || '';
    $('s_rad').value = Number(s.radius_meter) > 0 ? s.radius_meter : 100;
    $('s_geo').checked = Number(s.radius_meter) > 0;
    $('s_foto').checked = s.wajib_foto !== 'tidak';
    $('s_acc').value = s.akurasi_maks;
    $('s_lap').checked = s.wajib_laporan === 'ya';
    $('s_laphari').value = s.laporan_edit_hari;
    $('s_luar').value = s.luar_radius === 'tolak' ? 'tolak' : 'konfirmasi';
    $('s_shiftOn').value = s.shift_aktif === 'ya' ? 'ya' : 'tidak';
    $('s_pinmin').value = String(s.pin_min || 4);
    document.querySelectorAll('[name=s_kual]').forEach(r => { r.checked = r.value === (s.kualitas_foto === 'tinggi' ? 'tinggi' : 'standar'); });
    document.querySelectorAll('[name=s_tema]').forEach(r => { r.checked = r.value === (s.tema || 'terang'); });
    (s.shifts || []).forEach((x, i) => {
      $(`sh${i + 1}_nama`).value = x.nama; $(`sh${i + 1}_masuk`).value = x.masuk;
      $(`sh${i + 1}_pulang`).value = x.pulang; $(`sh${i + 1}_tol`).value = x.tol;
    });
    modeJam(); modeGeo(); kantorTeks();
  }

  async function loadSettings() {
    try {
      const s = S.settings = await adm('settings');
      isiForm(s);
      $('s_pw').value = $('s_pw2').value = '';
      renderPantauStatus(s);
    } catch (e) { U.toast(e.message, 'err'); }
  }

  $('sReset')?.addEventListener('click', () => {
    if (!confirm('Kembalikan pengaturan ke nilai bawaan? Nama perusahaan, lokasi kantor dan password tidak diubah. Perubahan baru tersimpan setelah klik Simpan Perubahan.')) return;
    isiForm({ ...DEF, nama_instansi: $('s_nama').value, kantor_lat: $('s_lat').value, kantor_lng: $('s_lng').value });
    $('s_geo').checked = false; modeGeo();
    U.toast('Nilai bawaan diisi. Klik Simpan Perubahan untuk menerapkan.', '');
  });

  function modeJam() {
    const on = $('s_shiftOn').value === 'ya';
    $('jamShift').classList.toggle('hidden', !on);
    $('jamUmum').classList.toggle('hidden', on);
  }
  function modeGeo() { $('geoOn').classList.toggle('hidden', !$('s_geo').checked); }
  function kantorTeks() {
    const lat = $('s_lat').value.trim(), lng = $('s_lng').value.trim();
    $('kantorBox').classList.toggle('kosong', !(lat && lng));
    $('kantorTxt').innerHTML = lat && lng
      ? `${U.esc(lat)}, ${U.esc(lng)} · <a class="loc-link" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${encodeURIComponent(lat + ',' + lng)}">Lihat peta</a>`
      : 'Belum diatur — klik Ubah Lokasi';
  }
  $('s_shiftOn')?.addEventListener('change', modeJam);
  $('s_geo')?.addEventListener('change', () => { modeGeo(); if ($('s_geo').checked && !($('s_lat').value && $('s_lng').value)) $('kantorForm').classList.remove('hidden'); });
  $('kantorEdit')?.addEventListener('click', () => $('kantorForm').classList.toggle('hidden'));
  ['s_lat', 's_lng'].forEach(id => $(id)?.addEventListener('input', kantorTeks));
  document.querySelectorAll('[name=s_tema]').forEach(r => r.addEventListener('change', () => Tema.set(r.value)));
  document.querySelectorAll('.set-nav .nav-item').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    document.querySelectorAll('.set-nav .nav-item').forEach(x => x.classList.toggle('active', x === a));
    const t = document.querySelector(a.getAttribute('href'));
    if (t) window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - 84, behavior: 'smooth' });
  }));

  function renderPantauStatus(s) {
    const el = $('pantauStatus');
    if (!el) return;
    el.className = 'badge ' + (s.pantau_aktif ? 'b-ok' : 'b-none');
    el.textContent = s.pantau_aktif ? 'Aktif' : 'Belum aktif';
    $('s_ppw').value = $('s_ppw2').value = '';
    $('s_ppw').placeholder = s.pantau_aktif ? 'Kosongkan jika tidak diganti' : 'Isi untuk mengaktifkan';
    $('s_pnon').checked = false;
    $('s_pnon').disabled = !s.pantau_aktif;
  }

  $('sMyLoc')?.addEventListener('click', () => {
    if (!navigator.geolocation) return U.toast('Perangkat tidak mendukung lokasi', 'err');
    const b = $('sMyLoc'), html = b.innerHTML; b.disabled = true; b.textContent = 'Mendeteksi…';
    navigator.geolocation.getCurrentPosition(p => {
      $('s_lat').value = p.coords.latitude.toFixed(6);
      $('s_lng').value = p.coords.longitude.toFixed(6);
      kantorTeks();
      U.toast(`Lokasi diisi (akurasi ±${Math.round(p.coords.accuracy)} m). Klik Simpan Perubahan.`, 'ok');
      b.disabled = false; b.innerHTML = html;
    }, err => {
      U.toast(err.code === 1 ? 'Izin lokasi ditolak' : 'Gagal mendapatkan lokasi', 'err');
      b.disabled = false; b.innerHTML = html;
    }, { enableHighAccuracy: true, timeout: 15000 });
  });

  $('sForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const pw = $('s_pw').value;
    if (pw && pw !== $('s_pw2').value) return U.toast('Ulangi password tidak sama', 'err');
    const ppw = $('s_ppw').value, pnon = $('s_pnon').checked;
    if (ppw && ppw !== $('s_ppw2').value) return U.toast('Ulangi password Panel Pantau tidak sama', 'err');
    const geo = $('s_geo').checked;
    if (geo && !($('s_lat').value.trim() && $('s_lng').value.trim())) { $('kantorForm').classList.remove('hidden'); return U.toast('Isi koordinat lokasi kantor atau matikan geofencing', 'err'); }
    if (pnon && !confirm('Nonaktifkan Panel Pantau? Semua yang sedang masuk akan keluar.')) return;
    const btn = $('sSave'), html = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Menyimpan…';
    const pilih = n => (document.querySelector(`[name=${n}]:checked`) || {}).value;
    try {
      const s = S.settings = await adm('saveSettings', {
        nama_instansi: $('s_nama').value.trim(),
        jam_masuk: $('s_masuk').value, jam_pulang: $('s_pulang').value,
        toleransi_menit: $('s_tol').value, toleransi_pulang: $('s_tolp').value,
        radius_meter: geo ? $('s_rad').value : '0',
        kantor_lat: $('s_lat').value.trim(), kantor_lng: $('s_lng').value.trim(),
        wajib_foto: $('s_foto').checked ? 'ya' : 'tidak', akurasi_maks: $('s_acc').value,
        wajib_laporan: $('s_lap').checked ? 'ya' : 'tidak', laporan_edit_hari: $('s_laphari').value,
        luar_radius: $('s_luar').value,
        pin_min: $('s_pinmin').value, kualitas_foto: pilih('s_kual') || 'standar', tema: pilih('s_tema') || 'terang',
        shift_aktif: $('s_shiftOn').value,
        shifts: JSON.stringify([1, 2].map(i => ({ nama: $(`sh${i}_nama`).value.trim(), masuk: $(`sh${i}_masuk`).value,
          pulang: $(`sh${i}_pulang`).value, tol: $(`sh${i}_tol`).value }))),
        password_baru: pw,
        pantau_password_baru: pnon ? '' : ppw,
        pantau_nonaktif: pnon ? 'ya' : ''
      });
      isiForm(s);
      renderPantauStatus(s);
      Tema.set(s.tema);
      U.session.set(KEY + '_instansi', s.nama_instansi);
      $('tInstansi').textContent = s.nama_instansi;
      $('s_pw').value = $('s_pw2').value = '';
      U.toast('Pengaturan disimpan' + (pw ? ' · password admin diganti' : '') + (ppw && !pnon ? ' · password Panel Pantau diset' : '') + (pnon ? ' · Panel Pantau dinonaktifkan' : ''), 'ok');
    } catch (err) {
      U.toast(err.message, 'err');
    } finally {
      btn.disabled = false; btn.innerHTML = html;
    }
  });

  /* ================= MODAL ================= */
  function openModal(html) {
    $('modal').classList.remove('wide');
    $('modal').innerHTML = html;
    $('modalWrap').classList.remove('hidden');
    const first = $('modal').querySelector('input:not([disabled]):not([type=file]), select:not([disabled])');
    first && setTimeout(() => first.focus(), 30);
  }
  function closeModal() { $('modalWrap').classList.add('hidden'); $('modal').innerHTML = ''; $('modal').classList.remove('wide'); }
  $('modalWrap').addEventListener('click', e => {
    if (e.target.id === 'modalWrap' || e.target.closest('[data-close]')) closeModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('modalWrap').classList.contains('hidden')) closeModal();
    document.querySelectorAll('.pop').forEach(p => p.classList.add('hidden'));
    shell.classList.remove('open');
  });

  /* ================= INIT ================= */
  if (S.token) showApp(); else showLogin();
})();
