# WD Checker + CS Tools

Satu script buat panel admin:

- **Instant Transaction** → WD Checker: WD pending, win/lose per betting type & provider, panel **Detail** (info member, cocokin rekening WD ke Bank Listing, kelola rekening: nonaktifin / aktifin / hapus / tambah / ganti, Game Statement, tiket sport), Cek Risky Level, tab **Rekening Member** (panel CS Tools), **Adjust Bulk** (Ctrl+D).
- **Account Listing / Admin Deposit / Admin Withdrawal** → CS Tools: Account Manager, Deposit satuan, Bulk saldo, QRISHOKI, Rekening Checker, ShopeePay.

Semua fitur baru jalan sesudah **login (ID + password)**. ID & password minta ke admin. Di kode cuma ada hash-nya.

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
