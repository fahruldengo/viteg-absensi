/**
 * SISTEM ABSENSI — Backend Google Apps Script
 * ------------------------------------------------------------
 * 1. Buat Google Spreadsheet baru → Ekstensi → Apps Script.
 * 2. Tempel seluruh file ini ke Code.gs, simpan.
 * 3. Pilih fungsi `setup` → Jalankan (sekali saja, izinkan akses).
 * 4. Terapkan → Deployment baru → Jenis: Aplikasi web
 *      Jalankan sebagai : Saya
 *      Yang memiliki akses: Siapa saja
 * 5. Salin URL /exec ke config.js (API_URL).
 *
 * Password admin awal: admin123  (segera ganti di menu Pengaturan)
 * Endpoint memakai GET; absen dengan foto memakai POST text/plain
 * (simple request, tetap tanpa CORS preflight).
 *
 * UPDATE dari versi tanpa foto: tempel ulang file ini, jalankan `setup`
 * sekali lagi (izinkan akses Google Drive & Maps), lalu deploy Versi baru.
 */

const TZ = 'Asia/Makassar'; // WITA. Samakan dengan TIMEZONE di config.js

const SH = { K: 'Karyawan', A: 'Absensi', P: 'Pengaturan', L: 'Laporan', J: 'Jadwal' };

const HEAD = {
  Karyawan:   ['ID', 'Nama', 'Jabatan', 'Divisi', 'PIN_Hash', 'Status', 'Dibuat', 'Shift',
               'NIK', 'TempatLahir', 'TanggalLahir', 'JenisKelamin', 'Alamat', 'Email', 'HP', 'KontakDarurat', 'TanggalMasuk', 'FotoProfil'],
  Absensi:    ['ID', 'Tanggal', 'KaryawanID', 'Nama', 'JamMasuk', 'JamPulang', 'Status',
               'TelatMenit', 'LokasiMasuk', 'LokasiPulang', 'JarakMasuk', 'Keterangan', 'Diubah',
               'FotoMasuk', 'FotoPulang', 'AlamatMasuk', 'AlamatPulang',
               'JarakPulang', 'AlasanMasuk', 'AlasanPulang', 'VerifMasuk', 'VerifPulang', 'VerifCatatan', 'VerifOleh',
               'ShiftKode', 'ShiftNama', 'ShiftMasuk', 'ShiftPulang'],
  Pengaturan: ['Key', 'Value'],
  Laporan:    ['ID', 'Tanggal', 'KaryawanID', 'Nama', 'Item', 'Catatan', 'Dibuat', 'Diubah'],
  Jadwal:     ['Tanggal', 'KaryawanID', 'Shift', 'Diubah'] // pengecualian shift per tanggal (rotasi)
};

const DEF = {
  nama_instansi: 'Nama Instansi',
  jam_masuk: '08:00',
  jam_pulang: '17:00',
  toleransi_menit: '15',
  kantor_lat: '',
  kantor_lng: '',
  radius_meter: '0',   // 0 = tanpa batas lokasi
  wajib_foto: 'ya',    // ya | tidak
  akurasi_maks: '100', // meter; 0 = tidak dicek
  wajib_laporan: 'tidak',   // ya = laporan kerja wajib saat absen pulang
  laporan_edit_hari: '3',   // karyawan bisa isi/ubah laporan hari ini + 2 hari sebelumnya
  luar_radius: 'konfirmasi', // konfirmasi = boleh absen di luar radius dgn alasan, menunggu persetujuan admin; tolak = ditolak
  toleransi_pulang: '0',     // menit sebelum jam pulang yang masih dianggap tidak pulang awal
  pin_min: '4',              // panjang PIN minimal (4–6 digit)
  kualitas_foto: 'standar',  // standar (±720p) | tinggi (±1080p)
  tema: 'terang',            // terang | gelap | otomatis
  shift_aktif: 'tidak',      // ya = jam kerja per shift (S1/S2), tidak = jam_masuk/jam_pulang di atas
  shifts: '[{"kode":"S1","nama":"Pagi","masuk":"08:00","pulang":"16:00","tol":15},{"kode":"S2","nama":"Siang","masuk":"15:00","pulang":"23:00","tol":15}]'
};

const LAPORAN_STATUS = ['Selesai', 'Proses', 'Kendala'];
const LAPORAN_MAX_ITEM = 30;
const LAPORAN_BAWAAN_HARI = 14; // cari laporan terakhir maksimal 14 hari ke belakang

const FOTO_MAX_BYTES = 1500000; // batas ukuran foto (base64) per absen

const STATUS = ['Hadir', 'Terlambat', 'Dinas Luar', 'Izin', 'Sakit', 'Cuti', 'Alpa'];
const STATUS_HADIR = ['Hadir', 'Terlambat', 'Dinas Luar'];

/* ================= SETUP ================= */

function setup() {
  Object.keys(HEAD).forEach(n => rows_(n)); // buat sheet / upgrade header kolom baru
  const st = rows_(SH.P);
  Object.keys(DEF).forEach(k => {
    if (!st.find(r => r.Key === k)) setSetting_(k, DEF[k]);
  });
  if (!st.find(r => r.Key === 'admin_password_hash')) {
    setSetting_('admin_password_hash', hash_('admin123'));
  }
  folderFoto_(); // buat folder foto & minta izin Drive
  try { Maps.newGeocoder(); } catch (e) {} // minta izin Maps
  return 'Setup selesai';
}

/* ================= ROUTER ================= */

const PUBLIC = {
  info: info_,
  status: status_,
  absen: absen_,
  login: login_,
  loginPantau: loginPantau_,
  loginKaryawan: loginKaryawan_,
  bawaanAbsen: bawaanAbsen_
};

// Endpoint karyawan (token login karyawan)
const EMP = {
  saya: saya_,
  beranda: beranda_,
  fotoProfilSaya: fotoProfilSaya_,
  fotoSaya: fotoSaya_,
  gantiPin: gantiPin_,
  laporanSaya: laporanSaya_,
  simpanLaporan: simpanLaporan_,
  logoutKaryawan: logoutKaryawan_
};

const ADMIN = {
  logout: logout_,
  dashboard: dashboard_,
  karyawan: listKaryawan_,
  saveKaryawan: saveKaryawan_,
  deleteKaryawan: deleteKaryawan_,
  absensi: listAbsensi_,
  saveAbsensi: saveAbsensi_,
  deleteAbsensi: deleteAbsensi_,
  foto: foto_,
  laporan: listLaporan_,
  menunggu: menunggu_,
  verifikasi: verifikasi_,
  jadwal: jadwal_,
  simpanJadwal: simpanJadwal_,
  laporanAbsensi: laporanAbsensi_,
  notifikasi: notifikasi_,
  fotoProfil: fotoProfil_,
  fotoProfilGet: fotoProfilGet_,
  settings: getSettings_,
  saveSettings: saveSettings_
};

function doGet(e) {
  const p = (e && e.parameter) || {};
  let out;
  try {
    out = { ok: true, data: route_(p) };
  } catch (err) {
    out = { ok: false, error: (err && err.message) || String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let out;
  try {
    const p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = { ok: true, data: route_(p) };
  } catch (err) {
    out = { ok: false, error: (err && err.message) || String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function route_(p) {
  const a = p.action;
  if (PUBLIC[a]) return PUBLIC[a](p);
  if (ADMIN[a]) { auth_(p.token, a); return ADMIN[a](p); }
  if (EMP[a]) return EMP[a](p, empAuth_(p.token));
  throw new Error('Aksi tidak dikenal: ' + a);
}

/* ================= PUBLIK ================= */

function info_() {
  const st = settings_();
  return {
    nama_instansi: st.nama_instansi,
    jam_masuk: st.jam_masuk,
    jam_pulang: st.jam_pulang,
    toleransi_menit: Number(st.toleransi_menit) || 0,
    radius_meter: Number(st.radius_meter) || 0,
    kantor_lat: st.kantor_lat,
    kantor_lng: st.kantor_lng,
    wajib_foto: st.wajib_foto === 'ya',
    akurasi_maks: Number(st.akurasi_maks) || 0,
    wajib_laporan: st.wajib_laporan === 'ya',
    luar_radius: st.luar_radius === 'tolak' ? 'tolak' : 'konfirmasi',
    tema: st.tema || 'terang',
    foto_maks: st.kualitas_foto === 'tinggi' ? 1920 : 1280,
    pin_min: pinMin_(st),
    shift_aktif: shiftAktif_(st),
    shifts: shiftAktif_(st) ? daftarShift_(st) : [],
    server_ms: Date.now(),
    tanggal: today_(),
    karyawan: rows_(SH.K)
      .filter(k => k.Status === 'Aktif')
      .map(k => ({ id: k.ID, nama: k.Nama, jabatan: k.Jabatan }))
      .sort((a, b) => a.nama.localeCompare(b.nama))
  };
}

function status_(p) {
  const st = settings_();
  const k = rows_(SH.K).find(r => r.ID === p.id);
  if (!k) return { rec: null, shift: null };
  const aktif = recAktif_(k, st, nowTime_());
  const rec = aktif.rec;
  const sh = rec && rec.ShiftMasuk ? shiftRec_(rec, st) : aktif.shift;
  const out = { tanggal: aktif.tgl, shift: { nama: sh.nama, masuk: sh.masuk, pulang: sh.pulang, tol: sh.tol }, rec: null };
  if (!rec) return out;
  const lap = getLaporan_(rec.Tanggal, p.id);
  // Halaman absen bersifat publik: hanya kirim yang dibutuhkan (tanpa alamat, koordinat, foto, alasan)
  out.rec = {
    jamMasuk: rec.JamMasuk, jamPulang: rec.JamPulang, status: rec.Status,
    verifMasuk: rec.VerifMasuk || '', verifPulang: rec.VerifPulang || '',
    laporanCount: lap ? lap.items.length : 0
  };
  return out;
}

// Karyawan pemanggil: dari sesi login (token) atau ID + PIN
function karyawanAbsen_(p) {
  if (p.token) {
    const kid = empAuth_(p.token);
    const k = rows_(SH.K).find(r => r.ID === kid && r.Status === 'Aktif');
    if (!k) throw new Error('SESI_HABIS');
    return k;
  }
  const k = rows_(SH.K).find(r => r.ID === p.id && r.Status === 'Aktif');
  if (!k) throw new Error('Karyawan tidak ditemukan atau nonaktif');
  checkPin_('k_' + k.ID, p.pin, k.PIN_Hash);
  return k;
}

function absen_(p) {
  return withLock_(() => {
    const k = karyawanAbsen_(p);

    if (p.tipe !== 'masuk' && p.tipe !== 'pulang') throw new Error('Tipe absen tidak valid');

    const st = settings_();
    const jam = nowTime_();
    // Tanggal catatan mengikuti shift: shift lintas tengah malam yang dimulai kemarin tetap tercatat kemarin
    const aktif = recAktif_(k, st, jam, p.tipe);
    const tgl = aktif.tgl;
    const lat = parseFloat(p.lat), lng = parseFloat(p.lng), acc = parseFloat(p.acc);
    const hasLoc = isFinite(lat) && isFinite(lng);
    const rad = Number(st.radius_meter) || 0;
    const accMax = Number(st.akurasi_maks) || 0;
    let jarak = '';

    const foto = String(p.foto || '');
    if (foto) {
      if (foto.indexOf('data:image/jpeg;base64,') !== 0) throw new Error('Format foto tidak valid');
      if (foto.length > FOTO_MAX_BYTES) throw new Error('Ukuran foto terlalu besar');
    } else if (st.wajib_foto === 'ya') {
      throw new Error('Foto lokasi wajib diambil sebelum absen');
    }

    if (hasLoc && st.kantor_lat && st.kantor_lng) {
      jarak = Math.round(dist_(lat, lng, Number(st.kantor_lat), Number(st.kantor_lng)));
    }
    // Di luar radius / GPS tidak akurat → ditolak, atau diajukan dgn alasan untuk dikonfirmasi admin
    let luar = '';
    const alasan = String(p.alasan || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (rad > 0 && st.kantor_lat && st.kantor_lng) {
      if (!hasLoc) throw new Error('Lokasi wajib diaktifkan untuk absen');
      if (jarak > rad) luar = 'Anda berada di luar area kantor (' + jarak + ' m, maksimal ' + rad + ' m)';
      else if (accMax > 0 && isFinite(acc) && acc > accMax) luar = 'Akurasi GPS terlalu rendah (±' + Math.round(acc) + ' m, maks ' + accMax + ' m)';
    }
    if (luar) {
      if (st.luar_radius === 'tolak') throw new Error(luar + '. Pindah ke area kantor / area terbuka lalu coba lagi.');
      if (alasan.length < 5) throw new Error('LUAR_RADIUS: ' + luar + '. Tulis alasan agar absen dapat dikonfirmasi admin.');
      if (!foto) throw new Error('LUAR_RADIUS: Foto lokasi wajib untuk absen di luar area kantor.');
    }
    const lok = hasLoc ? lat.toFixed(6) + ',' + lng.toFixed(6) : '';
    const rec = aktif.rec;

    if (p.tipe === 'masuk') {
      if (rec && rec.VerifMasuk === 'Ditolak') throw new Error('Absen masuk Anda hari ini ditolak admin' + (rec.VerifCatatan ? ' (' + rec.VerifCatatan + ')' : '') + '. Hari ini tercatat ' + rec.Status + '. Hubungi admin.');
      if (rec && rec.JamMasuk) throw new Error('Anda sudah absen masuk hari ini pukul ' + rec.JamMasuk.slice(0, 5));
      if (rec && !STATUS_HADIR.includes(rec.Status)) throw new Error('Hari ini Anda tercatat ' + rec.Status + '. Hubungi admin.');
      const fotoId = foto ? simpanFoto_(foto, tgl, k, 'masuk', jam) : '';
      const sh = aktif.shift;
      const telat = telat_(jam, sh);
      const terlambat = telat > sh.tol;
      const obj = {
        ID: rec ? rec.ID : newId_(),
        Tanggal: tgl, KaryawanID: k.ID, Nama: k.Nama,
        JamMasuk: jam, JamPulang: '',
        Status: terlambat ? 'Terlambat' : 'Hadir',
        TelatMenit: String(terlambat ? telat : 0),
        LokasiMasuk: lok, LokasiPulang: '', JarakMasuk: String(jarak),
        Keterangan: rec ? rec.Keterangan : '',
        Diubah: stamp_(),
        FotoMasuk: fotoId, FotoPulang: '',
        AlamatMasuk: hasLoc ? alamat_(lat, lng) : '', AlamatPulang: '',
        JarakPulang: '', AlasanMasuk: luar ? alasan : '', AlasanPulang: '',
        VerifMasuk: luar ? 'Menunggu' : '', VerifPulang: '', VerifCatatan: '', VerifOleh: '',
        ShiftKode: sh.kode, ShiftNama: sh.nama, ShiftMasuk: sh.masuk, ShiftPulang: sh.pulang
      };
      writeObj_(SH.A, obj, rec ? rec._row : null);
      return { tipe: 'masuk', nama: k.Nama, jam: jam, status: obj.Status, telat: Number(obj.TelatMenit), menunggu: !!luar, jarak: jarak,
               shift: sh.nama, tanggal: tgl };
    }

    // pulang
    if (!rec || !rec.JamMasuk) throw new Error('Anda belum absen masuk hari ini');
    const shR = shiftRec_(rec, st);
    if (rec.JamPulang) throw new Error('Anda sudah absen pulang pukul ' + rec.JamPulang.slice(0, 5));
    const itemBaru = cleanItems_(p.laporan, tgl);
    const lapAda = getLaporan_(tgl, k.ID);
    if (st.wajib_laporan === 'ya' && !itemBaru.length && !(lapAda && lapAda.items.length)) {
      throw new Error('Isi laporan kerja hari ini sebelum absen pulang');
    }
    rec.JamPulang = jam;
    rec.LokasiPulang = lok;
    rec.FotoPulang = foto ? simpanFoto_(foto, tgl, k, 'pulang', jam) : '';
    rec.AlamatPulang = hasLoc ? alamat_(lat, lng) : '';
    rec.JarakPulang = String(jarak);
    rec.AlasanPulang = luar ? alasan : '';
    rec.VerifPulang = luar ? 'Menunggu' : '';
    rec.Diubah = stamp_();
    writeObj_(SH.A, rec, rec._row);
    if (itemBaru.length) {
      const gabung = mergeItems_(lapAda ? lapAda.items : [], itemBaru);
      saveLaporan_(tgl, k, gabung, lapAda ? lapAda.catatan : '', lapAda);
    }
    return {
      tipe: 'pulang', nama: k.Nama, jam: jam, status: rec.Status,
      awal: pulangAwal_(rec.JamMasuk, jam, shR, st.toleransi_pulang),
      durasi: durasi_(rec.JamMasuk, jam),
      laporan: itemBaru.length,
      menunggu: !!luar, jarak: jarak
    };
  });
}

function login_(p) {
  const st = settings_();
  checkPin_('admin', p.password, st.admin_password_hash);
  const token = Utilities.getUuid();
  CacheService.getScriptCache().put('tok_' + token, '1', 21600); // 6 jam
  return { token: token, nama_instansi: st.nama_instansi };
}

// Panel Pantau: hanya lihat kehadiran & laporan kerja
const PANTAU_BOLEH = ['logout', 'dashboard', 'absensi', 'laporan', 'foto', 'karyawan', 'menunggu', 'laporanAbsensi', 'notifikasi'];

function loginPantau_(p) {
  const st = settings_();
  if (!st.pantau_password_hash) throw new Error('Panel Pantau belum diaktifkan oleh admin');
  checkPin_('pantau', p.password, st.pantau_password_hash);
  const token = Utilities.getUuid();
  // sesi terikat ke password saat ini: ganti/nonaktifkan password → sesi lama gugur
  CacheService.getScriptCache().put('tok_' + token, 'v:' + st.pantau_password_hash.slice(0, 12), 21600);
  return { token: token, nama_instansi: st.nama_instansi, peran: 'pantau' };
}

/* ================= KARYAWAN (PERFORMA SAYA) ================= */

function loginKaryawan_(p) {
  const id = String(p.id || '').trim().toUpperCase();
  const k = rows_(SH.K).find(r => r.ID.toUpperCase() === id && r.Status === 'Aktif');
  if (!k) throw new Error('ID karyawan tidak ditemukan atau nonaktif');
  checkPin_('k_' + k.ID, p.pin, k.PIN_Hash);
  const token = Utilities.getUuid();
  CacheService.getScriptCache().put('emp_' + token, k.ID, 21600); // 6 jam
  return { token: token, karyawan: pubK_(k), nama_instansi: settings_().nama_instansi };
}

function empAuth_(token) {
  const c = CacheService.getScriptCache();
  const id = token && c.get('emp_' + token);
  if (!id) throw new Error('SESI_HABIS');
  c.put('emp_' + token, id, 21600);
  return id;
}

function logoutKaryawan_(p) {
  CacheService.getScriptCache().remove('emp_' + p.token);
  return true;
}

function saya_(p, kid) {
  const k = rows_(SH.K).find(r => r.ID === kid);
  if (!k || k.Status !== 'Aktif') throw new Error('SESI_HABIS');
  const st = settings_();
  const bulan = /^\d{4}-\d{2}$/.test(p.bulan || '') ? p.bulan : today_().slice(0, 7);
  const semua = rows_(SH.A).filter(a => a.KaryawanID === kid);

  // Tren 6 bulan terakhir (sampai bulan dipilih)
  const tren = [];
  let y = Number(bulan.slice(0, 4)), m = Number(bulan.slice(5, 7));
  for (let i = 0; i < 6; i++) {
    const key = y + '-' + ('0' + m).slice(-2);
    const r = ringkas_(semua.filter(a => a.Tanggal.slice(0, 7) === key), st);
    tren.unshift({ bulan: key, hadir: r.hadir, terlambat: r.terlambat, tidakHadir: r.izin + r.sakit + r.cuti + r.alpa });
    m--; if (m === 0) { m = 12; y--; }
  }

  const list = semua.filter(a => a.Tanggal.slice(0, 7) === bulan)
    .sort((a, b) => b.Tanggal.localeCompare(a.Tanggal));
  return {
    karyawan: pubK_(k),
    bulan: bulan,
    hari_ini: today_(),
    jam_masuk: shiftUntuk_(k, today_(), st).masuk,
    jam_pulang: shiftUntuk_(k, today_(), st).pulang,
    toleransi_menit: shiftUntuk_(k, today_(), st).tol,
    shift_aktif: shiftAktif_(st),
    jadwal: jadwalKaryawan_(k, today_(), 7, st),
    ringkas: ringkas_(list, st),
    tren: tren,
    riwayat: list.map(pubAbs_),
    laporan: laporanBulan_(kid, bulan),
    laporan_edit_hari: Number(st.laporan_edit_hari) || 0,
    pertama: semua.reduce((min, a) => (!min || a.Tanggal < min) ? a.Tanggal : min, '')
  };
}

function ringkas_(list, st) {
  const r = { total: list.length, hadir: 0, tepat: 0, terlambat: 0, totalTelat: 0, dinas: 0,
              izin: 0, sakit: 0, cuti: 0, alpa: 0, pulangAwal: 0, lupaPulang: 0,
              rataMasuk: '', rataPulang: '', rataDurasi: 0 };
  let sm = 0, nm = 0, sp = 0, np = 0, sd = 0, nd = 0;
  const today = today_();
  list.forEach(a => {
    if (STATUS_HADIR.includes(a.Status)) {
      r.hadir++;
      if (a.Status === 'Terlambat') { r.terlambat++; r.totalTelat += Number(a.TelatMenit) || 0; }
      else if (a.Status === 'Dinas Luar') r.dinas++;
      else r.tepat++;
      if (a.JamMasuk) { sm += toMin_(a.JamMasuk); nm++; }
      if (a.JamPulang) {
        sp += toMin_(a.JamPulang); np++;
        if (a.JamMasuk && pulangAwal_(a.JamMasuk, a.JamPulang, shiftRec_(a, st), st.toleransi_pulang)) r.pulangAwal++;
        if (a.JamMasuk) { sd += durasi_(a.JamMasuk, a.JamPulang); nd++; }
      } else if (a.JamMasuk && a.Tanggal < today) r.lupaPulang++;
    }
    else if (a.Status === 'Izin') r.izin++;
    else if (a.Status === 'Sakit') r.sakit++;
    else if (a.Status === 'Cuti') r.cuti++;
    else if (a.Status === 'Alpa') r.alpa++;
  });
  const hm = n => ('0' + Math.floor(n / 60)).slice(-2) + ':' + ('0' + Math.round(n % 60)).slice(-2);
  if (nm) r.rataMasuk = hm(Math.round(sm / nm));
  if (np) r.rataPulang = hm(Math.round(sp / np));
  if (nd) r.rataDurasi = Math.round(sd / nd);
  const dasar = r.tepat + r.terlambat;
  r.persenTepat = dasar ? Math.round(r.tepat / dasar * 100) : null;
  return r;
}

function fotoSaya_(p, kid) {
  const id = String(p.id || '');
  const ada = id && rows_(SH.A).some(a => a.KaryawanID === kid && (a.FotoMasuk === id || a.FotoPulang === id));
  if (!ada) throw new Error('Foto tidak ditemukan');
  const f = DriveApp.getFileById(id);
  return { data: 'data:image/jpeg;base64,' + Utilities.base64Encode(f.getBlob().getBytes()) };
}

function gantiPin_(p, kid) {
  return withLock_(() => {
    const k = rows_(SH.K).find(r => r.ID === kid);
    if (!k) throw new Error('SESI_HABIS');
    checkPin_('k_' + k.ID, p.pinLama, k.PIN_Hash);
    const min = pinMin_(settings_());
    if (!new RegExp('^\\d{' + min + ',6}$').test(p.pinBaru || '')) throw new Error('PIN baru harus ' + min + '–6 digit angka');
    if (p.pinBaru === p.pinLama) throw new Error('PIN baru harus berbeda dari PIN lama');
    k.PIN_Hash = hash_(p.pinBaru);
    writeObj_(SH.K, k, k._row);
    return true;
  });
}

/* ================= LAPORAN KERJA ================= */

// Item laporan: { i: id tetap, t: teks, s: status, a: tanggal mulai pekerjaan (untuk pekerjaan lanjutan) }
function cleanItems_(raw, tgl) {
  let arr = raw;
  if (typeof raw === 'string') { try { arr = JSON.parse(raw || '[]'); } catch (e) { throw new Error('Format laporan tidak valid'); } }
  if (!Array.isArray(arr)) return [];
  return arr.map(it => ({
    t: String((it && it.t) || '').replace(/\s+/g, ' ').trim().slice(0, 300),
    s: LAPORAN_STATUS.indexOf(it && it.s) >= 0 ? it.s : 'Selesai',
    a: (it && validDate_(it.a) && (!tgl || it.a <= tgl)) ? it.a : (tgl || ''),
    i: (it && /^[a-z0-9]{4,12}$/.test(it.i || '')) ? it.i : newItemId_()
  })).filter(it => it.t).slice(0, LAPORAN_MAX_ITEM);
}

function newItemId_() { return Math.random().toString(36).slice(2, 10).padEnd(8, '0'); }

// Sama bila id sama, atau (untuk data lama tanpa id) teksnya sama
function samaItem_(x, y) {
  if (x.i && y.i) return x.i === y.i;
  return itemKey_(x.t) === itemKey_(y.t);
}

const itemKey_ = t => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();

// Gabung tanpa duplikat: teks sama → status diperbarui, tanggal mulai tetap yang paling awal
function mergeItems_(lama, baru) {
  const out = lama.map(it => Object.assign({}, it));
  baru.forEach(it => {
    const ada = out.find(x => samaItem_(x, it) || itemKey_(x.t) === itemKey_(it.t));
    if (ada) {
      ada.s = it.s;
      ada.t = it.t;
      if (!ada.i) ada.i = it.i;
      if (it.a && (!ada.a || it.a < ada.a)) ada.a = it.a;
    } else out.push(it);
  });
  return out.slice(0, LAPORAN_MAX_ITEM);
}

// Pekerjaan belum selesai (Proses/Kendala) dari laporan terakhir sebelum tgl
function bawaan_(kid, tgl, kecuali) {
  const t = tgl.split('-').map(Number);
  const batas = new Date(Date.UTC(t[0], t[1] - 1, t[2] - LAPORAN_BAWAAN_HARI)).toISOString().slice(0, 10);
  const prev = rows_(SH.L)
    .filter(r => r.KaryawanID === kid && r.Tanggal < tgl && r.Tanggal >= batas)
    .sort((a, b) => b.Tanggal.localeCompare(a.Tanggal))[0];
  if (!prev) return { dari: '', items: [] };
  const lap = parseLap_(prev);
  const sudah = kecuali || [];
  const items = lap.items
    .filter(it => it.s !== 'Selesai' && !sudah.some(x => samaItem_(x, it) || itemKey_(x.t) === itemKey_(it.t)))
    .map(it => ({ i: it.i || '', t: it.t, s: it.s, a: it.a || lap.tanggal }));
  return { dari: lap.tanggal, items: items };
}

function bawaanAbsen_(p) {
  const k = karyawanAbsen_(p);
  const tgl = today_();
  const ada = getLaporan_(tgl, k.ID);
  return bawaan_(k.ID, tgl, ada ? ada.items : []);
}

function parseLap_(r) {
  let items = [];
  try { items = JSON.parse(r.Item || '[]'); } catch (e) {}
  return { id: r.ID, tanggal: r.Tanggal, karyawanId: r.KaryawanID, nama: r.Nama,
           items: items, catatan: r.Catatan, dibuat: r.Dibuat, diubah: r.Diubah, _row: r._row };
}

function getLaporan_(tgl, kid) {
  const r = rows_(SH.L).find(x => x.Tanggal === tgl && x.KaryawanID === kid);
  return r ? parseLap_(r) : null;
}

function saveLaporan_(tgl, k, items, catatan, ada) {
  const obj = {
    ID: ada ? ada.id : 'L' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase(),
    Tanggal: tgl, KaryawanID: k.ID, Nama: k.Nama,
    Item: JSON.stringify(items), Catatan: String(catatan || '').trim().slice(0, 1000),
    Dibuat: ada ? ada.dibuat : stamp_(), Diubah: stamp_()
  };
  writeObj_(SH.L, obj, ada ? ada._row : null);
  return pubLap_(parseLap_(obj));
}

function pubLap_(l) {
  return { id: l.id, tanggal: l.tanggal, karyawanId: l.karyawanId, nama: l.nama,
           items: l.items, catatan: l.catatan, diubah: l.diubah };
}

function batasLaporan_() {
  const n = Math.max(1, Number(settings_().laporan_edit_hari) || 1);
  const t = today_().split('-').map(Number);
  return new Date(Date.UTC(t[0], t[1] - 1, t[2] - (n - 1))).toISOString().slice(0, 10);
}

function laporanBulan_(kid, bulan) {
  const o = {};
  rows_(SH.L).filter(r => r.KaryawanID === kid && r.Tanggal.slice(0, 7) === bulan)
    .forEach(r => { o[r.Tanggal] = pubLap_(parseLap_(r)); });
  return o;
}

function laporanSaya_(p, kid) {
  const tgl = validDate_(p.tanggal) ? p.tanggal : today_();
  const lap = getLaporan_(tgl, kid);
  return { tanggal: tgl, laporan: lap ? pubLap_(lap) : null,
           bawaan: bawaan_(kid, tgl, lap ? lap.items : []),
           bisaEdit: tgl <= today_() && tgl >= batasLaporan_(), batas: batasLaporan_() };
}

function simpanLaporan_(p, kid) {
  return withLock_(() => {
    const k = rows_(SH.K).find(r => r.ID === kid && r.Status === 'Aktif');
    if (!k) throw new Error('SESI_HABIS');
    const tgl = p.tanggal;
    if (!validDate_(tgl)) throw new Error('Tanggal tidak valid');
    if (tgl > today_()) throw new Error('Tidak bisa mengisi laporan untuk tanggal mendatang');
    if (tgl < batasLaporan_()) throw new Error('Laporan tanggal ini sudah dikunci (batas ' + (Number(settings_().laporan_edit_hari) || 1) + ' hari)');
    const items = cleanItems_(p.items, tgl);
    const catatan = String(p.catatan || '').trim();
    const ada = getLaporan_(tgl, kid);
    if (!items.length && !catatan) {
      if (ada) sheet_(SH.L).deleteRow(ada._row);
      return null;
    }
    return saveLaporan_(tgl, k, items, catatan, ada);
  });
}

function listLaporan_(p) {
  const dari = validDate_(p.dari) ? p.dari : '0000-00-00';
  const sampai = validDate_(p.sampai) ? p.sampai : '9999-99-99';
  let r = rows_(SH.L).filter(x => x.Tanggal >= dari && x.Tanggal <= sampai);
  if (p.karyawanId) r = r.filter(x => x.KaryawanID === p.karyawanId);
  r.sort((a, b) => b.Tanggal.localeCompare(a.Tanggal) || a.Nama.localeCompare(b.Nama));
  return r.map(x => pubLap_(parseLap_(x)));
}

/* ================= ADMIN ================= */

function logout_(p) {
  CacheService.getScriptCache().remove('tok_' + p.token);
  return true;
}

function dashboard_(p) {
  const tgl = validDate_(p.tanggal) ? p.tanggal : today_();
  const ks = rows_(SH.K).filter(k => k.Status === 'Aktif');
  const map = {};
  rows_(SH.A).filter(a => a.Tanggal === tgl).forEach(a => { map[a.KaryawanID] = a; });
  const st = settings_();
  const jd = jadwalMap_(tgl, tgl);

  const c = { total: ks.length, hadir: 0, terlambat: 0, pulang: 0, tidak: 0, alpa: 0, belum: 0,
              menunggu: rows_(SH.A).filter(isMenunggu_).length };
  const list = ks.map(k => {
    const a = map[k.ID];
    const rec = a ? pubAbs_(a) : null;
    if (!rec) c.belum++;
    else if (STATUS_HADIR.includes(rec.status)) {
      c.hadir++;
      if (rec.status === 'Terlambat') c.terlambat++;
      if (rec.jamPulang) c.pulang++;
    } else if (rec.status === 'Alpa') c.alpa++;
    else c.tidak++;
    const sh = a && a.ShiftMasuk ? shiftRec_(a, st) : shiftUntuk_(k, tgl, st, jd);
    return { id: k.ID, nama: k.Nama, jabatan: k.Jabatan, divisi: k.Divisi, rec: rec,
             shift: shiftAktif_(st) ? { kode: sh.kode, nama: sh.nama, masuk: sh.masuk, pulang: sh.pulang } : null };
  }).sort((a, b) => ((a.shift && a.shift.kode) || '').localeCompare((b.shift && b.shift.kode) || '') || a.nama.localeCompare(b.nama));

  return { tanggal: tgl, hari_ini: today_(), ringkas: c, list: list, shift_aktif: shiftAktif_(st) };
}

/* ---------- Konfirmasi absen di luar radius ---------- */
const isMenunggu_ = a => a.VerifMasuk === 'Menunggu' || a.VerifPulang === 'Menunggu';

function menunggu_() {
  return rows_(SH.A).filter(isMenunggu_)
    .sort((a, b) => (a.Tanggal + a.JamMasuk).localeCompare(b.Tanggal + b.JamMasuk))
    .map(pubAbs_);
}

function verifikasi_(p) {
  return withLock_(() => {
    const a = rows_(SH.A).find(x => x.ID === p.id);
    if (!a) throw new Error('Data absensi tidak ditemukan');
    const bagian = p.bagian === 'pulang' ? 'pulang' : 'masuk';
    const keputusan = p.keputusan === 'Ditolak' ? 'Ditolak' : 'Disetujui';
    const kol = bagian === 'masuk' ? 'VerifMasuk' : 'VerifPulang';
    if (a[kol] !== 'Menunggu') throw new Error('Absen ' + bagian + ' ini tidak sedang menunggu konfirmasi');
    const catatan = String(p.catatan || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (keputusan === 'Ditolak' && !catatan) throw new Error('Tulis alasan penolakan');
    const jejak = (bagian === 'masuk' ? 'Masuk' : 'Pulang') + ' ' + keputusan.toLowerCase() + (catatan ? ': ' + catatan : '');

    a[kol] = keputusan;
    a.VerifCatatan = [a.VerifCatatan, jejak].filter(Boolean).join(' | ').slice(0, 1000);
    a.VerifOleh = 'Admin ' + stamp_();
    a.Diubah = stamp_() + ' (admin)';
    if (keputusan === 'Ditolak') {
      if (bagian === 'masuk') {
        // Kehadiran tidak diakui → Alpa (jam & foto tetap tersimpan sebagai jejak)
        a.Status = 'Alpa';
        a.TelatMenit = '0';
        if (a.VerifPulang === 'Menunggu') a.VerifPulang = '';
      } else {
        // Absen pulang tidak diakui → dikosongkan agar karyawan bisa absen pulang ulang dari kantor
        a.Keterangan = [a.Keterangan, 'Absen pulang ' + String(a.JamPulang).slice(0, 5) + ' di luar area ditolak'].filter(Boolean).join('; ').slice(0, 300);
        a.JamPulang = ''; a.LokasiPulang = ''; a.AlamatPulang = ''; a.JarakPulang = '';
      }
    }
    writeObj_(SH.A, a, a._row);
    return pubAbs_(a);
  });
}

function listKaryawan_() {
  return rows_(SH.K).map(pubK_).sort((a, b) => a.nama.localeCompare(b.nama));
}

function saveKaryawan_(p) {
  return withLock_(() => {
    const nama = String(p.nama || '').trim();
    if (!nama) throw new Error('Nama wajib diisi');
    const pmin = pinMin_(settings_());
    if (p.pin && !new RegExp('^\\d{' + pmin + ',6}$').test(p.pin)) throw new Error('PIN harus ' + pmin + '–6 digit angka');
    const status = p.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif';
    const all = rows_(SH.K);

    if (p.mode === 'edit') {
      const k = all.find(x => x.ID === p.id);
      if (!k) throw new Error('Karyawan tidak ditemukan');
      Object.assign(k, { Nama: nama, Jabatan: p.jabatan || '', Divisi: p.divisi || '', Status: status });
      if (p.shift !== undefined) k.Shift = kodeShiftValid_(p.shift);
      Object.assign(k, profilDariParam_(p, k));
      if (p.pin) k.PIN_Hash = hash_(p.pin);
      writeObj_(SH.K, k, k._row);
      return pubK_(k);
    }

    if (!p.pin) throw new Error('PIN wajib diisi untuk karyawan baru');
    let id = String(p.id || '').trim().toUpperCase();
    if (id) {
      if (!/^[A-Z0-9._-]{1,20}$/.test(id)) throw new Error('ID hanya boleh huruf, angka, titik, strip (maks 20)');
      if (all.find(x => x.ID.toUpperCase() === id)) throw new Error('ID ' + id + ' sudah dipakai');
    } else {
      let n = all.length + 1;
      do { id = 'K' + ('00' + n).slice(-3); n++; } while (all.find(x => x.ID === id));
    }
    const k = { ID: id, Nama: nama, Jabatan: p.jabatan || '', Divisi: p.divisi || '',
                PIN_Hash: hash_(p.pin), Status: status, Dibuat: stamp_(), Shift: kodeShiftValid_(p.shift) };
    Object.assign(k, profilDariParam_(p, {}));
    writeObj_(SH.K, k, null);
    return pubK_(k);
  });
}

function deleteKaryawan_(p) {
  return withLock_(() => {
    const k = rows_(SH.K).find(x => x.ID === p.id);
    if (!k) throw new Error('Karyawan tidak ditemukan');
    sheet_(SH.K).deleteRow(k._row);
    return true; // riwayat absensi tetap disimpan (nama tersimpan di baris absensi)
  });
}

function listAbsensi_(p) {
  const dari = validDate_(p.dari) ? p.dari : '0000-00-00';
  const sampai = validDate_(p.sampai) ? p.sampai : '9999-99-99';
  let r = rows_(SH.A).filter(a => a.Tanggal >= dari && a.Tanggal <= sampai);
  if (p.karyawanId) r = r.filter(a => a.KaryawanID === p.karyawanId);
  if (p.status) r = r.filter(a => a.Status === p.status);
  r.sort((x, y) => (y.Tanggal + y.JamMasuk).localeCompare(x.Tanggal + x.JamMasuk));
  return r.map(pubAbs_);
}

function saveAbsensi_(p) {
  return withLock_(() => {
    if (!validDate_(p.tanggal)) throw new Error('Tanggal tidak valid');
    if (STATUS.indexOf(p.status) < 0) throw new Error('Status tidak valid');
    const k = rows_(SH.K).find(x => x.ID === p.karyawanId);
    if (!k) throw new Error('Karyawan tidak ditemukan');

    const all = rows_(SH.A);
    const rec = p.id ? all.find(a => a.ID === p.id) : null;
    if (p.id && !rec) throw new Error('Data absensi tidak ditemukan');
    const dup = all.find(a => a.Tanggal === p.tanggal && a.KaryawanID === k.ID && a.ID !== p.id);
    if (dup) throw new Error('Absensi ' + k.Nama + ' tanggal ' + p.tanggal + ' sudah ada. Edit data tersebut.');

    const st = settings_();
    const hadir = STATUS_HADIR.includes(p.status);
    const jm = hadir ? normTime_(p.jamMasuk) : '';
    const jp = hadir ? normTime_(p.jamPulang) : '';
    // Shift: pilihan admin → shift yang tercatat → jadwal/default karyawan
    let sh;
    if (shiftAktif_(st) && p.shift) sh = cariShift_(kodeShiftValid_(p.shift), st);
    else if (rec && rec.ShiftMasuk) sh = shiftRec_(rec, st);
    else sh = shiftUntuk_(k, p.tanggal, st);
    if (jm && jp && toMin_(jp) < toMin_(jm) && !lintas_(sh)) throw new Error('Jam pulang lebih awal dari jam masuk');
    const telat = (p.status === 'Terlambat' && jm) ? telat_(jm, sh) : 0;

    const obj = Object.assign(rec || { ID: newId_(), LokasiMasuk: '', LokasiPulang: '', JarakMasuk: '' }, {
      Tanggal: p.tanggal, KaryawanID: k.ID, Nama: k.Nama,
      JamMasuk: jm, JamPulang: jp, Status: p.status, TelatMenit: String(telat),
      Keterangan: String(p.ket || '').slice(0, 300),
      Diubah: stamp_() + ' (admin)',
      ShiftKode: sh.kode, ShiftNama: sh.nama, ShiftMasuk: sh.masuk, ShiftPulang: sh.pulang
    });
    writeObj_(SH.A, obj, rec ? rec._row : null);
    return pubAbs_(obj);
  });
}

function deleteAbsensi_(p) {
  return withLock_(() => {
    const a = rows_(SH.A).find(x => x.ID === p.id);
    if (!a) throw new Error('Data absensi tidak ditemukan');
    sheet_(SH.A).deleteRow(a._row);
    [a.FotoMasuk, a.FotoPulang].forEach(id => {
      if (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) {} }
    });
    return true;
  });
}

function foto_(p) {
  const id = String(p.id || '');
  const ada = id && rows_(SH.A).some(a => a.FotoMasuk === id || a.FotoPulang === id);
  if (!ada) throw new Error('Foto tidak ditemukan');
  const f = DriveApp.getFileById(id);
  return {
    data: 'data:image/jpeg;base64,' + Utilities.base64Encode(f.getBlob().getBytes()),
    url: f.getUrl(),
    nama: f.getName()
  };
}

function getSettings_() {
  const st = settings_();
  delete st.admin_password_hash;
  delete st.folder_foto_id;
  st.pantau_aktif = !!st.pantau_password_hash;
  delete st.pantau_password_hash;
  st.shift_aktif = shiftAktif_(st) ? 'ya' : 'tidak';
  st.shifts = daftarShift_(st);
  st.timezone = TZ;
  return st;
}

function saveSettings_(p) {
  return withLock_(() => {
    const tm = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!tm.test(p.jam_masuk || '')) throw new Error('Jam masuk tidak valid (HH:MM)');
    if (!tm.test(p.jam_pulang || '')) throw new Error('Jam pulang tidak valid (HH:MM)');
    const tol = parseInt(p.toleransi_menit, 10), rad = parseInt(p.radius_meter, 10);
    if (!(tol >= 0 && tol <= 240)) throw new Error('Toleransi harus 0–240 menit');
    if (!(rad >= 0 && rad <= 100000)) throw new Error('Radius tidak valid');
    const lat = String(p.kantor_lat || '').trim(), lng = String(p.kantor_lng || '').trim();
    if ((lat || lng) && !(isFinite(parseFloat(lat)) && isFinite(parseFloat(lng)))) {
      throw new Error('Koordinat kantor tidak valid');
    }
    if (rad > 0 && !(lat && lng)) throw new Error('Isi koordinat kantor jika radius diaktifkan');
    const cur = settings_();
    const lapHari = parseInt(p.laporan_edit_hari === undefined || p.laporan_edit_hari === '' ? cur.laporan_edit_hari : p.laporan_edit_hari, 10);
    if (!(lapHari >= 1 && lapHari <= 31)) throw new Error('Batas isi laporan harus 1–31 hari');
    const accMax = parseInt(p.akurasi_maks === undefined || p.akurasi_maks === '' ? cur.akurasi_maks : p.akurasi_maks, 10);
    if (!(accMax >= 0 && accMax <= 5000)) throw new Error('Akurasi maksimal tidak valid');

    setSetting_('nama_instansi', String(p.nama_instansi || '').trim() || DEF.nama_instansi);
    setSetting_('jam_masuk', p.jam_masuk);
    setSetting_('jam_pulang', p.jam_pulang);
    setSetting_('toleransi_menit', tol);
    setSetting_('radius_meter', rad);
    setSetting_('kantor_lat', lat);
    setSetting_('kantor_lng', lng);
    setSetting_('wajib_foto', p.wajib_foto === 'tidak' || p.wajib_foto === 'ya' ? p.wajib_foto : cur.wajib_foto);
    setSetting_('akurasi_maks', accMax);
    setSetting_('wajib_laporan', p.wajib_laporan === 'ya' || p.wajib_laporan === 'tidak' ? p.wajib_laporan : cur.wajib_laporan);
    setSetting_('laporan_edit_hari', lapHari);
    setSetting_('luar_radius', p.luar_radius === 'tolak' || p.luar_radius === 'konfirmasi' ? p.luar_radius : (cur.luar_radius || DEF.luar_radius));
    if (p.shifts !== undefined && p.shifts !== '') setSetting_('shifts', JSON.stringify(validShifts_(p.shifts)));
    if (p.toleransi_pulang !== undefined && p.toleransi_pulang !== '') {
      const tp = parseInt(p.toleransi_pulang, 10);
      if (!(tp >= 0 && tp <= 240)) throw new Error('Toleransi pulang awal harus 0–240 menit');
      setSetting_('toleransi_pulang', tp);
    }
    if (['4', '5', '6'].indexOf(String(p.pin_min)) >= 0) setSetting_('pin_min', String(p.pin_min));
    if (p.kualitas_foto === 'standar' || p.kualitas_foto === 'tinggi') setSetting_('kualitas_foto', p.kualitas_foto);
    if (['terang', 'gelap', 'otomatis'].indexOf(p.tema) >= 0) setSetting_('tema', p.tema);
    if (p.shift_aktif === 'ya' || p.shift_aktif === 'tidak') setSetting_('shift_aktif', p.shift_aktif);

    if (p.password_baru) {
      if (String(p.password_baru).length < 6) throw new Error('Password baru minimal 6 karakter');
      if (cur.pantau_password_hash && hash_(p.password_baru) === cur.pantau_password_hash) throw new Error('Password admin harus berbeda dari password Panel Pantau');
      setSetting_('admin_password_hash', hash_(p.password_baru));
    }
    if (p.pantau_nonaktif === 'ya') {
      setSetting_('pantau_password_hash', '');
    } else if (p.pantau_password_baru) {
      if (String(p.pantau_password_baru).length < 6) throw new Error('Password Panel Pantau minimal 6 karakter');
      const ph = hash_(p.pantau_password_baru);
      const adminHash = p.password_baru ? hash_(p.password_baru) : cur.admin_password_hash;
      if (ph === adminHash) throw new Error('Password Panel Pantau harus berbeda dari password admin');
      setSetting_('pantau_password_hash', ph);
    }
    return getSettings_();
  });
}

/* ================= HELPER ================= */

function auth_(token, action) {
  const c = CacheService.getScriptCache();
  const v = token && c.get('tok_' + token);
  if (!v) throw new Error('SESI_HABIS');
  if (v !== '1') { // token Panel Pantau
    const h = settings_().pantau_password_hash || '';
    if (!h || v !== 'v:' + h.slice(0, 12)) { c.remove('tok_' + token); throw new Error('SESI_HABIS'); }
    if (PANTAU_BOLEH.indexOf(action) < 0) throw new Error('Akses ditolak: Panel Pantau hanya bisa melihat data');
  }
  c.put('tok_' + token, v, 21600); // perpanjang sesi
}

function checkPin_(key, input, savedHash) {
  const c = CacheService.getScriptCache();
  const k = 'fail_' + key;
  const n = Number(c.get(k) || 0);
  if (n >= 5) throw new Error('Terlalu banyak percobaan salah. Coba lagi dalam 10 menit.');
  if (!input || hash_(input) !== savedHash) {
    c.put(k, String(n + 1), 600);
    const sisa = 4 - n;
    throw new Error(sisa > 0 ? 'PIN/password salah (' + sisa + ' percobaan tersisa)' : 'Terlalu banyak percobaan salah. Coba lagi dalam 10 menit.');
  }
  c.remove(k);
}

function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange('A:Z').setNumberFormat('@'); // simpan semua sebagai teks
    s.getRange(1, 1, 1, HEAD[name].length).setValues([HEAD[name]]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  return s;
}

function rows_(name) {
  const s = sheet_(name);
  const v = s.getDataRange().getDisplayValues();
  let h = v.shift() || [];
  if (HEAD[name] && h.length < HEAD[name].length) { // upgrade kolom baru
    s.getRange(1, 1, 1, HEAD[name].length).setNumberFormat('@').setValues([HEAD[name]]).setFontWeight('bold');
    h = HEAD[name];
  }
  const out = [];
  v.forEach((r, i) => {
    if (r[0] === '') return;
    const o = { _row: i + 2 };
    h.forEach((key, j) => { o[key] = r[j]; });
    out.push(o);
  });
  return out;
}

function writeObj_(name, obj, row) {
  const s = sheet_(name);
  const arr = HEAD[name].map(k => (obj[k] === undefined || obj[k] === null) ? '' : String(obj[k]));
  const r = row || s.getLastRow() + 1;
  s.getRange(r, 1, 1, arr.length).setNumberFormat('@').setValues([arr]);
}

function settings_() {
  const o = {};
  rows_(SH.P).forEach(r => { o[r.Key] = r.Value; });
  Object.keys(DEF).forEach(k => { if (o[k] === undefined) o[k] = DEF[k]; });
  return o;
}

function setSetting_(key, val) {
  const r = rows_(SH.P).find(x => x.Key === key);
  const s = sheet_(SH.P);
  const row = r ? r._row : s.getLastRow() + 1;
  s.getRange(row, 1, 1, 2).setNumberFormat('@').setValues([[key, String(val)]]);
}

function pubK_(k) {
  return {
    id: k.ID, nama: k.Nama, jabatan: k.Jabatan, divisi: k.Divisi, status: k.Status, dibuat: k.Dibuat, shift: k.Shift || '',
    nik: k.NIK || '', tempatLahir: k.TempatLahir || '', tanggalLahir: k.TanggalLahir || '', jk: k.JenisKelamin || '',
    alamat: k.Alamat || '', email: k.Email || '', hp: k.HP || '', kontakDarurat: k.KontakDarurat || '',
    tanggalMasuk: k.TanggalMasuk || '', foto: k.FotoProfil || ''
  };
}

// Field profil karyawan dari parameter; field yang tidak dikirim tidak diubah
function profilDariParam_(p, lama) {
  const out = {};
  const teks = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const set = (param, kol, fn) => { if (p[param] !== undefined) out[kol] = fn(p[param]); else if (lama[kol] === undefined) out[kol] = ''; };
  set('nik', 'NIK', v => { v = teks(v, 20); if (v && !/^[0-9A-Za-z.-]+$/.test(v)) throw new Error('NIK hanya boleh angka/huruf'); return v; });
  set('tempatLahir', 'TempatLahir', v => teks(v, 60));
  set('tanggalLahir', 'TanggalLahir', v => { v = teks(v, 10); if (v && !validDate_(v)) throw new Error('Tanggal lahir tidak valid'); return v; });
  set('jk', 'JenisKelamin', v => (v === 'Laki-laki' || v === 'Perempuan') ? v : '');
  set('alamat', 'Alamat', v => teks(v, 300));
  set('email', 'Email', v => { v = teks(v, 100); if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw new Error('Format email tidak valid'); return v; });
  set('hp', 'HP', v => { v = teks(v, 20); if (v && !/^[+0-9 ()-]{6,20}$/.test(v)) throw new Error('Nomor HP tidak valid'); return v; });
  set('kontakDarurat', 'KontakDarurat', v => teks(v, 100));
  set('tanggalMasuk', 'TanggalMasuk', v => { v = teks(v, 10); if (v && !validDate_(v)) throw new Error('Tanggal bergabung tidak valid'); return v; });
  return out;
}

function pinMin_(st) { const n = parseInt(st.pin_min, 10); return n >= 4 && n <= 6 ? n : 4; }

function pubAbs_(a) {
  return {
    id: a.ID, tanggal: a.Tanggal, karyawanId: a.KaryawanID, nama: a.Nama,
    jamMasuk: a.JamMasuk, jamPulang: a.JamPulang, status: a.Status,
    telat: Number(a.TelatMenit) || 0, lokasiMasuk: a.LokasiMasuk, lokasiPulang: a.LokasiPulang,
    jarak: a.JarakMasuk, ket: a.Keterangan, diubah: a.Diubah,
    fotoMasuk: a.FotoMasuk || '', fotoPulang: a.FotoPulang || '',
    alamatMasuk: a.AlamatMasuk || '', alamatPulang: a.AlamatPulang || '',
    jarakPulang: a.JarakPulang || '', alasanMasuk: a.AlasanMasuk || '', alasanPulang: a.AlasanPulang || '',
    verifMasuk: a.VerifMasuk || '', verifPulang: a.VerifPulang || '',
    verifCatatan: a.VerifCatatan || '', verifOleh: a.VerifOleh || '',
    shiftKode: a.ShiftKode || '', shiftNama: a.ShiftNama || '', shiftMasuk: a.ShiftMasuk || '', shiftPulang: a.ShiftPulang || ''
  };
}

function withLock_(fn) {
  const l = LockService.getScriptLock();
  l.waitLock(15000);
  try { return fn(); } finally { l.releaseLock(); }
}

function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}

function today_()   { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function nowTime_() { return Utilities.formatDate(new Date(), TZ, 'HH:mm:ss'); }
function stamp_()   { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function newId_()   { return 'A' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase(); }
function validDate_(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || ''); }

function toMin_(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

function normTime_(t) {
  t = String(t || '').trim();
  if (!t) return '';
  const m = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error('Format jam tidak valid: ' + t);
  return ('0' + m[1]).slice(-2) + ':' + m[2] + ':' + (m[3] || '00');
}

function dist_(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/* ================= FOTO & ALAMAT ================= */

function folderFoto_() {
  const id = settings_().folder_foto_id;
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = DriveApp.createFolder('Foto Absensi');
  setSetting_('folder_foto_id', f.getId());
  return f;
}

function subFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function simpanFoto_(dataUrl, tgl, k, tipe, jam) {
  const bytes = Utilities.base64Decode(dataUrl.split(',')[1]);
  const nama = tgl + '_' + k.ID + '_' + tipe + '_' + jam.replace(/:/g, '') + '.jpg';
  const blob = Utilities.newBlob(bytes, 'image/jpeg', nama);
  const folder = subFolder_(folderFoto_(), tgl.slice(0, 7)); // per bulan: 2026-11
  const file = folder.createFile(blob);
  file.setDescription(k.Nama + ' — absen ' + tipe + ' ' + tgl + ' ' + jam);
  return file.getId();
}

function alamat_(lat, lng) {
  try {
    const r = Maps.newGeocoder().setLanguage('id').reverseGeocode(lat, lng);
    return (r && r.results && r.results[0] && r.results[0].formatted_address) || '';
  } catch (e) {
    return '';
  }
}

/* ================= SHIFT KERJA ================= */

function shiftAktif_(st) { return st.shift_aktif === 'ya'; }

function daftarShift_(st) {
  let arr = [];
  try { arr = JSON.parse(st.shifts || DEF.shifts); } catch (e) { arr = JSON.parse(DEF.shifts); }
  return arr.map(x => ({ kode: x.kode, nama: x.nama, masuk: x.masuk, pulang: x.pulang, tol: Number(x.tol) || 0 }));
}

function validShifts_(raw) {
  let arr = raw;
  if (typeof raw === 'string') { try { arr = JSON.parse(raw); } catch (e) { throw new Error('Format shift tidak valid'); } }
  if (!Array.isArray(arr) || arr.length !== 2) throw new Error('Harus ada 2 shift');
  const tm = /^([01]\d|2[0-3]):[0-5]\d$/;
  return arr.map((x, i) => {
    const nama = String((x && x.nama) || '').trim().slice(0, 30);
    const label = 'Shift ' + (i + 1);
    if (!nama) throw new Error(label + ': nama wajib diisi');
    if (!tm.test(x.masuk || '') || !tm.test(x.pulang || '')) throw new Error(label + ': jam masuk/pulang tidak valid (HH:MM)');
    if (x.masuk === x.pulang) throw new Error(label + ': jam masuk dan pulang tidak boleh sama');
    const tol = parseInt(x.tol, 10);
    if (!(tol >= 0 && tol <= 240)) throw new Error(label + ': toleransi harus 0–240 menit');
    return { kode: 'S' + (i + 1), nama: nama, masuk: x.masuk, pulang: x.pulang, tol: tol };
  });
}

// Shift tanpa mode shift = jam kerja umum
function shiftUmum_(st) {
  return { kode: '', nama: '', masuk: st.jam_masuk, pulang: st.jam_pulang, tol: Number(st.toleransi_menit) || 0 };
}

function cariShift_(kode, st) {
  if (!shiftAktif_(st)) return shiftUmum_(st);
  const list = daftarShift_(st);
  return list.find(x => x.kode === kode) || list[0];
}

function kodeShiftValid_(kode) { return kode === 'S2' ? 'S2' : 'S1'; }

// Shift seorang karyawan pada tanggal tertentu: jadwal (pengecualian) → shift default karyawan
function shiftUntuk_(k, tgl, st, jd) {
  if (!shiftAktif_(st)) return shiftUmum_(st);
  const map = jd || jadwalMap_(tgl, tgl);
  const kode = (map[tgl] && map[tgl][k.ID]) || k.Shift || 'S1';
  return cariShift_(kode, st);
}

// Shift yang tercatat pada baris absensi (snapshot), atau jam umum untuk data lama
function shiftRec_(a, st) {
  if (a.ShiftMasuk && a.ShiftPulang) {
    const tol = (daftarShift_(st).find(x => x.kode === a.ShiftKode) || {}).tol;
    return { kode: a.ShiftKode || '', nama: a.ShiftNama || '', masuk: a.ShiftMasuk, pulang: a.ShiftPulang,
             tol: tol === undefined ? Number(st.toleransi_menit) || 0 : tol };
  }
  return shiftUmum_(st);
}

const lintas_ = sh => toMin_(sh.pulang) <= toMin_(sh.masuk); // shift melewati tengah malam

function durasi_(masuk, pulang) {
  const d = toMin_(pulang) - toMin_(masuk);
  return d < 0 ? d + 1440 : d;
}

// Menit terlambat. Shift malam (lintas tengah malam): datang setelah 00:00 tetapi sebelum jam pulang = terlambat.
function telat_(jam, sh) {
  let d = toMin_(jam) - toMin_(sh.masuk);
  if (d < 0 && lintas_(sh) && toMin_(jam) < toMin_(sh.pulang)) d += 1440;
  return Math.max(0, d);
}

// Pulang awal: pulang sebelum (jam pulang shift − toleransi pulang)
function pulangAwal_(jamMasuk, jamPulang, sh, tol) {
  const target = durasi_(jamMasuk, sh.pulang);
  return target < 1080 && durasi_(jamMasuk, jamPulang) < target - (Number(tol) || 0);
}

function geserTgl_(tgl, n) {
  const t = tgl.split('-').map(Number);
  return new Date(Date.UTC(t[0], t[1] - 1, t[2] + n)).toISOString().slice(0, 10);
}

// Catatan absensi yang sedang berlaku untuk karyawan pada jam sekarang.
// Shift lintas malam (mis. 22:00–06:00): setelah tengah malam masih memakai catatan/tanggal kemarin.
function recAktif_(k, st, jam, tipe) {
  const hariIni = today_(), kemarin = geserTgl_(hariIni, -1);
  const semua = rows_(SH.A).filter(r => r.KaryawanID === k.ID && (r.Tanggal === hariIni || r.Tanggal === kemarin));
  const recH = semua.find(r => r.Tanggal === hariIni) || null;
  const recK = semua.find(r => r.Tanggal === kemarin) || null;
  const jd = jadwalMap_(kemarin, hariIni);
  const shH = shiftUntuk_(k, hariIni, st, jd);
  if (!recH || !recH.JamMasuk) {
    const shK = recK && recK.ShiftMasuk ? shiftRec_(recK, st) : shiftUntuk_(k, kemarin, st, jd);
    if (lintas_(shK) && toMin_(jam) < toMin_(shK.pulang) + 240) {
      // masih jam shift kemarin: absen pulang yang belum, atau masuk terlambat untuk shift kemarin
      const terbuka = recK && recK.JamMasuk && !recK.JamPulang;
      const belumMasuk = !recK || (!recK.JamMasuk && STATUS_HADIR.includes(recK.Status));
      const sebelumShiftHariIni = toMin_(jam) < toMin_(shH.masuk) - 60;
      if ((terbuka && tipe !== 'masuk') || (terbuka && !tipe) ||
          (belumMasuk && tipe === 'masuk' && toMin_(jam) < toMin_(shK.pulang) && sebelumShiftHariIni)) {
        return { tgl: kemarin, rec: recK, shift: shK };
      }
    }
  }
  return { tgl: hariIni, rec: recH, shift: recH && recH.ShiftMasuk ? shiftRec_(recH, st) : shH };
}

/* ---------- Jadwal shift (pengecualian per tanggal) ---------- */

function jadwalMap_(dari, sampai) {
  const m = {};
  rows_(SH.J).forEach(r => {
    if (r.Tanggal >= dari && r.Tanggal <= sampai) (m[r.Tanggal] = m[r.Tanggal] || {})[r.KaryawanID] = r.Shift;
  });
  return m;
}

function jadwalKaryawan_(k, dari, n, st) {
  if (!shiftAktif_(st)) return [];
  const sampai = geserTgl_(dari, n - 1);
  const jd = jadwalMap_(dari, sampai);
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = geserTgl_(dari, i);
    const sh = shiftUntuk_(k, t, st, jd);
    out.push({ tanggal: t, kode: sh.kode, nama: sh.nama, masuk: sh.masuk, pulang: sh.pulang, ubah: !!(jd[t] && jd[t][k.ID]) });
  }
  return out;
}

function jadwal_(p) {
  const st = settings_();
  const n = Math.min(31, Math.max(1, parseInt(p.hari, 10) || 7));
  const dari = validDate_(p.dari) ? p.dari : today_();
  const sampai = geserTgl_(dari, n - 1);
  const jd = jadwalMap_(dari, sampai);
  const tanggal = [];
  for (let i = 0; i < n; i++) tanggal.push(geserTgl_(dari, i));
  const override = [];
  Object.keys(jd).forEach(t => Object.keys(jd[t]).forEach(id => override.push({ tanggal: t, karyawanId: id, shift: jd[t][id] })));
  return {
    shift_aktif: shiftAktif_(st), shifts: daftarShift_(st), dari: dari, tanggal: tanggal,
    karyawan: rows_(SH.K).filter(k => k.Status === 'Aktif').map(k => ({ id: k.ID, nama: k.Nama, shift: k.Shift || 'S1' }))
      .sort((a, b) => a.nama.localeCompare(b.nama)),
    override: override
  };
}

// items: [{tanggal, karyawanId, shift}] — shift '' = kembali ke shift default karyawan
function simpanJadwal_(p) {
  return withLock_(() => {
    let items = p.items;
    if (typeof items === 'string') { try { items = JSON.parse(items); } catch (e) { throw new Error('Format jadwal tidak valid'); } }
    if (!Array.isArray(items)) throw new Error('Format jadwal tidak valid');
    if (items.length > 2000) throw new Error('Terlalu banyak perubahan sekaligus');
    const ks = {};
    rows_(SH.K).forEach(k => { ks[k.ID] = k; });
    const map = {};
    rows_(SH.J).forEach(r => { map[r.Tanggal + '|' + r.KaryawanID] = r; });
    let n = 0;
    items.forEach(it => {
      if (!it || !validDate_(it.tanggal) || !ks[it.karyawanId]) throw new Error('Data jadwal tidak valid');
      const key = it.tanggal + '|' + it.karyawanId;
      const kode = it.shift ? kodeShiftValid_(it.shift) : '';
      // sama dengan shift default → tidak perlu disimpan sebagai pengecualian
      if (!kode || kode === (ks[it.karyawanId].Shift || 'S1')) { if (map[key]) { delete map[key]; n++; } return; }
      map[key] = { Tanggal: it.tanggal, KaryawanID: it.karyawanId, Shift: kode, Diubah: stamp_() };
      n++;
    });
    const sisa = Object.values(map).sort((a, b) => (a.Tanggal + a.KaryawanID).localeCompare(b.Tanggal + b.KaryawanID));
    const sh = sheet_(SH.J);
    const last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, HEAD.Jadwal.length).clearContent();
    if (sisa.length) {
      sh.getRange(2, 1, sisa.length, HEAD.Jadwal.length).setNumberFormat('@')
        .setValues(sisa.map(r => HEAD.Jadwal.map(h => String(r[h] || ''))));
    }
    return { diubah: n, total: sisa.length };
  });
}

/* ================= BERANDA KARYAWAN (halaman absen setelah login) ================= */

function beranda_(p, kid) {
  const st = settings_();
  const ks = rows_(SH.K);
  const k = ks.find(r => r.ID === kid && r.Status === 'Aktif');
  if (!k) throw new Error('SESI_HABIS');
  const aktif = recAktif_(k, st, nowTime_());
  const rec = aktif.rec;
  const sh = rec && rec.ShiftMasuk ? shiftRec_(rec, st) : aktif.shift;
  let status = null;
  if (rec) {
    const lap = getLaporan_(rec.Tanggal, kid);
    status = {
      jamMasuk: rec.JamMasuk, jamPulang: rec.JamPulang, status: rec.Status, telat: Number(rec.TelatMenit) || 0,
      verifMasuk: rec.VerifMasuk || '', verifPulang: rec.VerifPulang || '', laporanCount: lap ? lap.items.length : 0
    };
  }
  // Ringkasan & daftar absensi hari ini (semua karyawan aktif) — hanya untuk karyawan yang sudah login
  const tgl = today_();
  const aktifK = ks.filter(x => x.Status === 'Aktif');
  const byId = {};
  aktifK.forEach(x => { byId[x.ID] = x; });
  const hariIni = rows_(SH.A).filter(a => a.Tanggal === tgl && byId[a.KaryawanID]);
  const c = { aktif: aktifK.length, hadir: 0, terlambat: 0, tidak: 0, belum: 0 };
  hariIni.forEach(a => {
    if (STATUS_HADIR.includes(a.Status)) { c.hadir++; if (a.Status === 'Terlambat') c.terlambat++; }
    else c.tidak++;
  });
  c.belum = Math.max(0, c.aktif - hariIni.length);
  return {
    karyawan: { id: k.ID, nama: k.Nama, jabatan: k.Jabatan, divisi: k.Divisi, foto: k.FotoProfil || '' },
    tanggal: aktif.tgl,
    shift: { nama: sh.nama, masuk: sh.masuk, pulang: sh.pulang, tol: sh.tol },
    rec: status,
    ringkas: c,
    hariIni: hariIni
      .sort((a, b) => (a.JamMasuk || '99').localeCompare(b.JamMasuk || '99'))
      .map(a => ({ nama: a.Nama, id: a.KaryawanID, jabatan: (byId[a.KaryawanID] || {}).Jabatan || '',
                   masuk: a.JamMasuk, pulang: a.JamPulang, status: a.Status }))
  };
}

/* ================= FOTO PROFIL ================= */

function fotoProfil_(p) {
  return withLock_(() => {
    const k = rows_(SH.K).find(r => r.ID === p.id);
    if (!k) throw new Error('Karyawan tidak ditemukan');
    const lama = k.FotoProfil;
    if (p.hapus === 'ya') {
      k.FotoProfil = '';
    } else {
      const foto = String(p.foto || '');
      if (foto.indexOf('data:image/jpeg;base64,') !== 0) throw new Error('Format foto tidak valid');
      if (foto.length > 700000) throw new Error('Ukuran foto profil terlalu besar');
      const blob = Utilities.newBlob(Utilities.base64Decode(foto.split(',')[1]), 'image/jpeg', 'profil_' + k.ID + '_' + Date.now() + '.jpg');
      const file = subFolder_(folderFoto_(), 'Profil').createFile(blob);
      file.setDescription('Foto profil ' + k.Nama);
      k.FotoProfil = file.getId();
    }
    writeObj_(SH.K, k, k._row);
    if (lama) { try { DriveApp.getFileById(lama).setTrashed(true); } catch (e) {} }
    return { id: k.ID, foto: k.FotoProfil };
  });
}

function fotoProfilData_(fileId) {
  const f = DriveApp.getFileById(fileId);
  return { id: fileId, data: 'data:image/jpeg;base64,' + Utilities.base64Encode(f.getBlob().getBytes()) };
}

function fotoProfilGet_(p) {
  const k = rows_(SH.K).find(r => r.ID === p.id);
  if (!k || !k.FotoProfil) throw new Error('Foto profil tidak ada');
  return fotoProfilData_(k.FotoProfil);
}

function fotoProfilSaya_(p, kid) {
  const k = rows_(SH.K).find(r => r.ID === kid);
  if (!k || !k.FotoProfil) throw new Error('Foto profil tidak ada');
  return fotoProfilData_(k.FotoProfil);
}

/* ================= LAPORAN ABSENSI (grafik & rekap) ================= */

function laporanAbsensi_(p) {
  const bulan = /^\d{4}-\d{2}$/.test(p.bulan || '') ? p.bulan : today_().slice(0, 7);
  const divisi = String(p.divisi || '');
  const ks = rows_(SH.K);
  const divMap = {};
  ks.forEach(k => { divMap[k.ID] = k.Divisi || ''; });
  const cocok = a => !divisi || divMap[a.KaryawanID] === divisi;
  const semua = rows_(SH.A).filter(cocok);
  const geserBln = (b, n) => {
    let y = Number(b.slice(0, 4)), m = Number(b.slice(5, 7)) + n;
    while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; }
    return y + '-' + ('0' + m).slice(-2);
  };
  const hitung = list => {
    const c = { total: list.length, hadir: 0, tepat: 0, terlambat: 0, dinas: 0, izin: 0, sakit: 0, cuti: 0, alpa: 0 };
    list.forEach(a => {
      if (a.Status === 'Hadir') { c.hadir++; c.tepat++; }
      else if (a.Status === 'Terlambat') { c.hadir++; c.terlambat++; }
      else if (a.Status === 'Dinas Luar') { c.hadir++; c.dinas++; }
      else if (a.Status === 'Izin') c.izin++;
      else if (a.Status === 'Sakit') c.sakit++;
      else if (a.Status === 'Cuti') c.cuti++;
      else if (a.Status === 'Alpa') c.alpa++;
    });
    c.tingkat = c.total ? Math.round(c.hadir / c.total * 1000) / 10 : null;
    c.ketepatan = (c.tepat + c.terlambat) ? Math.round(c.tepat / (c.tepat + c.terlambat) * 1000) / 10 : null;
    return c;
  };
  const ini = semua.filter(a => a.Tanggal.slice(0, 7) === bulan);
  const lalu = semua.filter(a => a.Tanggal.slice(0, 7) === geserBln(bulan, -1));
  const tren = [];
  for (let i = 11; i >= 0; i--) {
    const b = geserBln(bulan, -i);
    const h = hitung(semua.filter(a => a.Tanggal.slice(0, 7) === b));
    tren.push({ bulan: b, total: h.total, tingkat: h.tingkat });
  }
  // Rekap per karyawan: karyawan aktif di divisi + siapa pun yang punya catatan bulan ini
  const ids = {};
  ks.filter(k => k.Status === 'Aktif' && (!divisi || k.Divisi === divisi)).forEach(k => { ids[k.ID] = { id: k.ID, nama: k.Nama, divisi: k.Divisi || '', jabatan: k.Jabatan || '' }; });
  ini.forEach(a => { if (!ids[a.KaryawanID]) ids[a.KaryawanID] = { id: a.KaryawanID, nama: a.Nama, divisi: divMap[a.KaryawanID] || '', jabatan: '' }; });
  const rekap = Object.values(ids).map(x => Object.assign(x, hitung(ini.filter(a => a.KaryawanID === x.id))))
    .sort((a, b) => a.id.localeCompare(b.id));
  const divisiList = Array.from(new Set(ks.map(k => k.Divisi).filter(Boolean))).sort();
  return {
    bulan: bulan, divisi: divisi, divisiList: divisiList,
    totalKaryawan: ks.filter(k => k.Status === 'Aktif' && (!divisi || k.Divisi === divisi)).length,
    hariKerja: new Set(ini.map(a => a.Tanggal)).size,
    ringkas: hitung(ini),
    ringkasLalu: hitung(lalu),
    tren: tren,
    rekap: rekap
  };
}

/* ================= NOTIFIKASI (lonceng admin) ================= */

function notifikasi_() {
  const st = settings_();
  const items = [];
  const tunggu = rows_(SH.A).filter(isMenunggu_);
  if (tunggu.length) {
    items.push({ tipe: 'konfirmasi', jumlah: tunggu.length,
      judul: tunggu.length + ' absen di luar area menunggu konfirmasi',
      detail: tunggu.slice(0, 5).map(a => a.Nama).join(', ') });
  }
  // Belum absen: shift hari ini sudah lewat jam masuk + toleransi, tapi belum ada catatan
  const tgl = today_(), now = toMin_(nowTime_());
  const ada = {};
  rows_(SH.A).filter(a => a.Tanggal === tgl).forEach(a => { ada[a.KaryawanID] = true; });
  const jd = jadwalMap_(tgl, tgl);
  const belum = rows_(SH.K).filter(k => {
    if (k.Status !== 'Aktif' || ada[k.ID]) return false;
    const sh = shiftUntuk_(k, tgl, st, jd);
    return now > toMin_(sh.masuk) + sh.tol;
  });
  if (belum.length) {
    items.push({ tipe: 'belum', jumlah: belum.length,
      judul: belum.length + ' karyawan belum absen hari ini',
      detail: belum.slice(0, 8).map(k => k.Nama).join(', ') + (belum.length > 8 ? ', …' : '') });
  }
  return { jumlah: items.reduce((n, x) => n + x.jumlah, 0), items: items };
}
