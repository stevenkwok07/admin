# WD CHECKER

Web **WD Checker multi web**: WD pending ≥ Rp 2.000.000 dari semua BO digabung jadi satu tabel (kolom **Web** di ujung), win/lose per betting type & provider, popup **Detail** (info member, rekening, Game Statement, Turn Over kayak halaman BO), **Rekening Member** (pilih web → cari member → nonaktifin / aktifin / hapus / tambah / ganti rekening), Cek Risky Level sport.

**Web:** https://stevenkwok07.github.io/admin/

Ekstensi yang sama juga masang **CS Tools** di halaman BO (Account Listing, Admin Deposit, Admin Withdrawal: Account Manager, Rekening Checker, Deposit satuan, Bulk saldo add & kurang, QRISHOKI, ShopeePay).

## Pasang (sekali per profile Chrome)

1. Download ZIP repo ini (Code → Download ZIP), lalu ekstrak.
2. Buka `chrome://extensions`, nyalain **Developer mode**.
3. Klik **Load unpacked**, pilih folder `ext`. (Ekstensi lama "WD Checker + CS Tools" / Tampermonkey CS Tools dimatiin biar nggak dobel.)
4. Buka web di atas (atau klik ikon ekstensi), login pakai ID & password dari admin.

Folder `ext` jangan dihapus atau dipindah setelah dipasang.

> ⚠ **Update ekstensi: JANGAN klik Remove.** Timpa isi folder `ext` pakai yang baru, terus klik ⟳ di `chrome://extensions`. Remove = daftar web + cookie di ekstensi ikut kehapus. (Daftar web dicadangin di web, bisa dipulihin pakai tombol ♻ Pulihkan, tapi cookie harus ditempel ulang.)

## Pakai

1. **＋ Tambah web** → isi Nama + **Link BO** (halaman BO mana aja).
2. **Login BO**
   - *Login profile Chrome ini*: BO udah login di profile ini.
   - *🍪 Cookie tempel*: BO login di profile lain. Di profile itu: buka BO → F12 → Network → klik request apa aja ke BO → Request Headers → copy isi **Cookie**, tempel di sini. Jangan Logout di profile itu (cookie ikut mati).
3. **💾 Simpan**. Chip web: hijau = kebaca, merah = belum login / error.
4. WD muncul otomatis (auto refresh). Klik judul kolom buat urutin. **▸ Detail** = popup; di popup klik judul kolom tabel (Win/Lose, Turnover, dll) buat urutin terbesar ↔ terkecil. Esc / klik luar = tutup.
5. **Rekening Member**: klik chip web → panel CS Tools asli web itu (tempel pesan staff, cari member, ganti nama, daftar rekening, tambah rekening). Kursor langsung di kotak tempel pesan.

Cookie disimpan di ekstensi (PC itu aja), nggak di web dan nggak di repo. Web cuma bisa baca halaman BO yang dipakai WD Checker + ubah rekening member + add / cut saldo (daftar halaman di `ext/background.js`).

6. **Saldo** (butuh ekstensi 3.2.0): klik chip web → pilih **Add** / **Cut** → tempel daftar member → cek tabelnya → Mulai. Nama web muncul di popup konfirmasi. Transaksi dicek + di-confirm otomatis di Instant; yang nggak cocok ditampilin buat dicek manual.

## Update

- **Web** (`index.html`, `app.css`, `net.js`, `app.js`): edit, naikin `?v=` di `index.html` dan `VERSI_WEB` di `app.js`, commit/push. GitHub Pages update 1–2 menit, semua PC tinggal refresh.
- **Ekstensi** (`ext/`): kalau butuh halaman BO baru / CS Tools diubah. CS Tools diedit di `userscript/WD-Checker-CS-Tools.user.js`, terus `node tools/build.js` (bikin ulang `ext/content.js`). Naikin `version` di `ext/manifest.json` + `VERSI_EXT_MIN` di `net.js`. Tiap PC download ulang folder `ext` lalu klik ⟳ di `chrome://extensions`.

## Isi

| File | Isi |
|---|---|
| `net.js` | akses BO lewat ekstensi + baca WD, Game Statement, Turn Over, rekening, Account Listing |
| `app.js`, `app.css`, `index.html` | tampilan |
| `cs-panel.js` | panel CS Tools buat tab Rekening Member (dibuat otomatis dari `userscript/` oleh `tools/build.js`) |
| `cs-saldo.js` | panel add / cut saldo buat tab Saldo (dibuat otomatis juga oleh `tools/build.js`) |
| `ext/` | ekstensi (ID tetap `mpopnpmfckpbocgfbmahnknnphnedkdp`): jembatan web + CS Tools di halaman BO |
| `userscript/` | sumber CS Tools (juga bisa dipasang di Tampermonkey) |

Login ID/password: yang disimpan cuma hash-nya. Ini pagar biar orang lain nggak asal pakai, bukan pengaman data BO.
