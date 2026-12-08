# WD Checker + CS Tools

Satu script buat panel admin:

- **Instant Transaction** → WD Checker **multi web**: WD pending dari semua web digabung jadi satu tabel (kolom **Web** di ujung), tiap web punya chip status di atas. WD pending, win/lose per betting type & provider, panel **Detail** (info member, cocokin rekening WD ke Bank Listing, kelola rekening: nonaktifin / aktifin / hapus / tambah / ganti, Game Statement, tiket sport), Cek Risky Level, tab **Rekening Member** (panel CS Tools), **Adjust Bulk** (Ctrl+D).
- **Account Listing / Admin Deposit / Admin Withdrawal** → CS Tools: Account Manager, Deposit satuan, Bulk saldo, QRISHOKI, Rekening Checker, ShopeePay.

Semua fitur baru jalan sesudah **login (ID + password)**. ID & password minta ke admin. Di kode cuma ada hash-nya.

## Multi web

1. Login ke semua BO di **Chrome profile yang sama**. Web yang login-nya cuma ada di profile lain nggak bisa kebaca.
2. Buka Instant Transaction salah satu BO (itu jadi "web utama" dashboard).
3. Klik **＋ Tambah web**, isi alamat BO (link halaman mana aja dari BO itu) dan namanya. Daftar web disimpan di browser, per web utama.
4. Chip web: titik hijau = kebaca, merah = belum login / error (klik ↗ Login di Pengaturan web). Klik chip = tampilkan web itu aja.

- **Detail** tiap WD: info member, rekening (nonaktifin / aktifin / hapus / tambah / ganti langsung, di web asal WD-nya), Game Statement, per provider, **Turn Over** (tampilan sama kayak halaman Turn Over BO: filter provider, cari tiket, sorting, halaman).
- **Rekening Member**: pilih web, panel CS Tools web itu kebuka di dalam tab.
- **Adjust Bulk** cuma buat web utama (web yang lagi dibuka).
- Web lain dibaca lewat **extension** (disarankan). Versi Tampermonkey pakai `GM_xmlhttpRequest` (Tampermonkey bakal minta izin akses domain lain pertama kali, pilih Always allow).

## Pasang sebagai extension Chrome

1. Download repo ini (Code → Download ZIP), terus extract.
2. Buka `chrome://extensions`, nyalain **Developer mode** (pojok kanan atas).
3. Klik **Load unpacked**, pilih folder `extension`.
4. Klik ikon extension → login. Login berlaku 12 jam buat semua web.
5. Refresh halaman BO.

Butuh Chrome 111 ke atas. Kalau script Tampermonkey-nya masih nyala, **matiin** biar nggak jalan dobel.

## Pasang lewat Tampermonkey

Buat script baru di Tampermonkey, paste isi `userscript/WD-Checker-CS-Tools.user.js`, Save.
Login muncul di pojok kanan bawah halaman BO. Di versi ini login disimpan per web (12 jam).

## Update

Ubah `userscript/WD-Checker-CS-Tools.user.js`, naikin `@version`, terus jalanin:

```
node tools/build.js
```

Itu bikin ulang `extension/content.js` dan nyamain versi di `manifest.json`. Abis itu di `chrome://extensions` klik ⟳ di extension-nya.

## Catatan login

Login ini pagar biar orang lain nggak asal pakai. Karena script jalan di browser, orang yang ngerti tetap bisa bongkar. Jangan dianggap pengaman data BO, keamanan BO tetap di akun BO masing-masing.
