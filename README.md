# Sistem Absensi Karyawan

Frontend statis (GitHub Pages) + Google Apps Script (API GET-only) + Google Sheets (database).

## Isi paket

| File | Fungsi |
|---|---|
| `index.html` + `absen.js` | Halaman utama: login karyawan (ID + PIN) lalu absen masuk/pulang |
| `admin.html` + `admin.js` | Panel admin: dashboard, konfirmasi, data absensi, laporan absensi, laporan kerja, karyawan & profil, jadwal shift, pengaturan |
| `api.js` | Helper API, format, kerangka sidebar halaman karyawan, tema |
| `icons.js` | Kumpulan ikon (SVG) — dimuat pertama di setiap halaman, juga menerapkan tema terang/gelap |
| `export.js` | Download Excel (.xlsx) & PDF untuk Data Absensi, Laporan Absensi & Laporan Kerja |
| `style.css` | Tampilan semua halaman (termasuk tema gelap) |
| `config.js` | URL API & zona waktu — **jangan ditimpa saat update** |
| `Code.gs` | Backend Apps Script (tidak di-upload ke GitHub) |
| `saya.html` + `saya.js` | Halaman Performa Saya (login karyawan) |
| `pantau.html` | Panel Pantau — hanya lihat kehadiran & laporan kerja (memakai `admin.js`) |
| `assets/` | Logo VTEG (biru, putih, ikon globe) & ikon aplikasi |
| `manifest.webmanifest` | Ikon & nama saat disimpan ke layar utama HP |

## Pemasangan

1. **Spreadsheet** — buat Google Spreadsheet baru → Ekstensi → Apps Script.
2. Hapus isi `Code.gs` bawaan, tempel `Code.gs` dari paket ini, simpan.
3. Pilih fungsi `setup` → Jalankan → izinkan akses. Sheet `Karyawan`, `Absensi`, `Pengaturan` dibuat otomatis.
4. Terapkan → Deployment baru → Aplikasi web
   - Jalankan sebagai: **Saya**
   - Yang memiliki akses: **Siapa saja**
5. Salin URL `.../exec` ke `API_URL` di `config.js`.
6. Upload semua file kecuali `Code.gs` & `README.md` ke repo GitHub → aktifkan Pages.
7. Buka `admin.html`, masuk dengan password **admin123**, lalu **segera ganti** di Pengaturan.
8. Di Pengaturan: isi nama instansi, jam kerja, toleransi, dan lokasi kantor (tombol "Gunakan lokasi saya sekarang" saat berada di kantor) + radius.
9. Tambahkan karyawan dan bagikan PIN masing-masing.

> Setiap mengubah `Code.gs`: Terapkan → Kelola deployment → Edit → Versi: **Versi baru** → Terapkan (URL tetap sama).

## Aturan bisnis

- Waktu absen diambil dari **server** (WITA), bukan dari HP — jam HP yang diubah tidak berpengaruh.
- Masuk setelah `jam masuk + toleransi` → **Terlambat**, menit telat dihitung dari jam masuk.
- Satu catatan per karyawan per hari. Pulang hanya bisa setelah absen masuk.
- Radius > 0 → absen wajib dengan GPS dan di dalam radius kantor. Radius 0 → bebas, lokasi tetap dicatat bila diizinkan.
- PIN/password salah 5× → dikunci 10 menit.
- Karyawan yang tercatat Izin/Sakit/Cuti/Alpa tidak bisa absen pada hari itu.
- Sesi admin berlaku 6 jam sejak aktivitas terakhir.
- Menghapus karyawan tidak menghapus riwayat absensinya. Untuk karyawan keluar, cukup set **Nonaktif**.

## Tampilan

- Semua halaman memakai **sidebar kiri** (bisa diciutkan di desktop, menjadi laci di HP) dan topbar.
- **Halaman absen** (`index.html`): karyawan **login dulu** dengan ID/nama + PIN. Setelah login, absen masuk/pulang tanpa PIN lagi. Tampil jam server, profil + shift, status hari ini, lokasi GPS, foto absen, laporan kerja saat pulang, ringkasan & daftar absensi hari ini. Centang **Perangkat bersama** agar otomatis keluar setelah absen (HP/tablet kantor). Sesi login dipakai bersama dengan Performa Saya.
- **Panel admin**: lonceng **notifikasi** (absen menunggu konfirmasi & karyawan yang belum absen setelah jam masuk + toleransi; diperbarui tiap menit).
- **Data Absensi**: kartu ringkasan, filter periode/karyawan/shift/status/lokasi (area kantor, luar area, tanpa lokasi), pencarian, halaman (10/25/50/100 baris), Excel/PDF mengikuti filter.
- **Laporan Absensi**: pilih bulan & divisi → 6 kartu ringkasan, grafik tren 12 bulan (target 90%), komposisi kehadiran, ketepatan waktu dibanding bulan lalu, ringkasan, rekap per karyawan. **Export** Excel/PDF.
- **Profil Karyawan** (klik nama di menu Karyawan): data pribadi, pekerjaan & kontak, foto profil, ringkasan absensi per bulan + grafik harian, riwayat absensi, laporan kerja. **Edit Profil** (termasuk upload/hapus foto, disimpan di Drive folder *Foto Absensi/Profil*) & **Ubah PIN**.
- **Pengaturan**: Umum (toleransi terlambat & pulang awal), Jam Kerja & Shift, Lokasi (geofencing on/off), Absensi & Foto (wajib foto, kualitas foto standar/tinggi, wajib laporan), Keamanan (panjang PIN minimal, password), **Tampilan (tema Terang/Gelap/Otomatis untuk semua halaman)**, Panel Pantau. Tombol **Reset Default** mengisi nilai bawaan (tersimpan setelah Simpan Perubahan).

## Performa Saya (halaman karyawan)

`saya.html` — karyawan masuk dengan ID + PIN absen, lalu bisa melihat:
- Persentase ketepatan waktu, jumlah hadir/terlambat/total telat, rata-rata jam masuk & durasi kerja, izin/sakit/cuti/alpa, pulang awal, lupa absen pulang
- Kalender bulanan berwarna per status, tren 6 bulan, riwayat harian + foto absen sendiri
- Ganti PIN sendiri

Karyawan hanya bisa melihat data & foto miliknya. Sesi berlaku 6 jam; karyawan yang dinonaktifkan langsung keluar.

## Panel Pantau (hanya lihat)

- Untuk atasan/supervisor: `pantau.html`, login dengan password khusus.
- Hanya bisa melihat **Dashboard kehadiran, Konfirmasi (tanpa memutuskan), Data Absensi (+ detail foto), Laporan Absensi, Laporan Kerja**, notifikasi, dan download Excel/PDF.
- Tidak bisa tambah/edit/hapus absensi, tidak ada menu Karyawan & Pengaturan — dibatasi juga di server.
- Admin mengaktifkan/mengganti/menonaktifkan di **Pengaturan → Panel Pantau**. Mengganti atau menonaktifkan password langsung mengeluarkan semua sesi Panel Pantau.
- Password Panel Pantau harus berbeda dari password admin.

## Shift kerja (2 shift)

**Pengaturan → Jam Kerja → Mode jam kerja: 2 shift.** Atur nama, jam masuk, jam pulang, dan toleransi masing-masing shift. Mode "satu jam kerja" tetap tersedia; definisi shift tetap tersimpan saat dinonaktifkan.

- **Shift default** per karyawan diatur di menu **Karyawan** (Tambah/Edit).
- **Jadwal Shift** (menu admin): grid mingguan karyawan × hari untuk mengganti shift pada tanggal tertentu (rotasi). Sel bergaris oranye = berbeda dari default. Ada tombol **Salin minggu lalu**. Disimpan di sheet **Jadwal** (hanya pengecualian).
- Terlambat / pulang awal / durasi dihitung dari shift karyawan pada hari itu. Shift yang tercatat disimpan di setiap baris absensi, jadi riwayat tidak berubah bila jam shift diubah kemudian.
- **Shift lintas tengah malam** (mis. 22:00–06:00): absen pulang setelah 00:00 masuk ke catatan tanggal mulai shift; datang setelah 00:00 untuk shift malam kemarin dihitung terlambat pada tanggal tersebut; laporan kerja ikut tanggal shift.
- Halaman absen menampilkan shift & jam karyawan yang dipilih; Performa Saya menampilkan jadwal shift 7 hari ke depan; Dashboard menampilkan shift tiap karyawan ("Shift belum mulai" bila belum jamnya); Excel/PDF memuat kolom Shift.

## Absen di luar radius (konfirmasi admin)

Pengaturan **Absen di luar radius** (Pengaturan → Lokasi Kantor):
- **Boleh diajukan, wajib dikonfirmasi admin** (default): jika di luar radius atau akurasi GPS di atas batas, karyawan tetap bisa absen dengan **foto lokasi + alasan** (wajib). Status: *menunggu konfirmasi*.
- **Ditolak**: absen di luar radius langsung ditolak (perilaku lama).

Admin memproses di tab **Konfirmasi** (jumlah tampil di tab & kartu Dashboard): foto, jarak, alamat, peta, dan alasan.
- **Setujui** → absen sah seperti biasa.
- **Tolak** (wajib alasan) → *masuk*: status hari itu jadi **Alpa**; *pulang*: jam pulang dihapus, karyawan perlu absen pulang ulang dari kantor.
- Riwayat keputusan tersimpan di data absensi dan tampil di Detail, Performa Saya, dan file Excel/PDF (kolom Konfirmasi Luar Area).
- Panel Pantau bisa melihat daftar konfirmasi, tapi tidak bisa menyetujui/menolak.

## Laporan kerja harian

- Karyawan menulis daftar pekerjaan per hari (status **Selesai / Proses / Kendala**) + catatan/rencana besok.
- Diisi saat **Absen Pulang** (halaman absen) atau kapan saja di **Performa Saya**.
- Pengaturan: laporan **wajib/opsional** saat absen pulang, dan batas hari karyawan boleh mengisi/mengubah (default 3 = hari ini + 2 hari sebelumnya).
- Admin: tab **Laporan Kerja** (filter tanggal & karyawan, daftar yang belum mengisi, download Excel/PDF) dan laporan tampil di **Detail** absensi.
- Disimpan di sheet **Laporan** (satu baris per karyawan per hari).
- **Pekerjaan lanjutan:** item berstatus **Proses / Kendala** otomatis muncul lagi di laporan berikutnya (dicari dari laporan terakhir, maks. 14 hari ke belakang, termasuk melewati akhir pekan/libur). Karyawan cukup memperbarui status atau menulis progres di teksnya. Item yang sudah **Selesai** berhenti terbawa.
  - Performa Saya: laporan baru langsung terisi pekerjaan lanjutan; bila laporan sudah ada, muncul tombol **Tambahkan**.
  - Halaman absen: tombol **Muat pekerjaan belum selesai**.
  - Setiap item menyimpan tanggal mulai → label **Lanjutan · hari ke-N** (oranye bila ≥ 4 hari) di admin, Panel Pantau, dan Performa Saya; ikut di file Excel (kolom Mulai & Hari ke-) dan PDF (kolom Keterangan).

## Foto lokasi & GPS

- Foto diambil **langsung dari kamera** (tidak bisa dari galeri), diberi watermark jam server, tanggal, nama, koordinat, akurasi, dan jarak ke kantor.
- Foto berlaku 3 menit. Resolusi mengikuti Pengaturan → Kualitas foto (standar ±1280 px / tinggi ±1920 px).
- Foto disimpan di Google Drive folder **Foto Absensi/YYYY-MM** milik akun Apps Script (privat). Admin melihatnya lewat tombol **Foto** di panel admin.
- Alamat lokasi diisi otomatis (Google Maps reverse geocode).
- Bila radius > 0, akurasi GPS di atas batas (default 100 m) ditolak.
- Menghapus data absensi juga memindahkan fotonya ke Sampah Drive.
- Kamera butuh HTTPS. GitHub Pages sudah HTTPS.

### Update dari versi tanpa foto
1. Tempel `Code.gs` baru → jalankan `setup` sekali (izinkan **Google Drive** & **Maps**). Kolom baru ditambahkan otomatis, data lama aman.
2. Terapkan → Kelola deployment → Edit → **Versi baru** → Terapkan.
3. Upload `index.html`, `absen.js`, `api.js`, `admin.html`, `admin.js`, `style.css`, `README.md`. **`config.js` tidak perlu diubah.**

## Download Excel & PDF

Menu **Data Absensi**, **Laporan Absensi** dan **Laporan Kerja** (admin & Panel Pantau) → **Unduh Excel / PDF** atau **Export Laporan**, sesuai filter yang sedang ditampilkan.

- **Laporan Absensi** — Excel: *Rekap per Karyawan*, *Ringkasan*, *Tren 12 Bulan*. PDF (A4 landscape): ringkasan + rekap.

- **Data Absensi** — Excel: sheet *Data Absensi* (detail, link peta & foto) + *Rekap per Karyawan*. PDF (A4 landscape): rekap + detail.
- **Laporan Kerja** — Excel: sheet *Laporan Kerja* (sel tanggal/nama/catatan digabung per laporan) + *Ringkasan*. PDF (A4 portrait): ringkasan + detail.
- Kop berlogo, judul, nama instansi, periode & filter, header berwarna, warna status, kolom beku & filter (Excel), nomor halaman (PDF).
- Dibuat di browser dengan ExcelJS & jsPDF (dimuat dari jsDelivr saat tombol diklik) — butuh internet.

## Cache browser

File CSS/JS dipanggil dengan nomor versi (`style.css?v=...`). Setiap kali CSS/JS diubah, nomor versi di `index.html`, `admin.html`, `saya.html`, dan `pantau.html` ikut dinaikkan agar browser karyawan tidak memakai file lama.

## Catatan keamanan

PIN & password disimpan sebagai hash SHA-256. Karena API memakai GET, PIN terkirim di URL (lewat HTTPS) — cukup untuk absensi internal, tetapi jangan pakai PIN yang sama dengan PIN bank.
