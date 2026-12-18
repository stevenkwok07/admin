// Dibuat otomatis dari userscript/WD-Checker-CS-Tools.user.js oleh tools/build.js — jangan diedit langsung.
// Panel add / cut saldo buat tab Saldo di web WD Checker. Balikin elemen panelnya.
window.csSaldoMount = function (ctx) {
"use strict";
const location = ctx.location, fetch = ctx.fetch, PW = window;
const confirm = (t) => window.confirm("WEB: " + ctx.nama + "\n\n" + t);   // nama web selalu kelihatan sebelum saldo dikirim
const CS = {
    // Ganti true kalau lagi debug: error yang biasanya diem bakal muncul di console (F12).
    DEBUG: false,
    // Panel UG: domainnya "ug...-admin" (ug-admin6.net, ug3b-admin.com, dll). Selain itu = GIGA.
    SITE: /(^|\.)ug[a-z0-9]*-admin/i.test(location.hostname) ? "ug" : "giga",
    // Antrian confirm bulk lebih tua dari ini dibuang (gak di-confirm), biar gak nyonfirm transaksi lain.
    QUEUE_MAX_AGE: 5 * 60 * 1000,
    // Hasil bulk yang belum sempat ditampilin, lebih tua dari ini dibuang.
    RESULT_MAX_AGE: 30 * 60 * 1000,
    // Deposit satuan di atas nominal ini minta konfirmasi dulu.
    BIG_AMOUNT: 10000000,
    saldo: null,  // helper saldo — diisi modul Bulk adjustment, dipakai Deposit satuan
};
CS.log = (...a) => { if (CS.DEBUG) console.warn("[CS Tools]", ...a); };
CS.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
CS.token = () => {
    const m = document.querySelector('meta[name="csrf-token"]');
    if (m) return m.getAttribute("content");
    const i = document.querySelector('input[name="_token"]');
    return i ? i.value : "";
};
CS.esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Logo brand website, diambil dari logo di pojok BO (beda tiap website).
// Balikin chip <div class=cls> berisi logo; kalau logonya gak ada / gagal kebuka, pakai nama brand (alt logo).
// Gak ada logo & gak ada nama -> null (gak nampilin apa-apa daripada salah brand).
CS.brandChip = (cls, fallbackSrc) => {
    const img0 = document.querySelector('.navbar-brand img, a.logo img, .logo img, img.logo, .navbar img[src*="logo" i]');
    const src = (img0 && img0.getAttribute("src") && img0.src) || fallbackSrc || "";
    const name = String((img0 && img0.alt) || "").trim();
    if (!src && !name) return null;
    const chip = document.createElement("div");
    chip.className = cls;
    const showName = () => {
        if (!name) { chip.remove(); return; }
        chip.innerHTML = "";
        const t = document.createElement("span");
        t.textContent = name.toUpperCase();
        chip.appendChild(t);
    };
    if (src) {
        const img = document.createElement("img");
        img.src = src;
        img.alt = name;
        img.addEventListener("error", showName);
        chip.appendChild(img);
    } else showName();
    return chip;
};
// Halaman login (sesi habis) biasanya balikin 200 HTML — jangan kebaca "sukses".
CS.looksLikeLogin = (html, url) => /\/login(\b|\/|\?|$)/i.test(url || "") || /<input[^>]+(type=["']?password|name=["']?password)/i.test(html || "");
// Baca angka saldo dari 2 format: "1,234,567.85" (en) & "1.234.567,85" (id).
//  - ada titik DAN koma  -> pemisah yang paling belakang = desimal
//  - cuma koma: 1 koma & bukan 3 digit di belakang -> desimal ("154,85"), selain itu ribuan
//  - cuma titik: lebih dari 1 titik -> ribuan ("1.234.567"), 1 titik -> desimal (kayak sebelumnya)
CS.parseMoney = (v) => {
    let s = String(v == null ? "" : v).trim().replace(/[^\d.,-]/g, "");
    if (!s) return 0;
    const neg = s.startsWith("-");
    s = s.replace(/-/g, "");
    const dot = s.lastIndexOf("."), com = s.lastIndexOf(",");
    let dec = "";
    if (dot > -1 && com > -1) dec = dot > com ? "." : ",";
    else if (com > -1) { if (s.split(",").length === 2 && s.length - com - 1 !== 3) dec = ","; }
    else if (dot > -1) { if (s.split(".").length === 2) dec = "."; }
    let n;
    if (dec) {
        const at = s.lastIndexOf(dec);
        n = parseFloat(s.slice(0, at).replace(/[.,]/g, "") + "." + s.slice(at + 1));
    } else n = parseFloat(s.replace(/[.,]/g, ""));
    if (isNaN(n)) return 0;
    return neg ? -n : n;
};
// Baca NOMINAL rupiah yang diketik staff (dipakai Deposit satuan & Bulk).
// Beda dari parseMoney: "50.000" = 50 ribu (bukan 50), plus dukung satuan rb / jt / k.
//   "50.000" / "50,000" / "50000"     -> 50000
//   "50.000,00" / "50,000.00"         -> 50000   (dulu satuan kebaca 5.000.000!)
//   "50000.00"                        -> 50000
//   "17jt" / "1,5jt" / "1.5 jt" / "9rb" -> 17000000 / 1500000 / 1500000 / 9000
CS.parseAmount = (v) => {
    const t = String(v == null ? "" : v).toLowerCase().replace(/\s+/g, "").replace(/^rp\.?/, "");
    const m = t.match(/^([\d.,]+)(k|rb|ribu|jt|juta|m)?$/);
    if (!m) return 0;
    const s = m[1], suf = m[2];
    const dot = s.lastIndexOf("."), com = s.lastIndexOf(",");
    let dec = "";
    if (dot > -1 && com > -1) dec = dot > com ? "." : ",";
    else {
        const ch = dot > -1 ? "." : com > -1 ? "," : "";
        // satu pemisah & bukan 3 digit di belakangnya = desimal ("1,5" / "50000.00"); selain itu ribuan
        if (ch) { const parts = s.split(ch); if (parts.length === 2 && parts[1].length !== 3) dec = ch; }
    }
    let n;
    if (dec) {
        const at = s.lastIndexOf(dec);
        n = parseFloat(s.slice(0, at).replace(/[.,]/g, "") + "." + s.slice(at + 1));
    } else n = parseFloat(s.replace(/[.,]/g, ""));
    if (!isFinite(n)) return 0;
    if (suf) n *= /^(jt|juta|m)$/.test(suf) ? 1000000 : 1000;
    return Math.round(n);
};

// Sisa sistem confirm lama (deposit satuan pindah halaman). Sekarang deposit satuan
// confirm di background, jadi key lama cukup dibersihin biar gak nyonfirm apa-apa.
try { localStorage.removeItem("csTools_pendingConfirm"); } catch (e) { CS.log(e); }
// Sisa fitur "Cek nama ke bank" yang udah dicabut: cache & setelannya dibersihin.
try { localStorage.removeItem("csTools_cekrekCache"); localStorage.removeItem("csTools_cekrekOn"); } catch (e) { CS.log(e); }
// Sisa pilihan skin & tema lama (sekarang cuma tema terang).
try { localStorage.removeItem("csTools_skin"); localStorage.removeItem("csTools_theme"); } catch (e) { CS.log(e); }

    // TEMA TERANG (putih + biru) — nimpa warna di semua bagian (CS Tools, Bulk, popup Satuan, notif, float confirm)
(function injectLightTheme() {
    if (document.getElementById("csLightTheme")) return;
    const st = document.createElement("style");
    st.id = "csLightTheme";
    st.textContent = `
/* ---- Warna dasar CS Tools ---- */
html #csToolsBox[data-theme="light"]{
  --cs-bg:#ffffff;--cs-content:#f4f7fb;--cs-panel:#ffffff;--cs-inset:#f6f8fb;--cs-raise:#eef2f7;
  --cs-line:#dfe5ee;--cs-line-soft:#e9eef5;
  --cs-text:#0f172a;--cs-muted:#5b6678;--cs-dim:#94a0b4;
  --cs-accent:#2563eb;--cs-accent-hover:#1d4ed8;--cs-on-accent:#ffffff;--cs-accent-ink:#1d4ed8;--cs-accent-soft:rgba(37,99,235,.10);
  --cs-accent-2:#0ea5e9;
  --cs-ok:#15803d;--cs-ok-soft:rgba(22,163,74,.10);
  --cs-bad:#dc2626;--cs-bad-soft:rgba(220,38,38,.08);
  --cs-warn:#b45309;--cs-warn-soft:rgba(217,119,6,.11);
  --cs-ok-line:rgba(22,163,74,.38);--cs-bad-line:rgba(220,38,38,.34);--cs-on-bad:#ffffff;
  --cs-ok-deep:rgba(22,163,74,.05);--cs-bad-deep:rgba(220,38,38,.045);
  --cs-shadow:0 24px 60px rgba(15,23,42,.14),0 2px 6px rgba(15,23,42,.06);
  border-color:#dfe5ee
}
html #csToolsBox[data-theme="light"] .cs-logo-chip{background:#0f172a;border-color:#0f172a}
html #csToolsBox[data-theme="light"] .panel{border:1px solid var(--cs-line-soft);box-shadow:0 1px 2px rgba(15,23,42,.04)}
html #csToolsBox[data-theme="light"] input,html #csToolsBox[data-theme="light"] select{background:var(--cs-inset);border-color:var(--cs-line)}
html #csToolsBox[data-theme="light"] input:hover,html #csToolsBox[data-theme="light"] select:hover{border-color:var(--cs-dim)}
html #csToolsBox[data-theme="light"] input:focus,html #csToolsBox[data-theme="light"] select:focus{border-color:var(--cs-accent);background:#fff;box-shadow:0 0 0 3px var(--cs-accent-soft)}
html #csToolsBox[data-theme="light"] input[type=checkbox],html #csToolsBox[data-theme="light"] input[type=radio]{accent-color:var(--cs-accent)}

/* ---- Chip bank: warna per bank tetap, pakai versi tua biar kebaca ---- */
html #csToolsBox[data-theme="light"] .rk-pill,html #csToolsBox[data-theme="light"] .rk-pill:hover{border-color:var(--pill-text-light,var(--cs-muted));color:var(--pill-text-light,var(--cs-muted))}
html #csToolsBox[data-theme="light"] .rk-pill:hover{box-shadow:0 0 0 2px var(--pill-border,var(--cs-line))}
html #csToolsBox[data-theme="light"] .rk-pill.active{background:var(--pill-active-bg,var(--cs-accent));border-color:var(--pill-active-bg,var(--cs-accent));color:var(--pill-active-text,#fff);box-shadow:0 0 0 2px #fff,0 0 0 4px var(--pill-active-bg,var(--cs-accent))}
html #csToolsBox[data-theme="light"] .rk-bank-pill,html #csToolsBox[data-theme="light"] .cs-rd-bank{border-color:var(--pill-text-light,var(--cs-line));color:var(--pill-text-light,var(--cs-muted))}

html #csToolsBox[data-theme="light"] .rk-toggle-btn.rk-to-off:hover,html #csToolsBox[data-theme="light"] .rk-toggle-btn.rk-to-on:hover{color:#fff;box-shadow:none}
html #csToolsBox[data-theme="light"] .rk-card.rk-selected{border-color:var(--cs-accent);box-shadow:0 0 0 1px var(--cs-accent),0 6px 18px var(--cs-accent-soft)}
html #csToolsBox[data-theme="light"] .rk-recent-tag{border-color:rgba(217,119,6,.5)}
html #csToolsBox[data-theme="light"] .rk-bank-item-v2.rk-recent-add,html #csToolsBox[data-theme="light"] .rk-bank-item-v2.rk-recent-fix{outline-color:rgba(217,119,6,.5)}
html #csToolsBox[data-theme="light"] .cs-auto-toggle:has(input:checked){color:var(--cs-accent-ink)}
html body #csDepBack,html body .bs-back{background:rgba(15,23,42,.28)}

/* ---- Notif (toast) ---- */
html body #csToastHost>div{background:#fff!important;color:#0f172a!important;box-shadow:0 12px 32px rgba(15,23,42,.16)!important}

/* ---- Tombol Bulk / Satuan ---- */
html body .bs-launch.bs-add{--bl:#2563eb;--bbg:#fff;--bhov:#eff6ff;--bink:#1d4ed8;--bsh:rgba(37,99,235,.22)}
html body .bs-launch.bs-kurang{--bl:#dc2626;--bbg:#fff;--bhov:#fef2f2;--bink:#dc2626;--bsh:rgba(220,38,38,.2)}

/* ---- Panel Bulk ---- */
html body .bs-panel.bs-add,html body .bs-panel.bs-kurang{
  --bg:#ffffff;--zebra:#f6f8fb;--inset:#f4f7fb;--raise:#eef2f7;--line:#dfe5ee;--line2:#e9eef5;
  --text:#0f172a;--muted:#5b6678;--dim:#94a0b4;--onAccent:#fff;
  --ok:#15803d;--okSoft:rgba(22,163,74,.10);--bad:#dc2626;--badSoft:rgba(220,38,38,.08);--warn:#b45309;--warnSoft:rgba(217,119,6,.11);
  box-shadow:0 30px 80px rgba(15,23,42,.2)}
html body .bs-panel.bs-add{--accent:#2563eb;--accent2:#0ea5e9;--accentH:#1d4ed8;--accentInk:#1d4ed8;--accentSoft:rgba(37,99,235,.10);--dotc:#2563eb}
html body .bs-panel.bs-kurang{--accent:#dc2626;--accent2:#f97316;--accentH:#b91c1c;--accentInk:#b91c1c;--accentSoft:rgba(220,38,38,.08);--dotc:#dc2626}
html body .bs-panel .warnbar::before{color:#fff}
html body .bs-panel .presets button.bs-colored{filter:none}
html body .bs-panel .presets button.bs-tier-bronze{color:#9a5a1c}
html body .bs-panel .presets button.bs-tier-silver{color:#475569}
html body .bs-panel .presets button.bs-tier-gold{color:#8a6410}

/* ---- Float confirm di Instant ---- */
html body .bs-float.bs-add,html body .bs-float.bs-kurang{background:#fff;color:#0f172a;border:1px solid #dfe5ee;box-shadow:0 24px 56px rgba(15,23,42,.18)}
html body .bs-float .fh{border-bottom-color:#e9eef5}
html body .bs-float.bs-add .fp{color:#1d4ed8}
html body .bs-float.bs-kurang .fp{color:#dc2626}
html body .bs-float .s-ok{background:rgba(22,163,74,.1);color:#15803d}
html body .bs-float .s-wait{background:#f4f7fb;color:#5b6678}
html body .bs-float .s-skip{background:rgba(217,119,6,.12);color:#b45309}
html body .bs-float .s-fail{background:rgba(220,38,38,.1);color:#dc2626}
html body .bs-float .fwhy{color:#b45309}
html body .bs-float .fwhy.fail{color:#dc2626}

/* ---- Popup SELESAI ---- */
html body #bulkDonePopup{background:rgba(15,23,42,.3)!important}
html body #bulkDonePopup #bdp-ok{color:#fff!important}
`;
    document.head.appendChild(st);
})();
CS.token = () => "web";   // token aslinya diisi fetchWeb (app.js), sesuai web panel ini
CS.brandChip = (cls) => { const c = document.createElement("div"); c.className = cls; const t = document.createElement("span"); t.textContent = ctx.nama; c.appendChild(t); return c; };
(function () {
    "use strict";

    const SITE = CS.SITE;
    const path = location.pathname;
    const isDepositPage = /\/admin_deposit(\/|$)/.test(path);
    const isWithdrawalPage = /\/admin_withdrawal(\/|$)/.test(path);
    const isInstantPage = /instant_transaction|instanttransaction/.test(path);
    const MODE = isDepositPage ? "add" : isWithdrawalPage ? "kurang" : null;

    const INSTANT_URL = SITE === "ug" ? "/instanttransaction" : "/transactions/instant_transaction";
    // endpoint ajax daftar instant transaction (buat confirm background, tanpa pindah halaman)
    const INSTANT_AJAX = SITE === "ug" ? "/new_instanttransaction/ajax" : "/transactions/new_instant_transaction/ajax";
    // Batas member sekali jalan. Bisa diubah di panel (kolom "Maks member sekali jalan"),
    // disimpan di browser per link panel. Default 15, paling banyak MAX_LIMIT.
    const MAX_KEY = "bulkSaldo_maxMembers";
    const MAX_DEFAULT = 15;
    const MAX_LIMIT = 100;
    let MAX_MEMBERS = (() => {
        try {
            const n = parseInt(localStorage.getItem(MAX_KEY), 10);
            return n >= 1 && n <= MAX_LIMIT ? n : MAX_DEFAULT;
        } catch (e) { return MAX_DEFAULT; }
    })();
    // QRISHOKI add saldo punya batas sendiri (kolom "Maks ID sekali jalan" di panel QRISHOKI),
    // disimpan terpisah jadi gak ngubah batas Bulk. Belum pernah diset -> ikut batas Bulk (kayak sebelumnya).
    const MAX_KEY_QRIS = "bulkSaldo_qrisMaxMembers";
    let MAX_QRIS = (() => {
        try {
            const n = parseInt(localStorage.getItem(MAX_KEY_QRIS), 10);
            return n >= 1 && n <= MAX_LIMIT ? n : MAX_MEMBERS;
        } catch (e) { return MAX_MEMBERS; }
    })();

    const ENDPOINTS = {
        depositForm: "/admin_deposit_form",
        withdrawalForm: "/admin_Withdrawal_form",
        saveDeposit: "/save_admin_deposit_excel",
        saveWithdrawal: "/save_admin_withdrawal",
        saveDepositSingle: "/save_admin_deposit",   // form deposit biasa (QRISHOKI, tanpa Adjustment)
    };

    const QUEUE_KEY = "bulkSaldo_queue";
    const RESULT_KEY = "bulkSaldo_result";

    const sleep = CS.sleep;
    function token() { return CS.token(); }
    function esc(s) { return CS.esc(s); }
    function fmt(v) {
        const n = parseInt(String(v).replace(/[^\d]/g, ""), 10);
        if (!n && n !== 0) return "";
        return n.toLocaleString("id-ID");   // titik ribuan, tanpa desimal: 17.000.000
    }
    // Parser nominal dipakai bareng Deposit satuan (lihat CS.parseAmount di atas)
    const parseAmount = CS.parseAmount;
    // TID UG = angka polos 9+ digit tanpa titik/koma (169083166) -> BUKAN nominal, masuk reason
    function isTidToken(tok) { return /^\d{9,}$/.test(String(tok || "").trim()); }
    // TID qrishoki = UUID (01a1f4d5-715d-57af-4a04-a1d97e668ba2) -> masuk kolom Ref No, bukan member baru
    function isUuidToken(tok) { return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(tok || "").trim()); }
    function isAmountToken(tok) {
        if (isTidToken(tok)) return false;
        return /^[\d.,]+\s*(k|rb|ribu|jt|juta|m)?$/i.test(String(tok || "").replace(/^rp\.?/i, "").trim()) && parseAmount(tok) > 0;
    }
    function looksLikeUserId(s) { return /^[A-Z0-9]{8,}$/.test(s) && !/[a-z]/.test(s); }

    const CMD_WORDS = new Set([
        "ADD", "WD", "WITHDRAW", "WITHDRAWAL", "TARIK", "KURANG", "KURANGI", "POTONG", "TAMBAH", "DEPO", "DEPOSIT",
        "ID", "USER", "USERNAME", "UNAME", "NOMINAL", "JUMLAH", "RP", "IDR", "SALDO", "CREDIT", "KREDIT",
        "UTK", "UNTUK", "KE", "AN", "A/N",
    ]);
    // Kata yang PASTI label (gak mungkin jadi awal alasan) -> boleh dibuang di depan baris.
    // Kata lain (WD, ADD, SALDO, ...) cuma dibuang kalau langsung diikuti nominal, biar
    // alasan kayak "WD GAGAL" / "SALDO NYANGKUT" gak kepotong.
    const PURE_LABELS = new Set(["ID", "USER", "USERNAME", "UNAME", "NOMINAL", "JUMLAH", "RP", "IDR", "UTK", "UNTUK", "KE", "AN", "A/N"]);
    const cmdKey = (t) => String(t).toUpperCase().replace(/[^A-Z/]/g, "");
    // Cuma kata huruf doang yang dianggap label ("WD", "ADD", "ID"). Username yang ada angkanya
    // ("user1", "an88", "wd77") dulu kebaca label & barisnya kebuang -> sekarang tetap jadi username.
    const isCmd = (t) => /^[A-Za-z\/]+\.?$/.test(String(t)) && CMD_WORDS.has(cmdKey(t));

    // Label di depan nilai ("ID :", "ADD : 25,000", "NOMINAL - 50000").
    // Cuma dibuang kalau ada ":" / "=" (atau "-" sebelum angka) sesudahnya.
    // Dulu kata-kata ini dibuang DI MANA AJA, jadi "WD GAGAL, KEMBALIKAN SALDO MEMBER" jadi "GAGAL, KEMBALIKAN".
    const LABEL_WORDS = "ID|USER(?:NAME)?|UNAME|MEMBER|AKUN|NOMINAL|JUMLAH|NOM|ADD|WD|TAMBAH|KURANG|POTONG|DEPO(?:SIT)?|SALDO|CREDIT|KREDIT|RP|IDR";
    const LABELS = new RegExp("\\b(?:" + LABEL_WORDS + ")\\b\\s*(?:[:=]|-(?=\\s*\\d))\\s*", "gi");

    // paste -> array {input, amount, reason, bad}
    // Tahan berbagai format staff:
    //   "cuki22 100.000 INVALID"        (username nominal alasan)
    //   "jonwinner1 - 17 jt"            (satuan kepisah spasi -> 17.000.000)
    //   "ID :melisa44 / ADD : 25,000 / only approve"  (label + baris kepisah)
    //   "gebastian / 203.000 / 169083166"  (UG: TID angka polos -> jadi alasan)
    //   "pukimayy / 101.000 / 0GA1B06ae4c39536acc"  (GIGA: TID huruf+angka -> jadi alasan)
    // keepCase = true (mode QRISHOKI): kolom ke-4 = TID, huruf besar/kecil gak diubah
    function parseFlexible(text, defReason, keepCase) {
        const up = (s) => (keepCase ? s : s.toUpperCase());
        let raw = String(text || "");

        // 1. Gabung "17 jt" / "9 rb" jadi "17jt" biar kebaca satu nominal (BUKAN 17 doang).
        raw = raw.replace(/(\d)\s+(jt|juta|rb|ribu|k|m)\b/gi, "$1$2");

        const rawLines = raw.split(/\r?\n/);
        const rows = [];
        let cur = null;
        const push = () => {
            if (!cur) return;
            const reason = up(cur.reasonParts.join(" ").trim() || defReason || "").trim();
            rows.push({ input: cur.input, amount: cur.amount, reason, bad: !cur.input || !cur.amount, ownReason: !!cur.reasonParts.join("").trim() });
            cur = null;
        };
        // Alasan yang nyasar sendirian di bawah member yang udah lengkap ("only approve" habis baris kosong)
        const REASON_START = /^(ONLY|APPROVE|APPROVED|APROVE|ACC|OK|OKE|DONE|CONFIRM|CONFIRMED)$/i;
        // Koma di antara angka ("25,000" / "1,5jt") gak dipakai buat misah token.
        const tokenize = (line) => line
            .replace(/\s\/\s/g, " ")
            .replace(/^\d+[.)]\s+/, "")
            .replace(LABELS, " ")
            .split(/[\s;|=:\t]+|,(?!\d)|(?<!\d),/).filter(Boolean);

        for (let li = 0; li < rawLines.length; li++) {
            const trimmed = rawLines[li].trim();
            if (!trimmed) {
                // Baris kosong: cuma nutup member kalau udah lengkap (ada input + amount).
                // Kalau belum lengkap (mis. abis "ID :melisa44", nunggu "ADD : ..."), JANGAN nutup —
                // biar format berjarak (ID / ADD / alasan kepisah baris kosong) tetap satu member.
                if (cur && cur.input && cur.amount) push();
                continue;
            }
            let toks = tokenize(trimmed);
            if (toks.length === 1 && isCmd(toks[0])) continue;   // baris cuma "WD" / "ADD"
            while (toks.length > 1 && isCmd(toks[0]) && (PURE_LABELS.has(cmdKey(toks[0])) || isAmountToken(toks[1]))) toks.shift();
            if (!toks.length) continue;

            // Baris yang diawali label "ID"/"USER"/"MEMBER"/"AKUN" = penanda MEMBER BARU.
            // Tutup member sebelumnya biar "only approve" gak ketelen ke member berikut.
            const startsWithIdLabel = /^\s*(ID|USER(?:NAME)?|UNAME|MEMBER|AKUN)\b\s*[:\-=]/i.test(trimmed);
            if (startsWithIdLabel && cur) push();

            if (isAmountToken(toks[0])) {
                // baris ini mulai dengan nominal (mis. "ADD : 25,000" setelah label dibuang)
                if (!cur) { cur = { input: "", amount: parseAmount(toks[0]), reasonParts: toks.slice(1) }; continue; }
                if (!cur.amount) { cur.amount = parseAmount(toks[0]); if (toks.length > 1) cur.reasonParts.push(toks.slice(1).join(" ")); }
                else { push(); cur = { input: "", amount: parseAmount(toks[0]), reasonParts: toks.slice(1) }; }
                continue;
            }
            const hasInline = toks.some((t) => isAmountToken(t));
            if (hasInline) {
                push();
                const input = toks[0];
                let amount = 0, at = -1;
                for (let i = 1; i < toks.length; i++) { if (isAmountToken(toks[i])) { amount = parseAmount(toks[i]); at = i; break; } }
                cur = { input, amount, reasonParts: at > 0 ? [toks.slice(at + 1).join(" ")] : [] };
                push();
                continue;
            }
            // baris cuma teks (username, alasan kayak "only approve", atau TID)
            const last = rows[rows.length - 1];
            if (!cur && last && last.input && last.amount && !last.ownReason && (REASON_START.test(toks[0]) || isTidToken(toks[0]) || isUuidToken(toks[0]))) {
                last.reason = up(trimmed); last.ownReason = true; continue;
            }
            if (!cur) cur = { input: toks[0], amount: 0, reasonParts: toks.slice(1).length ? [toks.slice(1).join(" ")] : [] };
            else if (!cur.input) { cur.input = toks[0]; if (toks.slice(1).length) cur.reasonParts.push(toks.slice(1).join(" ")); }
            else if (!cur.amount) { push(); cur = { input: toks[0], amount: 0, reasonParts: toks.slice(1).length ? [toks.slice(1).join(" ")] : [] }; }
            else cur.reasonParts.push(trimmed);   // udah lengkap, sisanya = alasan (mis. "only approve" / TID)
        }
        push();
        // Buang baris "sampah": alasan nyasar yang kepisah dari membernya di format berjarak
        // (mis. "only approve" sendirian). Kata-kata alasan umum tanpa nominal = bukan member.
        const REASON_ONLY = /^(ONLY|APPROVE|APPROVED|APROVE|ACC|OK|OKE|DONE|CONFIRM|CONFIRMED)$/i;
        return rows.filter((r) => {
            if (r.input && r.amount) return true;               // member lengkap
            if (!r.input && !r.amount) return false;            // kosong total
            if (r.input && !r.amount && REASON_ONLY.test(r.input)) return false; // "only" dkk
            return true;                                        // sisanya biarin (biar staff lihat yang belum lengkap)
        });
    }

    function keyFor(input, mode) {
        if (mode === "user_name") return "user_name";
        if (mode === "agent_id") return "agent_id";
        return looksLikeUserId(input) ? "agent_id" : "user_name";
    }
    // Mode Auto: coba tebakan pertama, kalau gak ketemu coba jenis satunya.
    // Username kapital semua (FIZISTORE88) dulu kebaca User ID terus gak ketemu.
    function keysFor(input, mode) {
        if (mode === "user_name" || mode === "agent_id") return [mode];
        const first = keyFor(input, "auto");
        return [first, first === "agent_id" ? "user_name" : "agent_id"];
    }
    const keyLabel = (k) => (k === "agent_id" ? "User ID" : "Username");
    async function resolveMemberAny(input, mode) {
        let r = null;
        for (const k of keysFor(input, mode)) {
            r = await resolveMember(input, k);
            if (r.ok) return Object.assign(r, { key: k });
        }
        return Object.assign(r || { ok: false }, { tried: keysFor(input, mode).map(keyLabel).join(" & ") });
    }
    async function fetchBalanceAny(input, mode) {
        for (const k of keysFor(input, mode)) {
            const b = await fetchBalance(input, k);
            if (b !== null) return b;
        }
        return null;
    }

    // Format saldo sesuai tampilan panel: titik ribuan + koma desimal ala Indonesia.
    function fmtBal(n) {
        if (n === null || n === undefined || isNaN(n)) return "?";
        const num = Number(n);
        return num.toLocaleString("id-ID", { maximumFractionDigits: 2 });
    }

    // Ambil saldo Game member. Form withdrawal selalu keluarin #game_credit_balance,
    // jadi dipakai buat dua mode (add & kurang). Balikin angka, atau null kalau gagal.
    async function fetchBalance(input, key) {
        const url = ENDPOINTS.withdrawalForm + "/" + encodeURIComponent(input) + "?key=" + encodeURIComponent(key);
        try {
            const res = await fetch(url, { credentials: "same-origin", headers: { "X-Requested-With": "XMLHttpRequest" } });
            const text = await res.text();
            if (text.trim().startsWith("{")) { try { const j = JSON.parse(text.trim()); if (j.status === 0) return null; } catch (e) { CS.log(e); } }
            const doc = new DOMParser().parseFromString(text, "text/html");
            const balEl = doc.querySelector("#game_credit_balance");
            if (!balEl) return null;
            return CS.parseMoney(balEl.value);
        } catch (e) {
            return null;
        }
    }

    async function resolveMember(input, key) {
        if (MODE === "add") {
            const fd = new FormData();
            fd.append("user_search_data", input);
            fd.append("key", key);
            fd.append("files", "");
            let res;
            try { res = await fetch(ENDPOINTS.depositForm, { method: "POST", body: fd, credentials: "same-origin", headers: { "X-CSRF-TOKEN": token(), "X-Requested-With": "XMLHttpRequest" } }); }
            catch (e) { return { ok: false, message: "gagal koneksi ke panel" }; }
            const text = await res.text();
            if (text.trim().startsWith("{")) { try { const j = JSON.parse(text.trim()); if (j.status === 0) return { ok: false, message: j.message || "member gak ketemu" }; } catch (e) { CS.log(e); } }
            const doc = new DOMParser().parseFromString(text, "text/html");
            const idEl = SITE === "ug" ? (doc.querySelector("#player_id") || doc.querySelector("#player_agent_id")) : doc.querySelector("#agent_id");
            const id = idEl ? String(idEl.value || "").trim() : "";
            const uname = (doc.querySelector("#user_name") ? doc.querySelector("#user_name").value : "").trim();
            if (!id) return { ok: false, message: "member gak ketemu" };
            return { ok: true, id, username: uname || input, balance: 0 };
        } else {
            const url = ENDPOINTS.withdrawalForm + "/" + encodeURIComponent(input) + "?key=" + encodeURIComponent(key);
            let res;
            try { res = await fetch(url, { credentials: "same-origin", headers: { "X-Requested-With": "XMLHttpRequest" } }); }
            catch (e) { return { ok: false, message: "gagal koneksi ke panel" }; }
            const text = await res.text();
            if (text.trim().startsWith("{")) { try { const j = JSON.parse(text.trim()); if (j.status === 0) return { ok: false, message: j.message || "member gak ketemu" }; } catch (e) { CS.log(e); } }
            const doc = new DOMParser().parseFromString(text, "text/html");
            const idEl = doc.querySelector("#player_id");
            const id = idEl ? String(idEl.value || "").trim() : "";
            const uname = (doc.querySelector("#user_name") ? doc.querySelector("#user_name").value : "").trim();
            const balEl = doc.querySelector("#game_credit_balance");
            const balance = balEl ? CS.parseMoney(balEl.value) : 0;
            if (!id) return { ok: false, message: "member gak ketemu" };
            return { ok: true, id, username: uname || input, balance };
        }
    }

    function buildDepositIdArray(ids) {
        return SITE === "ug" ? JSON.stringify(ids.map((x) => parseInt(x, 10))) : JSON.stringify(ids.map(String));
    }
    async function submitDepositGroup(ids, amount, reason) {
        const fd = new FormData();
        fd.append("adjustment", "1"); fd.append("multiple", "1");
        fd.append("deposit_amount", String(amount)); fd.append("player_id", buildDepositIdArray(ids)); fd.append("reason", reason);
        let res;
        try { res = await fetch(ENDPOINTS.saveDeposit, { method: "POST", body: fd, credentials: "same-origin", headers: { "X-CSRF-TOKEN": token(), "X-Requested-With": "XMLHttpRequest" } }); }
        // Koneksi putus BELUM TENTU gagal (server bisa udah proses). Ditandai "uncertain",
        // nanti dicek ke Instant dulu sebelum dianggap gagal.
        catch (e) { return { ok: false, uncertain: true, message: "koneksi putus" }; }
        let j = null; try { j = await res.clone().json(); } catch (e) { CS.log(e); }
        if (j && j.status === 1) return { ok: true, message: j.message || "" };
        if (!j) {
            let txt = ""; try { txt = await res.clone().text(); } catch (e) { CS.log(e); }
            if (CS.looksLikeLogin(txt, res.url) || res.status === 401 || res.status === 419) return { ok: false, message: "sesi habis, login ulang dulu" };
            // 5xx / gateway timeout: server bisa aja udah nyimpen
            if (res.status >= 500) return { ok: false, uncertain: true, message: "server error HTTP " + res.status };
        }
        return { ok: false, message: (j && j.message) || ("HTTP " + res.status) };
    }
    async function submitWithdrawal(playerId, amount, reason) {
        const fd = new FormData();
        fd.append("_token", token()); fd.append("wallet_type", "0"); fd.append("player_id", playerId);
        fd.append("adjustment", "1"); fd.append("amount", String(amount)); fd.append("reason", reason);
        let res;
        // redirect:"manual" -> JANGAN ikutin redirect. Withdrawal GIGA sukses = 302 ke /admin_withdrawal.
        try { res = await fetch(ENDPOINTS.saveWithdrawal, { method: "POST", body: fd, credentials: "same-origin", redirect: "manual", headers: { "X-CSRF-TOKEN": token(), "X-Requested-With": "XMLHttpRequest" } }); }
        catch (e) { return { ok: false, uncertain: true, message: "koneksi putus" }; }
        if (res.status === 401 || res.status === 419) return { ok: false, message: "sesi habis, login ulang dulu" };
        // opaqueredirect (type) atau status 0/3xx = server nge-redirect = kemungkinan SUKSES.
        // Tetap diverifikasi ke Instant setelah semua submit (lihat verifySubmitted).
        if (res.type === "opaqueredirect" || res.status === 0 || (res.status >= 300 && res.status < 400)) return { ok: true, message: "" };
        const ct = res.headers.get("content-type") || "";
        if (ct.includes("application/json")) { let j = null; try { j = await res.clone().json(); } catch (e) { CS.log(e); } if (j && (j.status === 0 || j.error)) return { ok: false, message: j.message || "ditolak server" }; return { ok: true, message: "" }; }
        // 200 tanpa redirect: cek teks error yang jelas, selain itu anggap ok
        let txt = ""; try { txt = await res.clone().text(); } catch (e) { CS.log(e); }
        if (CS.looksLikeLogin(txt, res.url)) return { ok: false, message: "sesi habis, login ulang dulu" };
        if (res.status >= 500) return { ok: false, uncertain: true, message: "server error HTTP " + res.status };
        if (/already\s*(approved|rejected|process)|sudah\s*(diproses|approved)|insufficient|saldo\s*(kurang|tidak cukup)/i.test(txt)) {
            const m = txt.match(/([^<>]*already[^<>]*|[^<>]*insufficient[^<>]*|[^<>]*sudah diproses[^<>]*)/i);
            return { ok: false, message: (m ? m[0].trim().slice(0, 60) : "ditolak server") };
        }
        return { ok: res.ok, message: res.ok ? "" : ("HTTP " + res.status) };
    }

    /* ---------------- QRISHOKI ADD SALDO ----------------
       Sama kayak add saldo biasa, tapi Adjustment TIDAK dicentang:
       Deposit Method = Bank, Sender = rekening pertama member, Bank = QRISHOKI,
       No Promotion, Reference No = TID qrishoki, Reason kosong.
       Kirim ke /save_admin_deposit (form biasa), lalu confirm di Instant kayak Bulk. */
    async function fetchDepositForm(input, key) {
        const fd = new FormData();
        fd.append("user_search_data", input);
        fd.append("key", key);
        fd.append("files", "");
        let res;
        try { res = await fetch(ENDPOINTS.depositForm, { method: "POST", body: fd, credentials: "same-origin", headers: { "X-CSRF-TOKEN": token(), "X-Requested-With": "XMLHttpRequest" } }); }
        catch (e) { return { ok: false, message: "gagal koneksi ke panel" }; }
        const text = await res.text();
        if (text.trim().startsWith("{")) { try { const j = JSON.parse(text.trim()); if (j.status === 0) return { ok: false, message: j.message || "member gak ketemu" }; } catch (e) { CS.log(e); } }
        if (CS.looksLikeLogin(text, res.url) || res.status === 401 || res.status === 419) return { ok: false, message: "sesi habis, login ulang dulu" };
        return { ok: true, html: text };
    }
    async function resolveQris(input, key) {
        const r = await fetchDepositForm(input, key);
        if (!r.ok) return r;
        const doc = new DOMParser().parseFromString(r.html, "text/html");
        const idEl = SITE === "ug" ? (doc.querySelector("#player_id") || doc.querySelector("#player_agent_id")) : doc.querySelector("#agent_id");
        const id = idEl ? String(idEl.value || "").trim() : "";
        const uname = (doc.querySelector("#user_name") ? doc.querySelector("#user_name").value : "").trim();
        if (!id) return { ok: false, message: "member gak ketemu" };
        return { ok: true, id, username: uname || input, html: r.html };
    }
    async function resolveQrisAny(input, mode) {
        let r = null;
        for (const k of keysFor(input, mode)) {
            r = await resolveQris(input, k);
            if (r.ok) return Object.assign(r, { key: k });
            if (/sesi habis|koneksi/i.test(r.message || "")) break;
        }
        return Object.assign(r || { ok: false }, { tried: keysFor(input, mode).map(keyLabel).join(" & ") });
    }

    // Isi form deposit persis kayak staff isi manual, dari HTML form hasil Search.
    // Field yang disabled / checkbox gak dicentang gak ikut (sama kayak browser).
    async function buildQrisPayload(html, amount, ref) {
        const doc = new DOMParser().parseFromString("<!doctype html><html><body>" + html + "</body></html>", "text/html");
        const fd = new FormData();
        doc.querySelectorAll("input[name], select[name], textarea[name]").forEach((el) => {
            if (el.disabled || el.hasAttribute("disabled")) return;
            const type = String(el.getAttribute("type") || "").toLowerCase();
            if ((type === "checkbox" || type === "radio") && !el.hasAttribute("checked")) return;
            if (["file", "submit", "button", "image", "reset"].includes(type)) return;
            fd.append(el.name, el.value == null ? "" : String(el.value));
        });
        // Adjustment JANGAN dicentang (ini bedanya sama add saldo biasa)
        fd.delete("adjustment"); fd.delete("commisisonAdjustment"); fd.delete("bonus_credit");

        const method = doc.querySelector("#deposit_method");
        if (!method || !Array.from(method.options).some((o) => o.value === "5")) return { ok: false, message: "form gak punya Deposit Method Bank" };
        fd.set("deposit_method", "5");

        // Sender = rekening pertama yang terdaftar di akun member
        const sender = doc.querySelector("#sender_bank_id");
        const sOpt = sender ? Array.from(sender.options).find((o) => String(o.value || "").trim()) : null;
        if (!sOpt) return { ok: false, message: "member belum punya rekening / e-wallet terdaftar (Sender kosong)" };
        fd.set("sender_bank_id", sOpt.value);
        const senderLabel = sOpt.textContent.replace(/\s+/g, " ").trim();

        let min = 0, max = 0;
        if (SITE === "ug") {
            // UG: pilih Bank QRISHOKI, terus Account No diambil dari /accnameajax (sama kayak dropdown aslinya)
            const bankSel = doc.querySelector("select#bank_id");
            const bOpt = bankSel ? Array.from(bankSel.options).find((o) => /^\s*QRISHOKI\s*$/i.test(o.textContent)) : null;
            if (!bOpt) return { ok: false, message: "QRISHOKI gak ada di pilihan Bank" };
            fd.set("bank_id", bOpt.value);
            const qm = String(html).match(/accnameajax\/'\s*\+\s*codeid\s*\+\s*'\?([^'"]*)'/);
            if (!qm) return { ok: false, message: "gak bisa baca daftar Account No (form panel berubah?)" };
            let data = null;
            try {
                const res = await fetch("/accnameajax/" + encodeURIComponent(bOpt.value) + "?" + qm[1], { credentials: "same-origin", headers: { "X-Requested-With": "XMLHttpRequest" } });
                data = await res.json();
            } catch (e) { return { ok: false, message: "gagal ambil Account No QRISHOKI" }; }
            const list = Array.isArray(data) ? data : Object.values(data || {});
            const acc = list.find((a) => a && /QRISHOKI/i.test(String(a.bankset_acc_no) + " " + String(a.bankset_acc_name))) || list[0];
            if (!acc || acc.bankset_id == null) return { ok: false, message: "Account No QRISHOKI kosong" };
            fd.set("account_no", String(acc.bankset_id));
            const rg = acc.amount_range || {};
            min = parseAmount(rg.min); max = parseAmount(rg.max);
        } else {
            // GIGA: Bank = new_method_id "QRISHOKI*-*QRISHOKI*-*<id>"
            const bankSel = doc.querySelector("select#bank");
            const bOpt = bankSel ? Array.from(bankSel.options).find((o) => /^QRISHOKI\*-\*/i.test(o.value) || /^\s*QRISHOKI\b/i.test(o.textContent)) : null;
            if (!bOpt || !bOpt.value) return { ok: false, message: "QRISHOKI gak ada di pilihan Bank" };
            fd.set("new_method_id", bOpt.value);
            min = parseAmount(bOpt.getAttribute("data-min")); max = parseAmount(bOpt.getAttribute("data-max"));
        }
        if (min && amount < min) return { ok: false, message: `nominal di bawah minimal QRISHOKI (${fmt(min)})` };
        if (max && amount > max) return { ok: false, message: `nominal di atas maksimal QRISHOKI (${fmt(max)})` };

        fd.set("promotion_id", "");          // No Promotion
        fd.set("promo_or_subsidy", "0");
        fd.set("promotion_subsidi", "0");
        fd.set("deposit_amount", String(amount));   // tanpa koma, sama kayak waktu form disubmit
        fd.set("reference_no", ref || "");
        fd.set("reason", "");                // Reason selalu kosong
        fd.set("_token", token());
        return { ok: true, fd, sender: senderLabel };
    }

    // Pesan notif dari halaman hasil submit (swal / toast / alert). Dibandingin sama halaman biasa (baseline)
    // biar notif bawaan layout (mis. "Multiple Login") gak kebaca.
    function parseFlash(html) {
        const out = [];
        const s = String(html || "");
        let m;
        const reSwal = /swal\(\s*(["'`])([^"'`]*)\1\s*,\s*(["'`])([^"'`]*)\3\s*,\s*(["'`])(success|error|warning|info)\5/gi;
        while ((m = reSwal.exec(s))) out.push({ type: m[6].toLowerCase(), msg: (m[4] || m[2]).trim() });
        const reObj = /(?:swal|Swal\.fire)\(\s*\{([\s\S]{0,600}?)\}\s*\)/g;
        while ((m = reObj.exec(s))) {
            const body = m[1];
            const get = (k) => { const x = body.match(new RegExp(k + `\\s*:\\s*(["'\`])([^"'\`]*)\\1`)); return x ? x[2] : ""; };
            const type = (get("icon") || get("type")).toLowerCase();
            const msg = get("text") || get("title");
            if (type && msg) out.push({ type, msg });
        }
        const reToast = /\$\.toast\(\s*\{([\s\S]{0,600}?)\}\s*\)/g;
        while ((m = reToast.exec(s))) {
            const body = m[1];
            const get = (k) => { const x = body.match(new RegExp(k + `\\s*:\\s*(["'\`])([^"'\`]*)\\1`)); return x ? x[2] : ""; };
            const type = get("icon").toLowerCase();
            const msg = get("text") || get("heading");
            if (type && msg) out.push({ type, msg });
        }
        const reTm = /toastMessage\(\s*(["'`])([^"'`]*)\1\s*,\s*(["'`])([^"'`]*)\3\s*,\s*[^,]*,\s*(["'`])(\w+)\5/g;
        while ((m = reTm.exec(s))) out.push({ type: m[6].toLowerCase(), msg: (m[4] || m[2]).trim() });
        try {
            const doc = new DOMParser().parseFromString(s, "text/html");
            doc.querySelectorAll(".alert-danger, .alert-success, .alert-warning, .invalid-feedback").forEach((el) => {
                const msg = el.textContent.replace(/\s+/g, " ").replace(/^×\s*/, "").trim();
                if (msg) out.push({ type: el.classList.contains("alert-success") ? "success" : "error", msg });
            });
        } catch (e) { CS.log(e); }
        return out.map((x) => ({ type: x.type === "danger" || x.type === "warning" ? "error" : x.type, msg: x.msg.slice(0, 160) }));
    }
    async function flashBaseline() {
        try {
            const res = await fetch("/admin_deposit", { credentials: "same-origin" });
            return new Set(parseFlash(await res.text()).map((x) => x.type + "|" + x.msg));
        } catch (e) { return new Set(); }
    }

    // Balikin { hard } = pasti gak kesimpen (sesi habis / validasi ditolak),
    // selain itu tetap dicek ke Instant + saldo (server bisa aja udah nyimpen).
    async function submitQrisDeposit(fd, baseline) {
        let res;
        try { res = await fetch(ENDPOINTS.saveDepositSingle, { method: "POST", body: fd, credentials: "same-origin", headers: { "X-CSRF-TOKEN": token(), "X-Requested-With": "XMLHttpRequest" } }); }
        catch (e) { return { uncertain: true, message: "koneksi putus" }; }
        if (res.status === 401 || res.status === 419) return { hard: true, message: "sesi habis, login ulang dulu (belum kekirim)" };
        const ct = res.headers.get("content-type") || "";
        if (ct.includes("application/json")) {
            let j = null; try { j = await res.json(); } catch (e) { CS.log(e); }
            if (res.status === 422) {
                const errs = j && j.errors ? Object.values(j.errors).flat().join(", ") : "";
                return { hard: true, message: "ditolak panel: " + (errs || (j && j.message) || "data gak valid") };
            }
            if (j && (j.status === 0 || j.error)) return { error: true, message: j.message || "ditolak server" };
            return { message: (j && j.message) || "" };
        }
        if (res.status >= 500) return { uncertain: true, message: "server error HTTP " + res.status };
        let txt = ""; try { txt = await res.text(); } catch (e) { CS.log(e); }
        if (CS.looksLikeLogin(txt, res.url)) return { hard: true, message: "sesi habis, login ulang dulu (belum kekirim)" };
        // Habis submit panel nge-redirect ke halaman lain (bisa Instant), yang punya notif bawaan sendiri
        // (mis. "Quick Withdraw System Error!"). Halaman tujuan itu dibuka sekali lagi buat pembanding,
        // jadi yang kebaca cuma notif yang beneran muncul gara-gara submit ini.
        const skip = new Set(baseline);
        try {
            if (res.url && !/save_admin_deposit/i.test(res.url)) {
                const again = await fetch(res.url, { credentials: "same-origin" });
                parseFlash(await again.text()).forEach((x) => skip.add(x.type + "|" + x.msg));
            }
        } catch (e) { CS.log(e); }
        // Notif "Quick Withdraw ..." itu bawaan halaman Instant, bukan hasil deposit -> selalu diabaikan
        const fresh = parseFlash(txt).filter((x) => !skip.has(x.type + "|" + x.msg) && !/quick\s*withdraw/i.test(x.msg));
        const err = fresh.find((x) => x.type === "error");
        if (err) return { error: true, message: err.msg };
        const okMsg = fresh.find((x) => x.type === "success");
        return { message: okMsg ? okMsg.msg : "" };
    }

    function loadQueue() { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || "null"); } catch (e) { return null; } }
    function saveQueue(q) { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); } catch (e) { CS.log(e); } }
    function clearQueue() { try { localStorage.removeItem(QUEUE_KEY); } catch (e) { CS.log(e); } }

    // ambil daftar instant transaction lewat AJAX (buat confirm background, gak pindah halaman)
    async function fetchInstantRows(mode) {
        const url = INSTANT_AJAX + "?view_name=all&record_type=&search_name=&period=&min_amount=&max_amount=&_token=" + encodeURIComponent(token());
        let res;
        try { res = await fetch(url, { credentials: "same-origin", headers: { "X-Requested-With": "XMLHttpRequest" } }); }
        catch (e) { return null; }
        if (!res.ok) return null;
        let html = "";
        try { html = await res.text(); } catch (e) { return null; }
        if (CS.looksLikeLogin(html, res.url)) return null;   // sesi habis -> anggap gagal, bukan "daftar kosong"
        const doc = new DOMParser().parseFromString(html, "text/html");
        const trs = Array.from(doc.querySelectorAll("tbody tr"));
        return scanRows(trs, mode); // reuse deteksi yang sama; confirmLink dari href asli hasil fetch
    }

    function getAllInstantRows() {
        let nodes = [];
        try {
            if (PW.jQuery && PW.jQuery.fn && PW.jQuery.fn.dataTable) {
                const tables = document.querySelectorAll("table.instantTable, table.dataTable, table.instant");
                for (const t of tables) { if (PW.jQuery.fn.dataTable.isDataTable(t)) nodes = nodes.concat(PW.jQuery(t).DataTable().rows().nodes().toArray()); }
            }
        } catch (e) { CS.log(e); }
        if (!nodes.length) nodes = Array.from(document.querySelectorAll("tbody tr"));
        return nodes;
    }
    function scanRows(nodes, mode) {
        const out = [];
        nodes.forEach((tr) => {
            const us = tr.querySelector('span[id^="trans_"]');
            if (!us) return;
            const username = us.textContent.trim();
            const txt = tr.textContent;
            // Mode QRISHOKI: BO kadang nulis "In Progess" (typo dari panelnya) -> dua-duanya diterima. Bulk add/kurang tetap kayak sebelumnya.
            const inProgress = (mode === "qris" ? /In\s*Progr?ess/i : /In\s*Progress/i).test(txt);
            const cl = tr.querySelector("a.confirm-link");
            const href = cl ? (cl.getAttribute("href") || "") : "";
            const msg = cl ? (cl.getAttribute("data-msg") || "") : "";
            const withdSpan = tr.querySelector('span[id^="withd_"]');
            const isAdjText = /Manual\s*Adjustment/i.test(txt) || /(^|\s)Adjustment(\s|$)/i.test(txt);
            if (mode === "add" || mode === "qris") {
                const creditCell = tr.querySelector("td.td_credit") || tr.querySelector(".td_credit");
                let creditText = "";
                if (creditCell) { const d = creditCell.querySelector("div"); creditText = (d ? d.textContent : creditCell.textContent).replace(/\s+/g, " ").trim(); }
                const amount = parseInt(creditText.replace(/[.,]\d{2}$/, "").replace(/[.,]/g, ""), 10) || 0;
                // DEPOSIT adjustment = confirm URL ".../confirm/<id>" (id bisa angka [UG] atau alfanumerik [GIGA]),
                // BUKAN confirm_withdraw / promotion_confirm / to_confirm. msg "deposit", fund method "Adjustment"/"Manual Adjustment".
                const isDepositConfirm = cl && /\/confirm\/[A-Za-z0-9]/i.test(href) && !/confirm_withdraw|promotion_confirm|to_confirm/i.test(href) && /deposit/i.test(msg);
                if (mode === "qris") {
                    // QRISHOKI = deposit BIASA (bukan Adjustment). txt disimpen buat nyocokin TID / tulisan QRISHOKI.
                    out.push({ username, amount, confirmLink: cl, match: !isAdjText && !!isDepositConfirm && amount > 0, inProgress, txt, qris: /QRISHOKI/i.test(txt),
                        otherLink: !!cl && /confirm_withdraw|promotion_confirm|to_confirm/i.test(href) });
                } else out.push({ username, amount, confirmLink: cl, match: isAdjText && !!isDepositConfirm && amount > 0, inProgress });
            } else {
                let amount = 0;
                if (withdSpan) amount = parseInt(String(withdSpan.textContent || "").replace(/[^\d]/g, ""), 10) || 0;
                else { const debitCell = tr.querySelector("td.td_debit") || tr.querySelector(".td_debit"); if (debitCell) { const d = debitCell.querySelector("div"); const t = (d ? d.textContent : debitCell.textContent).replace(/\s+/g, " ").trim(); amount = parseInt(t.replace(/[.,]\d{2}$/, "").replace(/[.,]/g, ""), 10) || 0; } }
                // WITHDRAWAL adjustment = confirm URL "confirm_withdraw", msg "withdrawal", fund method Adjustment.
                // Gateway asli (data-payment negatif) diskip.
                const isWithdrawConfirm = cl && /confirm_withdraw/i.test(href) && /withdrawal/i.test(msg);
                const pay = (cl ? (cl.getAttribute("data-payment") || "") : "").trim();
                const noGateway = pay === "" || pay === "0";
                out.push({ username, amount, confirmLink: cl, match: !!isWithdrawConfirm && isAdjText && amount > 0 && noGateway, inProgress });
            }
        });
        return out;
    }
    async function confirmRow(row) {
        const href = row.confirmLink.getAttribute("href");
        const url = href.startsWith("http") ? href : (location.origin + href);
        let res;
        try { res = await fetch(url, { credentials: "same-origin", headers: { "X-Requested-With": "XMLHttpRequest" } }); }
        catch (e) { return { ok: false, message: "gagal koneksi waktu confirm" }; }
        let j = null; try { j = await res.clone().json(); } catch (e) { CS.log(e); }
        if (j) { if (j.s && /error|warning|fail/i.test(String(j.s))) return { ok: false, message: "server nolak confirm: " + (j.m || "tanpa pesan") }; if (j.link) return { ok: true }; return { ok: true, message: j.m || "" }; }
        return { ok: res.ok, message: res.ok ? "" : ("confirm gagal (HTTP " + res.status + ")") };
    }

    // Kunci unik baris Instant = link confirm-nya (tanpa domain).
    const rowKey = (r) => String((r && r.confirmLink && r.confirmLink.getAttribute("href")) || "").replace(/^https?:\/\/[^/]+/i, "");

    // Foto daftar Instant SEBELUM submit: isinya key semua baris yang udah ada.
    async function snapshotInstant(mode) {
        for (let i = 0; i < 3; i++) {
            const rows = await fetchInstantRows(mode);
            if (rows) return rows.map(rowKey).filter(Boolean);
            await sleep(800);
        }
        return null;
    }

    // QRISHOKI: cari baris Instant buat item ini. Baris yang ada TID-nya (Reference No) = pasti punya kita,
    // gak peduli tulisan status / nominal kebaca apa nggak. Tanpa TID: harus baris BARU, deposit biasa,
    // In Progress, nominal sama (utamain yang ada tulisan QRISHOKI). Balikin index atau -1.
    function qrisPick(rows, item, used, snap) {
        const uname = String(item.username || "").toLowerCase();
        const ref = String(item.ref || "").toLowerCase();
        let best = -1, bestScore = -1;
        rows.forEach((r, idx) => {
            if (used.has(idx) || !r.confirmLink || r.otherLink) return;
            if (snap.has(rowKey(r))) return;                       // baris lama (sebelum submit) -> jangan
            if (r.username.toLowerCase() !== uname) return;
            let score = -1;
            if (ref && r.txt && r.txt.toLowerCase().includes(ref)) score = 2;
            else if (r.match && r.inProgress && r.amount === item.amount) score = r.qris ? 1 : 0;
            if (score > bestScore) { bestScore = score; best = idx; }
        });
        return best;
    }

    // Pastiin transaksi yang barusan disubmit beneran muncul di Instant sebagai baris BARU.
    async function verifySubmitted(items, mode, snapList, tries = 4) {
        const snap = new Set(snapList || []);
        let found = new Set();
        for (let t = 0; t < tries && found.size < items.length; t++) {
            if (t) await sleep(1500);
            const rows = await fetchInstantRows(mode);
            if (!rows) continue;
            const used = new Set();
            found = new Set();
            for (const it of items) {
                const uname = String(it.username || "").toLowerCase();
                const idx = mode === "qris" ? qrisPick(rows, it, used, snap) : rows.findIndex((r, k) => !used.has(k) && r.match && r.inProgress && r.confirmLink &&
                    !snap.has(rowKey(r)) && r.username.toLowerCase() === uname && r.amount === it.amount);
                if (idx > -1) { used.add(idx); found.add(it); }
            }
        }
        return items.filter((it) => found.has(it));
    }

    // Kenapa member ini gak bisa di-confirm? Dicek dari daftar instant transaction.
    function missReason(rows, item, used, mode, snap) {
        const uname = String(item.username || "").toLowerCase();
        const jenis = mode === "kurang" ? "withdrawal" : "deposit";
        const same = rows.map((r, idx) => ({ r, idx })).filter((x) => x.r.username.toLowerCase() === uname);
        if (!same.length) return "transaksinya gak muncul di Instant Transaction (belum masuk / username beda)";
        const prog = same.filter((x) => x.r.inProgress);
        if (!prog.length) return "transaksinya udah gak In Progress (kemungkinan udah di-confirm / di-reject)";
        const adj = prog.filter((x) => x.r.match && x.r.confirmLink);
        if (!adj.length) return mode === "qris"
            ? "ada transaksi In Progress, tapi bukan deposit biasa (Adjustment / lainnya), confirm manual"
            : `ada transaksi In Progress, tapi bukan adjustment ${jenis} (misal lewat gateway), confirm manual`;
        const sameAmt = adj.filter((x) => x.r.amount === item.amount);
        if (!sameAmt.length) {
            const found = Array.from(new Set(adj.map((x) => fmt(x.r.amount)))).join(" / ");
            return `nominal di Instant ${found}, beda sama ${fmt(item.amount)}`;
        }
        const fresh = snap ? sameAmt.filter((x) => !snap.has(rowKey(x.r))) : sameAmt;
        if (!fresh.length) return "cuma ada transaksi LAMA (udah ada sebelum submit) dengan nominal sama — sengaja gak di-confirm, cek manual";
        if (fresh.every((x) => used.has(x.idx))) return "baris yang cocok udah kepakai buat antrian yang sama (member dobel), confirm manual";
        return "gak bisa dicocokin, cek manual";
    }

    // Confirm TANPA pindah halaman: fetch daftar instant (retry sampai baris muncul), cocokin, confirm.
    async function confirmBackground(items, mode, onUpdate, snapList, shouldStop) {
        const need = () => items.filter((x) => x.status === "wait");
        const used = new Set();
        const beres = new Set();   // key baris yang udah di-confirm
        const snap = new Set(snapList || []);
        const stopped = () => !!(shouldStop && shouldStop());
        let lastRows = null;

        for (let attempt = 0; attempt < 8 && need().length && !stopped(); attempt++) {
            const rows = await fetchInstantRows(mode);
            if (rows) {
                lastRows = rows;
                for (const item of items) {
                    if (stopped()) break;
                    if (item.status !== "wait") continue;
                    let match = null;
                    if (mode === "qris") {
                        // QRISHOKI: utamain baris yang ada TID-nya (lihat qrisPick)
                        const qi = qrisPick(rows, item, used, snap);
                        if (qi > -1) match = { idx: qi, r: rows[qi] };
                    } else for (let idx = 0; idx < rows.length; idx++) {
                        if (used.has(idx)) continue;
                        const r = rows[idx];
                        if (!r.match || !r.inProgress || !r.confirmLink) continue;
                        if (snap.has(rowKey(r))) continue; // baris lama (sebelum submit) -> jangan
                        if (r.username.toLowerCase() !== item.username.toLowerCase()) continue;
                        if (r.amount === item.amount) { match = { idx, r }; break; }
                    }
                    if (!match) continue; // belum ketemu, coba fetch lagi nanti
                    used.add(match.idx);
                    const res = await confirmRow(match.r);
                    item.status = res.ok ? "ok" : "fail";
                    item.note = res.ok ? "" : (res.message || "gagal confirm");
                    beres.add(rowKey(match.r));
                    if (onUpdate) onUpdate();
                    await sleep(300);
                }
            }
            if (need().length && !stopped()) await sleep(1500); // kasih waktu baris baru muncul di daftar
        }
        // Koneksi putus pas submit: Chrome bisa ngirim ulang sendiri -> transaksi kembar nyangkut di Instant.
        // Yang kembar gak di-confirm, tapi harus ketauan biar di-reject.
        const okItems = items.filter((x) => x.status === "ok");
        const sisa = okItems.length ? await fetchInstantRows(mode) : null;
        (sisa || []).forEach((r) => {
            if (!r.match || !r.inProgress || !r.confirmLink || snap.has(rowKey(r)) || beres.has(rowKey(r))) return;
            const it = okItems.find((x) => x.status === "ok" && x.username.toLowerCase() === r.username.toLowerCase() && x.amount === r.amount);
            if (!it) return;
            it.status = "skip";
            it.note = "SATU udah ke-confirm, tapi ada transaksi KEMBAR masih In Progress di Instant — cek & reject yang sisa, jangan di-confirm";
        });
        // sisa yang gak ketemu setelah semua percobaan
        items.forEach((it) => {
            if (it.status !== "wait") return;
            it.status = "skip";
            it.note = stopped()
                ? "dihentikan (Stop) sebelum di-confirm — transaksinya UDAH MASUK, confirm manual"
                : lastRows
                ? missReason(lastRows, it, used, mode, snap)
                : "gagal ngambil daftar Instant Transaction (koneksi / sesi habis?), confirm manual";
        });
        if (onUpdate) onUpdate();
    }

    function injectStyle() {
        if (document.getElementById("bulkSaldoStyle")) return;
        const s = document.createElement("style");
        s.id = "bulkSaldoStyle";
        s.textContent = `
@import url('https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&display=swap');
.bs-launch{display:inline-flex;align-items:center;gap:7px;height:31px;margin-left:14px;padding:0 14px;border-radius:999px;vertical-align:middle;
  border:1px solid var(--bl);background:var(--bbg);color:var(--bink);font:700 12.5px/1 "Manrope","Segoe UI",sans-serif;cursor:pointer;
  box-shadow:0 1px 2px rgba(26,33,51,.06);transition:background .15s,box-shadow .15s,transform .08s}
.bs-launch+.bs-launch{margin-left:8px}
.bs-launch:hover{background:var(--bhov);box-shadow:0 4px 12px var(--bsh)}
.bs-launch:active{transform:scale(.97)}
.bs-launch.bs-satuan .bd{background:transparent;box-shadow:inset 0 0 0 2px var(--bink)}
.bs-launch .bd{width:8px;height:8px;border-radius:50%;background:var(--bink)}
.bs-launch.bs-add{--bl:#8ff0b8;--bbg:#26272b;--bhov:#303136;--bink:#8ff0b8;--bsh:rgba(143,240,184,.35)}
.bs-launch.bs-kurang{--bl:#ff5c8a;--bbg:#26272b;--bhov:#303136;--bink:#ff5c8a;--bsh:rgba(255,92,138,.35)}

.bs-back{position:fixed;inset:0;z-index:999997;background:rgba(12,12,15,.72);backdrop-filter:blur(3px);display:flex;align-items:flex-start;justify-content:center;padding:48px 16px;overflow-y:auto}
.bs-back.bs-hide{display:none}
.bs-panel{
  --ok:#8ff0b8;--okSoft:rgba(143,240,184,.12);--bad:#ff5c8a;--badSoft:rgba(255,92,138,.12);--warn:#ffc44d;--warnSoft:rgba(255,196,77,.12);
  position:relative;width:920px;max-width:100%;border-radius:18px;overflow:hidden;border:1px solid var(--line);background:var(--bg);color:var(--text);
  font-family:"Manrope","Segoe UI",-apple-system,Roboto,sans-serif;font-size:13px;font-weight:600;box-shadow:0 30px 80px rgba(0,0,0,.6)}
.bs-panel::before{content:"";position:absolute;left:0;right:0;top:0;height:3px;background:linear-gradient(90deg,var(--accent),var(--accent2))}
.bs-panel.bs-add{--bg:#26272b;--zebra:#2b2c31;--inset:#1e1f23;--raise:#36373d;--line:#3d3e45;--line2:#323338;--text:#f2f2f3;--muted:#9a9ba3;--dim:#6b6c74;--accent:#8ff0b8;--accent2:#c6ff4d;--accentH:#b4f7d0;--onAccent:#16171a;--accentInk:#8ff0b8;--accentSoft:rgba(143,240,184,.12);--dotc:#8ff0b8}
.bs-panel.bs-kurang{--bg:#26272b;--zebra:#2b2c31;--inset:#1e1f23;--raise:#36373d;--line:#3d3e45;--line2:#323338;--text:#f2f2f3;--muted:#9a9ba3;--dim:#6b6c74;--accent:#ff5c8a;--accent2:#ffc44d;--accentH:#ff86a8;--onAccent:#16171a;--accentInk:#ff86a8;--accentSoft:rgba(255,92,138,.12);--dotc:#ff5c8a}
.bs-panel *{box-sizing:border-box}
.bs-panel .hd{position:relative;display:flex;align-items:center;gap:10px;padding:13px 14px 11px 18px;border-bottom:1px solid var(--line2)}
.bs-panel .bs-brand{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-width:42%;display:inline-flex;align-items:center;justify-content:center;
  padding:5px 16px;border-radius:999px;background:#0f172a;pointer-events:none}
.bs-panel .bs-brand img{display:block;max-height:24px;max-width:170px;object-fit:contain}
.bs-panel .bs-brand span{color:#fff;font-size:12.5px;font-weight:800;letter-spacing:.4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bs-panel .dot{width:8px;height:8px;border-radius:50%;background:var(--dotc);box-shadow:0 0 0 3px var(--accentSoft)}
.bs-panel .ttl{font-size:14.5px;font-weight:800;letter-spacing:-.1px}
.bs-panel .site{margin-left:auto;padding:3px 9px;border-radius:999px;background:var(--accentSoft);font-size:11.5px;font-weight:800;color:var(--accentInk)}
.bs-panel .x{width:30px;height:30px;border:0;border-radius:9px;background:transparent;color:var(--muted);cursor:pointer;font-size:17px}
.bs-panel .x:hover{background:var(--raise);color:var(--text)}
.bs-panel .body{padding:10px 14px}
.bs-panel .cols{display:grid;grid-template-columns:1.55fr 1fr;gap:18px;align-items:start}
@media(max-width:760px){.bs-panel{width:600px}.bs-panel .cols{grid-template-columns:1fr}}
.bs-panel .colL{min-width:0}
.bs-panel .colR{min-width:0}
.bs-panel label{display:block;margin:0 0 5px;font-size:12px;font-weight:700;color:var(--muted)}
.bs-panel textarea{width:100%;min-height:88px;max-height:200px;resize:vertical;padding:10px 11px;border:1.5px dashed var(--line);border-radius:12px;background:var(--inset);color:var(--text);font:600 13px/1.5 "Manrope",monospace;outline:none;transition:border-color .15s,background .15s}
.bs-panel textarea:focus{border-style:solid;border-color:var(--accent);background:var(--bg);box-shadow:0 0 0 3px var(--accentSoft)}
.bs-panel input[type=text],.bs-panel input[type=number]{width:100%;height:35px;padding:0 11px;border:1px solid var(--line);border-radius:10px;background:var(--inset);color:var(--text);font-weight:700;outline:none}
.bs-panel input[type=text]:focus,.bs-panel input[type=number]:focus{border-color:var(--accent);background:var(--bg);box-shadow:0 0 0 3px var(--accentSoft)}
.bs-panel .maxrow{display:flex;align-items:center;gap:8px}
.bs-panel .maxrow input{width:90px;flex:0 0 auto;text-align:center}
.bs-panel .maxrow span{font-size:12px;font-weight:700;color:var(--dim)}
.bs-panel .warnbar{display:flex;align-items:center;gap:8px;margin-bottom:12px;padding:9px 12px;border-radius:10px;background:var(--badSoft);color:var(--bad);font-size:12.5px;font-weight:800}
.bs-panel .warnbar::before{content:"!";display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:var(--bad);color:#2a0710;font-size:12px}
.bs-panel .bs-metrics{display:flex;gap:10px;margin-bottom:15px}
.bs-panel .bs-m{flex:1;background:var(--inset);border:1px solid var(--line2);border-radius:12px;padding:7px 11px;min-width:0;position:relative;overflow:hidden}
.bs-panel .bs-m-l{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--muted);font-weight:700}
.bs-panel .bs-m-l svg{color:var(--m-accent,var(--accent));flex:0 0 auto;padding:4px;width:22px;height:22px;border-radius:7px;background:var(--m-soft,var(--accentSoft))}
.bs-panel .bs-m-v.m-ok{color:var(--ok)}
.bs-panel .bs-m-v.m-bad{color:var(--warn)}
.bs-panel .bs-m-v{font-size:18px;font-weight:800;color:var(--text);line-height:1.15;margin-top:6px;font-variant-numeric:tabular-nums;letter-spacing:-.3px}
.bs-panel .bs-m.m-total{--m-accent:var(--accent);background:var(--accentSoft);border-color:transparent}
.bs-panel .bs-m.m-total .bs-m-v{color:var(--accentInk)}
.bs-panel .bs-m.m-total .bs-m-l svg{background:var(--bg)}
.bs-panel .bs-m.m-beres{--m-accent:var(--ok);--m-soft:var(--okSoft)}
.bs-panel .bs-m.m-cek{--m-accent:var(--warn);--m-soft:var(--warnSoft)}
.bs-panel .bs-m.m-member{--m-accent:var(--muted);--m-soft:var(--raise)}
.bs-panel .seg{display:flex;gap:4px;padding:4px;background:var(--inset);border:1px solid var(--line2);border-radius:11px}
.bs-panel .seg button{flex:1;height:30px;border:0;border-radius:8px;background:transparent;color:var(--muted);font-size:12px;font-weight:800;cursor:pointer;font-family:inherit}
.bs-panel .seg button.on{background:var(--accentSoft);color:var(--accentInk);box-shadow:none}
.bs-panel .presets{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.bs-panel .presets button{height:28px;padding:0 11px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--muted);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit}
.bs-panel .presets button.bs-colored{border-color:var(--pc);color:var(--pc);background:var(--pcbg);filter:brightness(1.35)}
.bs-panel .presets button.bs-colored:hover{background:var(--pc);color:#fff}
.bs-panel .presets button:hover{border-color:var(--dim);color:var(--text)}
.bs-panel .presets button.bs-tier-bronze{border-color:#cd7f32;color:#e9a866;background:rgba(205,127,50,.14)}
.bs-panel .presets button.bs-tier-bronze:hover{background:#cd7f32;color:#fff}
.bs-panel .presets button.bs-tier-silver{border-color:#8a95a5;color:#c3cbd6;background:rgba(138,149,165,.16)}
.bs-panel .presets button.bs-tier-silver:hover{background:#8a95a5;color:#fff}
.bs-panel .presets button.bs-tier-gold{border-color:#c99a2e;color:#f0c75e;background:rgba(201,154,46,.16)}
.bs-panel .presets button.bs-tier-gold:hover{background:#c99a2e;color:#fff}
.bs-panel .chk{display:flex;align-items:center;gap:8px;margin-top:12px;font-size:12.5px;color:var(--text)}
.bs-panel .chk input{width:16px;height:16px;accent-color:var(--accent)}

.bs-panel .tbl{margin-top:9px;border:1px solid var(--line);border-radius:12px;overflow:hidden}
.bs-panel .tbl-head,.bs-panel .tbl-row{display:grid;grid-template-columns:1.2fr .85fr .85fr 1.4fr 34px;gap:1px;background:var(--line2)}
.bs-panel .tbl-head{border-bottom:1px solid var(--line)}
.bs-panel .tbl-head span{background:var(--inset);font-size:11px;color:var(--muted);font-weight:800;padding:9px 10px;text-transform:uppercase;letter-spacing:.5px}
.bs-panel .tbl-row{margin-top:1px}
.bs-panel .tbl-row>*{background:var(--bg);min-width:0}
/* zebra: baris ganjil vs genap beda jelas biar mata gampang ngikutin ke kanan */
.bs-panel .tbl-row:nth-child(odd)>*{background:var(--bg)}
.bs-panel .tbl-row:nth-child(even)>*{background:var(--zebra)}
.bs-panel .tbl-row input{height:29px;border:0;border-radius:0;background:transparent;color:var(--text);font-weight:700;font-size:12.5px;padding:0 10px;width:100%;outline:none;font-family:inherit}
.bs-panel .tbl-row input:focus{background:var(--accentSoft)}
/* nominal gede (>=1jt) ditandai jelas: font lebih gede, warna aksen, background tipis (menang atas zebra) */
.bs-panel .tbl-row.big input.c-amount{color:var(--accentInk);font-weight:800;font-size:14.5px}
.bs-panel .tbl-row.big>*,.bs-panel .tbl-row.big:nth-child(even)>*{background:var(--accentSoft)}
.bs-panel .tbl-row.big{box-shadow:inset 3px 0 0 var(--accent)}
.bs-panel .tbl-row.bad input.c-input,.bs-panel .tbl-row.bad input.c-amount{color:var(--bad)}
.bs-panel .tbl-row.bad>*{background:var(--badSoft)}
.bs-panel .tbl-row.bad{box-shadow:inset 3px 0 0 var(--bad)}
.bs-panel .tbl-del{border:0;background:transparent;color:var(--dim);cursor:pointer;font-size:15px}
.bs-panel .c-balance{display:flex;align-items:center;justify-content:flex-end;padding:0 10px;font-size:12px;font-weight:800;color:var(--text);font-variant-numeric:tabular-nums;white-space:nowrap}
.bs-panel .c-balance.loading{color:var(--dim);font-weight:700}
.bs-panel .c-balance.err{color:var(--warn)}
.bs-panel .c-balance.kurang{color:var(--bad)}
.bs-panel .tbl-del:hover{color:var(--bad)}
.bs-panel .tbl-del:disabled{cursor:default}
.bs-panel .tbl-empty{padding:18px;text-align:center;color:var(--dim);font-size:12.5px;font-weight:700;background:var(--bg)}
.bs-panel .tag{display:flex;align-items:center;justify-content:center;background:var(--bg);font-size:10.5px;font-weight:800;white-space:nowrap}
.bs-panel .tag.ok{color:var(--ok)}.bs-panel .tag.run{color:var(--accentInk)}.bs-panel .tag.skip{color:var(--warn)}.bs-panel .tag.fail{color:var(--bad)}

.bs-panel .acts{display:flex;gap:8px;margin-top:15px}
.bs-panel .btn{flex:1;height:36px;border:0;border-radius:11px;background:var(--accent);color:var(--onAccent);font-size:13.5px;font-weight:800;cursor:pointer;font-family:inherit;box-shadow:0 4px 14px var(--accentSoft);transition:background .15s}
.bs-panel .btn:hover{background:var(--accentH)}
.bs-panel .btn:disabled{opacity:.45;cursor:not-allowed;box-shadow:none}
.bs-panel .btn.sec{flex:0 0 auto;padding:0 18px;background:var(--bg);color:var(--text);border:1px solid var(--line);box-shadow:none}
.bs-panel .btn.sec:hover{background:var(--raise)}
.bs-panel .st{margin-top:11px;padding:9px 12px;border-radius:10px;background:var(--inset);color:var(--muted);font-size:12.5px;font-weight:700}
.bs-panel .st.ok{background:var(--okSoft);color:var(--ok)}
.bs-panel .st.err{background:var(--badSoft);color:var(--bad)}
.bs-panel .st.run{background:var(--accentSoft);color:var(--accentInk)}
.bs-panel .hint{margin-top:9px;font-size:11.5px;color:var(--dim);line-height:1.5}

/* daftar member yang ke-skip / gagal + alasannya */
.bs-panel .issues{margin-top:11px}
.bs-panel .issues:empty{display:none}
.bs-panel .iss-hd{display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:12.5px;font-weight:800;color:var(--warn)}
.bs-panel .iss-copy{margin-left:auto;height:26px;padding:0 11px;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--muted);font-size:11.5px;font-weight:800;cursor:pointer;font-family:inherit}
.bs-panel .iss-copy:hover{color:var(--text);border-color:var(--dim)}
.bs-panel .iss{display:flex;align-items:baseline;gap:8px;margin-top:4px;padding:8px 10px;border-radius:10px;background:var(--warnSoft);border-left:3px solid var(--warn);font-size:12.5px}
.bs-panel .iss.fail{background:var(--badSoft);border-left-color:var(--bad)}
.bs-panel .iss b{flex-shrink:0;color:var(--text)}
.bs-panel .iss .amt{flex-shrink:0;color:var(--muted);font-weight:700}
.bs-panel .iss .why{margin-left:auto;text-align:right;color:var(--warn);font-weight:700;line-height:1.4}
.bs-panel .iss.fail .why{color:var(--bad)}

.bs-float{position:fixed;left:22px;bottom:22px;z-index:999998;width:340px;max-width:92vw;overflow:hidden;border-radius:16px;box-shadow:0 24px 56px rgba(4,8,16,.45);font-family:"Manrope","Segoe UI",sans-serif;font-size:12.5px;font-weight:700}
.bs-float.bs-add{background:#26272b;color:#f2f2f3;border:1px solid #3d3e45}
.bs-float.bs-kurang{background:#26272b;color:#f2f2f3;border:1px solid #3d3e45}
.bs-float .fh{display:flex;align-items:center;gap:9px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.08)}
.bs-float .fh b{font-size:13.5px;font-weight:800}
.bs-float.bs-add .fp{color:#8ff0b8}.bs-float.bs-kurang .fp{color:#ff86a8}
.bs-float .fp{margin-left:auto;font-size:12px;font-weight:800}
.bs-float .fb{max-height:300px;overflow-y:auto;padding:8px}
.bs-float .fi{display:flex;align-items:center;gap:8px;padding:6px 9px;border-radius:8px}
.bs-float .fi small{margin-left:auto;font-size:11px;font-weight:800;padding:3px 8px;border-radius:999px}
.bs-float .fwhy{padding:0 9px 7px;font-size:11.5px;font-weight:700;color:#fb923c;line-height:1.4}
.bs-float .fwhy.fail{color:#ff5c8a}
.bs-float .s-ok{background:rgba(143,240,184,.14);color:#8ff0b8}
.bs-float .s-wait{background:rgba(255,255,255,.06);color:#9ba4b6}
.bs-float .s-skip{background:rgba(251,146,60,.14);color:#fb923c}
.bs-float .s-fail{background:rgba(255,92,138,.14);color:#ff5c8a}
/* QRISHOKI add saldo: ikut gaya panel add, cuma warna aksen ungu */
html body .bs-launch.bs-add.bs-qris{--bl:#7c3aed;--bink:#6d28d9;--bsh:rgba(124,58,237,.22)}
html body .bs-panel.bs-add.bs-qris{--accent:#7c3aed;--accent2:#c4b5fd;--accentH:#6d28d9;--accentInk:#6d28d9;--accentSoft:rgba(124,58,237,.12);--dotc:#7c3aed}
/* QRISHOKI dibikin simpel: 1 kolom, tanpa kotak angka / Baca ID / hint (Maks ID tetap tampil).
   Lebar & kolom disetel buat tema ini: nominal sampai puluhan juta + TID 36 karakter kebaca utuh, gak kepotong. */
.bs-panel.bs-qris{width:700px}
.bs-panel.bs-qris .tbl-head,.bs-panel.bs-qris .tbl-row{grid-template-columns:1fr .9fr .8fr 2.33fr 52px}
.bs-panel.bs-qris .cols{grid-template-columns:1fr;gap:4px}
.bs-panel.bs-qris .q-hide{display:none!important}
.bs-panel.bs-qris .cmode{max-width:340px}
        `;
        document.head.appendChild(s);
    }

    // Preset alasan. String = label & isi sama. { label, value } = tombolnya pendek, isi alasannya lengkap.
    const KSM = ", KEMBALIKAN SALDO MEMBER";
    const PRESETS_ADD = [
        { label: "INVALID", value: "WD MEMBER INVALID" + KSM },
        { label: "WD GAGAL", value: "WD GAGAL" + KSM },
        { label: "WD BEDA NAMA", value: "WD BEDA NAMA" + KSM },
        { label: "WD LIMIT", value: "WD MEMBER LIMIT" + KSM },
        { label: "WD BLM PREMIUM", value: "WD BLM PREMIUM" + KSM },
        { label: "WD REFUND", value: "WD REFUND" + KSM },
        { label: "TERPROSES MANUAL", value: "TERPROSES MANUAL" + KSM },
        "BRONZE 10RB", "SILVER 25RB", "GOLD 50RB",
    ];
    const presetLabel = (p) => (typeof p === "string" ? p : p.label);
    const presetValue = (p) => (typeof p === "string" ? p : p.value);
    const PRESETS_KURANG = ["QRISHOKI WD PENDING", "KOREKSI SALDO", "SALAH PROSES", "TARIK MANUAL", "PENYESUAIAN"];

    // Ambil yang ke-skip / gagal dari beberapa daftar, jadi satu daftar {username, amount, status, note}
    function collectIssues(...lists) {
        const out = [];
        lists.forEach((list) => (list || []).forEach((x) => {
            if (x.status === "skip" || x.status === "fail") {
                out.push({ username: x.username || x.input || "-", amount: x.amount || 0, status: x.status, note: x.note || "" });
            }
        }));
        return out;
    }

    function issueLine(x, mode) {
        const sign = mode === "kurang" ? "-" : "";
        return `${x.username} ${sign}${fmt(x.amount)} → ${x.note || "tanpa keterangan"}`;
    }

    // Popup selesai. Muncul di akhir proses bulk.
    // Versi hijau kalau semua beres, versi oranye + daftar kalau ada yang perlu dicek.
    // doneText = pengganti tulisan "berhasil di-confirm" (dipakai QRISHOKI mode Confirm sendiri)
    function bulkDoneAlert(ok, issues, mode, doneText) {
        const jenis = mode === "qris" ? "QRISHOKI add saldo" : mode === "add" ? "Bulk add saldo" : "Bulk kurang saldo";
        const sign = mode === "kurang" ? "-" : "";
        const okCount = ok;
        const badCount = issues.length;
        const memberCount = okCount + badCount;

        // buang popup lama kalau ada
        const old = document.getElementById("bulkDonePopup");
        if (old) old.remove();

        const C = { bg:"#ffffff", line:"#dfe5ee", inset:"#f4f7fb", text:"#0f172a", muted:"#5b6678",
            accent: mode === "qris" ? "#7c3aed" : mode === "add" ? "#2563eb" : "#dc2626", ok:"#15803d", okbg:"rgba(22,163,74,.08)", okink:"#15803d",
            warn:"#d97706", warnbg:"rgba(217,119,6,.09)", warnink:"#b45309", bad:"#dc2626" };
        const esc2 = CS.esc;

        const back = document.createElement("div");
        back.id = "bulkDonePopup";
        back.style.cssText = "position:fixed;inset:0;z-index:1000002;background:rgba(12,12,15,.78);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:20px;font-family:'Manrope','Segoe UI',sans-serif";

        let inner;
        if (badCount) {
            const rows = issues.slice(0, 15).map((x) => `
                <div style="background:${C.warnbg};border-left:3px solid ${C.warn};border-radius:9px;padding:9px 12px;">
                  <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
                    <span style="font-weight:800;font-size:13.5px;color:${C.text};word-break:break-all;">${esc2(x.username || x.input || "-")}</span>
                    <span style="font-size:13px;color:${C.bad};font-variant-numeric:tabular-nums;white-space:nowrap;">${sign}${esc2(fmt(x.amount))}</span>
                  </div>
                  <div style="font-size:12px;color:${C.warnink};margin-top:3px;line-height:1.4;">${esc2(x.note || "tanpa keterangan")}</div>
                </div>`).join("");
            const more = issues.length > 15 ? `<div style="font-size:12px;color:${C.muted};text-align:center;margin-top:6px;">...dan ${issues.length - 15} lagi (lihat panel)</div>` : "";
            inner = `
              <div style="width:100%;max-width:440px;max-height:88vh;overflow-y:auto;background:${C.bg};border-radius:18px;border:1px solid ${C.line};box-shadow:0 30px 80px rgba(0,0,0,.6);">
                <div style="padding:20px 22px 16px;display:flex;align-items:center;gap:13px;border-bottom:1px solid ${C.line};">
                  <div style="width:46px;height:46px;border-radius:13px;background:${C.warnbg};display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M12 3l9 16H3L12 3z" stroke="${C.warnink}" stroke-width="2" stroke-linejoin="round"/><path d="M12 9v4M12 16.5v.5" stroke="${C.warnink}" stroke-width="2" stroke-linecap="round"/></svg>
                  </div>
                  <div style="flex:1;">
                    <div style="font-size:17px;font-weight:800;color:${C.text};">Selesai, ada yang perlu dicek</div>
                    <div style="font-size:13px;color:${C.muted};margin-top:1px;">${jenis}</div>
                  </div>
                </div>
                <div style="display:flex;gap:1px;background:${C.line};">
                  <div style="flex:1;background:${C.inset};padding:14px;text-align:center;"><div style="font-size:26px;font-weight:800;color:${C.okink};line-height:1;">${okCount}</div><div style="font-size:12px;color:${C.muted};margin-top:5px;">berhasil</div></div>
                  <div style="flex:1;background:${C.inset};padding:14px;text-align:center;"><div style="font-size:26px;font-weight:800;color:${C.warnink};line-height:1;">${badCount}</div><div style="font-size:12px;color:${C.muted};margin-top:5px;">perlu dicek</div></div>
                  <div style="flex:1;background:${C.inset};padding:14px;text-align:center;"><div style="font-size:26px;font-weight:800;color:${C.text};line-height:1;">${memberCount}</div><div style="font-size:12px;color:${C.muted};margin-top:5px;">member</div></div>
                </div>
                <div style="padding:16px 22px 20px;">
                  <div style="font-size:12px;color:${C.muted};font-weight:800;margin-bottom:9px;text-transform:uppercase;letter-spacing:.4px;">Perlu dicek manual</div>
                  <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px;">${rows}${more}</div>
                  <div style="display:flex;gap:9px;">
                    <button id="bdp-copy" style="flex:1;height:42px;background:transparent;border:1px solid ${C.line};border-radius:11px;font-size:13px;font-weight:800;cursor:pointer;color:${C.text};font-family:inherit;">Salin daftar</button>
                    <button id="bdp-ok" style="flex:1.4;height:42px;background:${C.accent};color:#16171a;border:0;border-radius:11px;font-size:13.5px;font-weight:800;cursor:pointer;font-family:inherit;">Oke, mengerti</button>
                  </div>
                </div>
              </div>`;
        } else {
            inner = `
              <div style="width:100%;max-width:430px;background:${C.bg};border-radius:18px;border:1px solid ${C.line};overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.6);">
                <div style="padding:30px 22px 22px;text-align:center;background:${C.okbg};">
                  <div style="width:60px;height:60px;margin:0 auto 14px;border-radius:50%;background:${C.bg};display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 6px rgba(22,163,74,.12);">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none"><path d="M4 12.5l5 5 11-11" stroke="${C.okink}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  </div>
                  <div style="font-size:19px;font-weight:800;color:${C.okink};">Semua beres</div>
                  <div style="font-size:13.5px;color:${C.ok};margin-top:3px;">${memberCount} member ${esc2(doneText || "berhasil di-confirm")}</div>
                </div>
                <div style="display:flex;gap:1px;background:${C.line};border-top:1px solid ${C.line};">
                  <div style="flex:1;background:${C.inset};padding:15px;text-align:center;"><div style="font-size:24px;font-weight:800;color:${C.text};line-height:1;">${memberCount}</div><div style="font-size:12px;color:${C.muted};margin-top:5px;">member</div></div>
                  <div style="flex:1;background:${C.inset};padding:15px;text-align:center;"><div style="font-size:24px;font-weight:800;color:${C.okink};line-height:1;">${okCount}</div><div style="font-size:12px;color:${C.muted};margin-top:5px;">berhasil</div></div>
                </div>
                <div style="padding:16px 22px 20px;">
                  <button id="bdp-ok" style="width:100%;height:44px;background:${C.accent};color:#16171a;border:0;border-radius:11px;font-size:14px;font-weight:800;cursor:pointer;font-family:inherit;">Selesai</button>
                </div>
              </div>`;
        }
        back.innerHTML = inner;
        document.body.appendChild(back);

        const close = () => back.remove();
        const okBtn = back.querySelector("#bdp-ok");
        okBtn.addEventListener("click", close);
        setTimeout(() => okBtn.focus(), 50);   // auto-fokus: spasi/Enter langsung mencet Oke/Selesai
        back.addEventListener("mousedown", (e) => { if (e.target === back) close(); });
        const escHandler = (e) => { if (e.key === "Escape") { close(); document.removeEventListener("keydown", escHandler); } };
        document.addEventListener("keydown", escHandler);
        const copyBtn = back.querySelector("#bdp-copy");
        if (copyBtn) copyBtn.addEventListener("click", () => {
            copyText(issues.map((x) => issueLine(x, mode)).join("\n"));
            copyBtn.textContent = "Kesalin ✓";
            setTimeout(() => { copyBtn.textContent = "Salin daftar"; }, 1500);
        });
    }

    function copyText(text) {
        const fallback = () => {
            try {
                const ta = document.createElement("textarea");
                ta.value = text;
                ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
                document.body.appendChild(ta);
                ta.select();
                document.execCommand("copy");
                ta.remove();
            } catch (e) { CS.log(e); }
        };
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).catch(fallback);
        else fallback();
    }

    // M = "add" / "kurang" / "qris" (QRISHOKI add saldo: deposit biasa lewat Bank QRISHOKI, tanpa Adjustment).
    // Panel QRISHOKI punya id sendiri (_qris) biar bisa hidup bareng panel Bulk add di halaman Admin Deposit.
    function buildPanel(M) {
        injectStyle();
        const isQris = M === "qris";
        // Batas yang berlaku buat panel ini: QRISHOKI pakai batasnya sendiri, Bulk add/kurang pakai batas Bulk
        const maxNow = () => (isQris ? MAX_QRIS : MAX_MEMBERS);
        const pid = isQris ? "_" + M : "";
        if (document.getElementById("bulkSaldoPanel" + pid)) return;
        const isAdd = M === "add" || isQris;   // QRISHOKI juga nambah saldo
        const presets = isQris ? [] : isAdd ? PRESETS_ADD : PRESETS_KURANG;
        const title = isQris ? "QRISHOKI add saldo" : isAdd ? "Bulk add saldo" : "Bulk kurang saldo";

        const titleEl = document.querySelector("h5.text-themecolor");

        const launch = document.createElement("button");
        launch.type = "button";
        launch.className = "bs-launch " + (isAdd ? "bs-add" : "bs-kurang") + (isQris ? " bs-qris" : "");
        launch.innerHTML = `<span class="bd"></span>${esc(title)}`;
        // Urutan: [Bulk] [Satuan] [QRISHOKI] — Bulk selalu di depan tombol Satuan, QRISHOKI paling belakang
        if (titleEl) {
            if (isQris) titleEl.appendChild(launch);
            else titleEl.insertBefore(launch, titleEl.querySelector(".bs-satuan"));
        }

        const panel = document.createElement("div");
        panel.id = "bulkSaldoPanel" + pid;
        panel.className = "bs-panel bs-hide " + (isAdd ? "bs-add" : "bs-kurang") + (isQris ? " bs-qris" : "");
        panel.innerHTML = `
<div class="hd">
  <span class="dot"></span><span class="ttl">${esc(title)}</span>
  <span class="site">${SITE.toUpperCase()}</span>
  <button class="x">&times;</button>
</div>
<div class="body">
  ${isAdd ? "" : `<div class="warnbar">HATI-HATI: ini NGURANGIN saldo member.</div>`}
  <div class="bs-metrics q-hide">
    <div class="bs-m m-member"><div class="bs-m-l"><svg width="14" height="14" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="4" stroke="currentColor" stroke-width="2"/><path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>Member</div><div class="bs-m-v m-count">0</div></div>
    <div class="bs-m m-total"><div class="bs-m-l"><svg width="14" height="14" viewBox="0 0 24 24" fill="none"><rect x="3" y="6" width="18" height="12" rx="2" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2.2" stroke="currentColor" stroke-width="2"/></svg>Total</div><div class="bs-m-v m-total-v">0</div></div>
    <div class="bs-m m-beres"><div class="bs-m-l"><svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M4 12.5l5 5 11-11" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Beres</div><div class="bs-m-v m-ok">0</div></div>
    <div class="bs-m m-cek"><div class="bs-m-l"><svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M12 3l9 16H3L12 3z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9v4M12 16.5v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>Perlu cek</div><div class="bs-m-v m-bad">0</div></div>
  </div>
  <div class="cols">
    <div class="colL">
      <label>${isQris ? "Tempel: username, nominal, TID qrishoki (baris kosong = pisah member)" : "Tempel daftar member (nyamping / vertikal, baris kosong = pisah member)"}</label>
      <textarea class="ta" placeholder="${isQris ? "wakaru12 50.000 01a1f4d5-715d-57af-4a04-a1d97e668ba2\n\nSayangdia\n50.000\n01a1f98b-41cf-2f9f-6a23-8ac43f596988" : isAdd ? "cuki22\n100.000\nINVALID\n\nyaaaaa 450.000 WD GAGAL" : "didik1505\n50.000\nKOREKSI\n\naidyl555 100000 SALAH PROSES"}"></textarea>
      ${isQris ? "" : `<datalist id="bsReasonList">${presets.map((o) => `<option value="${esc(presetValue(o))}">`).join("")}</datalist>`}
      <div class="tbl">
        <div class="tbl-head"><span>ID / Username</span><span>Nominal</span><span>Saldo</span><span>${isQris ? "TID (Ref No)" : "Alasan"}</span><span></span></div>
        <div class="tbl-body"><div class="tbl-empty">Tempel daftar di atas, hasilnya muncul di sini buat dicek / diedit</div></div>
      </div>
    </div>
    <div class="colR">
      <div class="q-hide">
      <label>Baca ID sebagai</label>
      <div class="seg mode">
        <button data-mode="auto" class="on">Auto</button>
        <button data-mode="user_name">Username</button>
        <button data-mode="agent_id">User ID</button>
      </div>
      </div>
      <div>
      <label style="margin-top:12px">${isQris ? "Maks ID sekali jalan" : "Maks member sekali jalan"}</label>
      <div class="maxrow"><input type="number" class="maxMembers" min="1" max="${MAX_LIMIT}" step="1" value="${maxNow()}"><span>${isQris ? "ID" : "member"} (1–${MAX_LIMIT}, default ${MAX_DEFAULT})</span></div>
      </div>
      <div${isQris ? ' style="display:none"' : ""}>
      <label style="margin-top:12px">Alasan default (isi baris yang kosong)</label>
      <input type="text" class="defReason" placeholder="${isAdd ? "mis. WD GAGAL" : "mis. KOREKSI SALDO"}">
      <div class="presets"></div>
      </div>
      <label class="chk"${isQris ? ' style="display:none"' : ""}><input type="checkbox" class="autoConfirm"> Auto confirm di instant transaction setelah submit</label>
      ${isQris ? `<label style="margin-top:12px">Setelah submit</label>
      <div class="seg cmode">
        <button data-c="auto">Auto confirm</button>
        <button data-c="manual">Confirm sendiri</button>
      </div>` : ""}
      <label class="chk"${isQris ? ' style="display:none"' : ""}><input type="checkbox" class="bgConfirm" checked> Confirm langsung tanpa pindah halaman (beta)</label>
    </div>
  </div>
  <div class="acts">
    <button class="btn start">Mulai</button>
    <button class="btn sec stop" style="display:none">Stop</button>
    <button class="btn sec clear">Bersihin</button>
  </div>
  <div class="st">Siap. Tempel daftar dulu.</div>
  <div class="issues"></div>
  <div class="hint q-hide">Maks <span class="maxTxt">${maxNow()}</span> member sekali jalan. ${isQris ? "TID bisa diedit per baris. Confirm cuma transaksi BARU yang ID + nominal cocok; beda diskip buat dicek manual." : `${isAdd ? "" : "Saldo kurang otomatis diskip. "}Alasan bisa diedit per baris. Confirm cuma yang ID + nominal cocok; beda diskip buat dicek manual.`}</div>
</div>`;

        // Logo brand website di tengah header
        const bchip = CS.brandChip("bs-brand");
        if (bchip) panel.querySelector(".hd").appendChild(bchip);

        // popup: panel dibungkus backdrop, ditaruh di body (bukan nempel di halaman)
        const back = document.createElement("div");
        back.id = "bulkSaldoBack" + pid;
        back.className = "bs-back bs-hide";
        back.appendChild(panel);
        document.body.appendChild(back);

        const openPanel = () => back.classList.remove("bs-hide");
        const closePanel = () => back.classList.add("bs-hide");

        launch.onclick = openPanel;
        back.addEventListener("mousedown", (e) => { if (e.target === back) closePanel(); }); // klik area gelap = tutup
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !back.classList.contains("bs-hide")) closePanel(); });

        const ta = panel.querySelector(".ta");
        const defReason = panel.querySelector(".defReason");
        const tblBody = panel.querySelector(".tbl-body");
        const stEl = panel.querySelector(".st");
        const issuesEl = panel.querySelector(".issues");
        const startBtn = panel.querySelector(".start");
        const stopBtn = panel.querySelector(".stop");
        const clearBtn = panel.querySelector(".clear");
        const autoConfirmChk = panel.querySelector(".autoConfirm");
        const bgConfirmChk = panel.querySelector(".bgConfirm");
        // dua toggle saling meniadakan: centang satu -> yang lain mati (biar gak ambigu).
        // dua-duanya boleh mati = confirm manual.
        // QRISHOKI: pilihan Auto confirm / Confirm sendiri (diingat di browser). Nyetel checkbox bgConfirm yang disembunyiin.
        if (isQris) {
            const CKEY = "bulkSaldo_qrisConfirm";
            const segBtns = Array.from(panel.querySelectorAll(".cmode button"));
            const setC = (v, save) => {
                bgConfirmChk.checked = v !== "manual";
                autoConfirmChk.checked = false;
                segBtns.forEach((b) => b.classList.toggle("on", b.dataset.c === (v === "manual" ? "manual" : "auto")));
                if (save) { try { localStorage.setItem(CKEY, v); } catch (e) { CS.log(e); } }
            };
            let saved = "auto";
            try { saved = localStorage.getItem(CKEY) || "auto"; } catch (e) { CS.log(e); }
            setC(saved, false);
            segBtns.forEach((b) => { b.type = "button"; b.onclick = () => { if (!running) setC(b.dataset.c, true); }; });
        }
        autoConfirmChk.addEventListener("change", () => { if (autoConfirmChk.checked) bgConfirmChk.checked = false; });
        bgConfirmChk.addEventListener("change", () => { if (bgConfirmChk.checked) autoConfirmChk.checked = false; });
        let mode = "auto";
        let running = false;
        let stopFlag = false;

        panel.querySelector(".x").onclick = closePanel;

        const presetsEl = panel.querySelector(".presets");
        // palet warna cerah biar tiap preset gampang dibedain (kayak pill rekening)
        const PRESET_COLORS = [
            { c: "#4f46e5", bg: "rgba(79,70,229,.10)" },    // indigo
            { c: "#0f9e75", bg: "rgba(15,158,117,.12)" },   // hijau
            { c: "#ea580c", bg: "rgba(234,88,12,.11)" },    // oranye
            { c: "#7c3aed", bg: "rgba(124,58,237,.10)" },   // ungu
            { c: "#db2777", bg: "rgba(219,39,119,.10)" },   // pink
            { c: "#0891b2", bg: "rgba(8,145,178,.11)" },    // teal
            { c: "#dc2626", bg: "rgba(220,38,38,.10)" },    // merah
        ];
        let pc = 0;
        presets.forEach((p) => {
            const b = document.createElement("button");
            const lbl = presetLabel(p);
            b.textContent = lbl;
            if (/^BRONZE/i.test(lbl)) b.classList.add("bs-tier-bronze");
            else if (/^SILVER/i.test(lbl)) b.classList.add("bs-tier-silver");
            else if (/^GOLD/i.test(lbl)) b.classList.add("bs-tier-gold");
            else {
                const col = PRESET_COLORS[pc % PRESET_COLORS.length]; pc++;
                b.style.setProperty("--pc", col.c);
                b.style.setProperty("--pcbg", col.bg);
                b.classList.add("bs-colored");
            }
            b.onclick = () => { defReason.value = presetValue(p); renderFromPaste(); };
            presetsEl.appendChild(b);
        });

        panel.querySelectorAll(".mode button").forEach((b) => {
            b.onclick = () => { mode = b.dataset.mode; panel.querySelectorAll(".mode button").forEach((x) => x.classList.toggle("on", x === b)); };
        });

        // Batas member custom: kosong / ngaco -> balik ke default, lebih dari MAX_LIMIT -> dipotong
        const maxInput = panel.querySelector(".maxMembers");
        maxInput.addEventListener("change", () => {
            let n = parseInt(maxInput.value, 10);
            if (!(n >= 1)) n = MAX_DEFAULT;
            if (n > MAX_LIMIT) n = MAX_LIMIT;
            if (isQris) MAX_QRIS = n; else MAX_MEMBERS = n;
            maxInput.value = n;
            try { localStorage.setItem(isQris ? MAX_KEY_QRIS : MAX_KEY, String(n)); } catch (e) { CS.log(e); }
            panel.querySelector(".maxTxt").textContent = n;
            if (tblBody.querySelector(".tbl-row")) refreshCount();
        });
        maxInput.addEventListener("keydown", (e) => { if (e.key === "Enter") maxInput.blur(); });

        function setStatus(msg, type) { stEl.textContent = msg; stEl.className = "st" + (type ? " " + type : ""); }

        panel._renderIssues = renderIssues;
        function renderIssues(list) {
            if (!list || !list.length) { issuesEl.innerHTML = ""; return; }
            const sign = isAdd ? "" : "-";
            issuesEl.innerHTML = `
                <div class="iss-hd">Perlu dicek manual (${list.length})<button type="button" class="iss-copy">Salin daftar</button></div>
                ${list.map((x) => `
                    <div class="iss ${x.status === "fail" ? "fail" : ""}">
                        <b>${esc(x.username)}</b>
                        <span class="amt">${sign}${esc(fmt(x.amount))}</span>
                        <span class="why">${esc(x.note || "tanpa keterangan")}</span>
                    </div>`).join("")}`;
            issuesEl.querySelector(".iss-copy").onclick = (e) => {
                copyText(list.map((x) => issueLine(x, M)).join("\n"));
                e.target.textContent = "Kesalin ✓";
                setTimeout(() => { e.target.textContent = "Salin daftar"; }, 1500);
            };
        }

        function rowHtml(r) {
            return `<div class="tbl-row${r.bad ? " bad" : ""}${r.amount >= 1000000 ? " big" : ""}">
                <input class="c-input" value="${esc(r.input)}" placeholder="ID / username">
                <input class="c-amount" value="${r.amount ? esc(fmt(r.amount)) : ""}" placeholder="nominal" inputmode="numeric">
                <div class="c-balance">–</div>
                ${isQris
                    ? `<input class="c-reason" value="${esc(r.reason)}" placeholder="TID qrishoki">`
                    : `<input class="c-reason" value="${esc(r.reason)}" placeholder="alasan" list="bsReasonList">`}
                <button class="tbl-del" aria-label="hapus">&times;</button>
            </div>`;
        }

        function wireRow(row) {
            const amtInput = row.querySelector(".c-amount");
            const markBad = () => {
                const inp = row.querySelector(".c-input").value.trim();
                const amt = parseAmount(amtInput.value.trim());
                row.classList.toggle("bad", !inp || !amt);
                row.classList.toggle("big", amt >= 1000000);   // nominal >=1jt = highlight
            };
            row.querySelector(".c-input").addEventListener("input", markBad);
            amtInput.addEventListener("input", markBad);
            // Rapihin nominal pakai titik ribuan pas selesai ngetik (blur), tapi tetap terima "17jt" dll
            amtInput.addEventListener("blur", () => {
                const n = parseAmount(amtInput.value.trim());
                if (n) amtInput.value = fmt(n);
                markBad();
            });
            // Alasan otomatis huruf besar; TID qrishoki dibiarin apa adanya
            if (!isQris) row.querySelector(".c-reason").addEventListener("input", (e) => { const p = e.target.selectionStart; e.target.value = e.target.value.toUpperCase(); e.target.setSelectionRange(p, p); });
            row.querySelector(".tbl-del").addEventListener("click", () => { row.remove(); refreshCount(); });
        }

        function setMetric(sel, val) { const el = panel.querySelector(sel); if (el) el.textContent = val; }
        function refreshCount() {
            const rows = Array.from(tblBody.querySelectorAll(".tbl-row"));
            if (!rows.length) {
                tblBody.innerHTML = `<div class="tbl-empty">Tempel daftar di atas, hasilnya muncul di sini buat dicek / diedit</div>`;
                setStatus("Tempel daftar dulu.");
                setMetric(".m-count", "0"); setMetric(".m-total-v", "0"); setMetric(".m-ok", "0"); setMetric(".m-bad", "0");
                return;
            }
            let ready = 0, total = 0;
            rows.forEach((row) => {
                const inp = row.querySelector(".c-input").value.trim();
                const amt = parseAmount(row.querySelector(".c-amount").value.trim());
                if (inp && amt) { ready++; total += amt; }
            });
            const over = ready > maxNow();
            setMetric(".m-count", String(ready));
            setMetric(".m-total-v", (isAdd ? "" : "-") + fmt(total));
            setMetric(".m-ok", "0"); setMetric(".m-bad", "0");
            setStatus(`${ready} member siap${over ? ` — lebih dari ${maxNow()}, cuma ${maxNow()} pertama yang diproses` : ""}.`, over ? "err" : "");
        }

        // paste -> bangun tabel (hanya saat textarea/defReason berubah, biar edit manual gak keinjek)
        function renderFromPaste() {
            if (running) return;
            issuesEl.innerHTML = "";
            const rows = isQris ? parseFlexible(ta.value, "", true) : parseFlexible(ta.value, defReason.value.trim().toUpperCase());
            if (!rows.length) { tblBody.innerHTML = `<div class="tbl-empty">Tempel daftar di atas, hasilnya muncul di sini buat dicek / diedit</div>`; setStatus("Tempel daftar dulu."); return; }
            tblBody.innerHTML = rows.map(rowHtml).join("");
            tblBody.querySelectorAll(".tbl-row").forEach(wireRow);
            refreshCount();
            loadBalances();
        }

        // Cek saldo tiap baris (satu-satu, biar gak ngebom server). Tampil di kolom Saldo.
        // Kalau saldo < nominal (mode kurang), sel-nya dikasih warna merah.
        let balGen = 0;
        async function loadBalances() {
            const gen = ++balGen;
            const rows = Array.from(tblBody.querySelectorAll(".tbl-row"));
            for (const row of rows) {
                if (gen !== balGen) return;   // ada preview baru, batalin
                const cell = row.querySelector(".c-balance");
                const input = row.querySelector(".c-input").value.trim();
                if (!input) { if (cell) cell.textContent = "–"; continue; }
                if (cell) { cell.textContent = "..."; cell.className = "c-balance loading"; }
                const bal = await fetchBalanceAny(input, mode);
                if (gen !== balGen) return;
                if (!cell) continue;
                if (bal === null) { cell.textContent = "?"; cell.className = "c-balance err"; continue; }
                cell.textContent = fmtBal(bal);
                cell.className = "c-balance";
                // mode kurang: tandai kalau saldo gak cukup buat nominalnya
                if (!isAdd) {
                    const amt = parseAmount(row.querySelector(".c-amount").value.trim());
                    if (amt && bal < amt) { cell.classList.add("kurang"); }
                }
                await sleep(120);
            }
        }

        let previewTimer = null;
        ta.addEventListener("input", () => { clearTimeout(previewTimer); previewTimer = setTimeout(renderFromPaste, 250); });
        defReason.addEventListener("input", () => { clearTimeout(previewTimer); previewTimer = setTimeout(renderFromPaste, 250); });

        clearBtn.onclick = () => { if (running) return; ta.value = ""; defReason.value = ""; issuesEl.innerHTML = ""; renderFromPaste(); };
        stopBtn.onclick = () => { stopFlag = true; setStatus("Stop diminta, nunggu langkah sekarang selesai...", "err"); };

        function lockInputs(lock) {
            startBtn.disabled = lock; clearBtn.disabled = lock; ta.disabled = lock; defReason.disabled = lock;
            panel.querySelectorAll(".tbl-row input,.tbl-del,.mode button,.presets button,.defReason,.maxMembers").forEach((el) => (el.disabled = lock));
        }
        function finishUI() { running = false; lockInputs(false); stopBtn.style.display = "none"; }
        function addOpenInstantButton() {
            if (panel.querySelector(".openInstant")) return;
            const b = document.createElement("button");
            b.className = "btn openInstant"; b.textContent = "Buka Instant Transaction";
            b.onclick = () => (location.href = INSTANT_URL);
            panel.querySelector(".acts").appendChild(b);
        }

        // ambil data dari TABEL + simpan ref elemen baris (biar status nempel ke baris yang bener).
        // Baris yang ID / nominalnya kosong ikut dicatat sebagai skip, biar ketahuan.
        function collectFromTable() {
            const items = [];
            const invalid = [];
            const seenRef = new Set();
            tblBody.querySelectorAll(".tbl-row").forEach((row) => {
                const input = row.querySelector(".c-input").value.trim();
                const amount = parseAmount(row.querySelector(".c-amount").value.trim());
                const cell = row.querySelector(".c-reason").value.trim();
                // QRISHOKI: kolom ke-4 = TID (Reference No), Reason selalu kosong
                const reason = isQris ? "" : (cell || defReason.value.trim()).toUpperCase();
                // TID diambil yang bentuknya UUID aja (kalau staff nempel teks lain di belakangnya, gak ikut ke Reference No)
                const ref = isQris ? ((cell.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i) || [cell])[0]) : "";
                if (!input || !amount) {
                    invalid.push({ input, username: input || "(ID kosong)", amount, status: "skip", note: !input ? "ID / username kosong" : "nominal kosong / gak kebaca", el: row });
                    return;
                }
                if (isQris && ref) {
                    const k = ref.toLowerCase();
                    if (seenRef.has(k)) {
                        invalid.push({ input, username: input, amount, status: "skip", note: "TID sama kayak baris di atasnya, diskip biar gak dobel", el: row });
                        return;
                    }
                    seenRef.add(k);
                }
                items.push({ input, amount, reason, ref, username: input, id: "", status: "wait", note: "", el: row });
            });
            return { items, invalid };
        }

        function paint(it) {
            if (!it.el) return;
            let tag = it.el.querySelector(".tag");
            if (!tag) { const del = it.el.querySelector(".tbl-del"); if (del) { tag = document.createElement("span"); tag.className = "tag"; del.replaceWith(tag); } }
            if (!tag) return;
            const map = { wait: ["Antri", ""], resolving: ["Cek", "run"], resolved: ["Siap", "run"], submitted: ["Kirim", "run"], ok: ["Beres", "ok"], skip: ["Skip", "skip"], fail: ["Gagal", "fail"] };
            const [lbl, cls] = map[it.status] || [it.status, ""];
            tag.textContent = lbl; tag.className = "tag " + cls;
        }

        startBtn.onclick = async () => {
            if (running) return;
            const collected = collectFromTable();
            let items = collected.items;
            const invalid = collected.invalid;
            if (!items.length) { setStatus("Gak ada baris yang siap (ID / nominal kosong semua).", "err"); return; }
            let extra = [];
            if (items.length > maxNow()) { extra = items.slice(maxNow()); items = items.slice(0, maxNow()); }

            const noReason = isQris ? null : items.find((x) => !x.reason);
            if (noReason) { setStatus(`Ada baris tanpa alasan (${noReason.input || "kosong"}). Isi alasan atau pilih preset default dulu.`, "err"); return; }

            const totalRp = items.reduce((s, x) => s + x.amount, 0);
            const verb = isQris ? "Tambah (QRISHOKI, tanpa Adjustment)" : isAdd ? "Tambah" : "KURANGI";
            let confirmMsg = `${verb} saldo ${items.length} member.\nTotal: ${isAdd ? "" : "-"}${fmt(totalRp)}`;
            if (isQris) { const noRef = items.filter((x) => !x.ref).length; if (noRef) confirmMsg += `\n${noRef} baris TID-nya kosong (Reference No kosong).`; }
            if (extra.length) confirmMsg += `\n\n${extra.length} member lebih dari batas ${maxNow()}, gak diproses sekarang.`;
            if (invalid.length) confirmMsg += `\n${invalid.length} baris diskip (ID / nominal kosong).`;
            if (!confirm(confirmMsg + "\n\nYakin lanjut?")) return;

            running = true; stopFlag = false; lockInputs(true); stopBtn.style.display = "";
            issuesEl.innerHTML = "";
            extra.forEach((it) => { it.status = "skip"; it.note = `lebih dari ${maxNow()} member, jalanin lagi di batch berikutnya`; paint(it); });
            invalid.forEach((it) => paint(it));
            items.forEach((it) => paint(it));

            // Tahap 1: resolve
            const resolved = [];
            for (const it of items) {
                if (stopFlag) break;
                it.status = "resolving"; paint(it);
                setStatus(`Cek member ${it.input}...`, "run");
                const r = isQris ? await resolveQrisAny(it.input, mode) : await resolveMemberAny(it.input, mode);
                if (!r.ok) {
                    it.status = "fail";
                    it.note = `${r.message || "member gak ketemu"} (dicari sebagai ${r.tried})`;
                } else if (!isAdd && r.balance < it.amount) {
                    it.status = "skip";
                    it.username = r.username;
                    it.note = `saldo cuma ${fmtBal(r.balance)}, gak cukup buat dikurangin ${fmt(it.amount)}`;
                } else {
                    it.id = r.id; it.username = r.username; it.key = r.key; it.status = "resolved";
                    if (isQris) it.formHtml = r.html;   // form deposit hasil Search, dipakai buat isi QRISHOKI
                    resolved.push(it);
                }
                paint(it);
                await sleep(150);
            }
            if (stopFlag) {
                items.forEach((it) => { if (it.status === "wait" || it.status === "resolving") { it.status = "skip"; it.note = "dihentikan (Stop) sebelum dicek"; paint(it); } });
            }

            const allIssues = () => collectIssues(invalid, extra, items);

            if (!resolved.length) {
                const issues = allIssues();
                setStatus("Gak ada member yang bisa diproses. Alasannya ada di bawah.", "err");
                renderIssues(issues);
                finishUI();
                bulkDoneAlert(0, issues, M);
                return;
            }

            // Foto daftar Instant SEBELUM submit (baris lama gak boleh ikut ke-confirm).
            // Kalau gagal ambil, BERHENTI di sini — belum ada saldo yang dikirim.
            if (!stopFlag) setStatus("Ambil daftar Instant Transaction dulu...", "run");
            const snap = stopFlag ? [] : await snapshotInstant(M);
            if (!snap) {
                resolved.forEach((it) => { it.status = "skip"; it.note = "gagal ambil daftar Instant (sesi habis / koneksi?). Belum ada yang dikirim, aman jalanin ulang"; paint(it); });
                const issues = allIssues();
                setStatus("Gagal ambil daftar Instant Transaction. Belum ada saldo yang dikirim.", "err");
                renderIssues(issues);
                finishUI();
                bulkDoneAlert(0, issues, M);
                return;
            }

            const confirmQueue = [];
            const toVerify = [];   // perlu dicek ke Instant dulu: semua withdrawal + yang koneksinya putus
            const queueItem = (it) => ({ username: it.username, amount: it.amount, ref: it.ref || "", status: "wait", note: "", el: it.el });
            if (isQris) {
                // QRISHOKI: satu-satu (form deposit biasa gak bisa multiple)
                const baseline = await flashBaseline();
                for (const it of resolved) {
                    if (stopFlag) break;
                    it.status = "submitted"; paint(it);
                    setStatus(`Isi form ${it.username} (QRISHOKI)...`, "run");
                    const pl = await buildQrisPayload(it.formHtml, it.amount, it.ref);
                    if (!pl.ok) { it.status = "skip"; it.note = pl.message + " — belum dikirim, aman dicoba lagi"; paint(it); continue; }
                    it.balBefore = await fetchBalanceAny(it.input, it.key);   // buat cek kalau ternyata langsung masuk tanpa Instant
                    setStatus(`Kirim ${it.username} +${fmt(it.amount)} via QRISHOKI...`, "run");
                    const r = await submitQrisDeposit(pl.fd, baseline);
                    if (r.hard) { it.status = "fail"; it.note = r.message; }
                    else { it.serverErr = !!r.error; it.serverMsg = r.message || ""; it.uncertain = !!r.uncertain; toVerify.push(it); }
                    paint(it); await sleep(300);
                }
            } else if (isAdd) {
                const groups = {};
                resolved.forEach((it) => { const k = it.amount + "|" + it.reason; (groups[k] = groups[k] || []).push(it); });
                for (const k of Object.keys(groups)) {
                    if (stopFlag) break;
                    const g = groups[k]; const amount = g[0].amount, reason = g[0].reason;
                    g.forEach((it) => { it.status = "submitted"; paint(it); });
                    setStatus(`Submit ${g.length} member @ ${fmt(amount)} (${reason})...`, "run");
                    const r = await submitDepositGroup(g.map((x) => x.id), amount, reason);
                    if (r.ok) g.forEach((it) => { it.status = bgConfirmChk.checked ? "submitted" : "ok"; paint(it); confirmQueue.push(queueItem(it)); });
                    else if (r.uncertain) g.forEach((it) => { it.uncertain = true; it.note = "respons putus, lagi dicek ke Instant"; paint(it); toVerify.push(it); });
                    else g.forEach((it) => { it.status = "fail"; it.note = "gagal submit: " + (r.message || "tanpa pesan dari server"); paint(it); });
                    await sleep(300);
                }
            } else {
                for (const it of resolved) {
                    if (stopFlag) break;
                    it.status = "submitted"; paint(it);
                    setStatus(`Submit ${it.username} -${fmt(it.amount)}...`, "run");
                    const r = await submitWithdrawal(String(it.id), it.amount, it.reason);
                    if (r.ok || r.uncertain) { it.uncertain = !!r.uncertain; toVerify.push(it); }
                    else { it.status = "fail"; it.note = "gagal submit: " + (r.message || "tanpa pesan dari server"); }
                    paint(it); await sleep(250);
                }
            }
            if (stopFlag) {
                resolved.forEach((it) => { if (it.status === "resolved") { it.status = "skip"; it.note = "dihentikan (Stop) sebelum disubmit"; paint(it); } });
            }

            // Verifikasi: transaksi beneran nongol di Instant sebagai baris BARU?
            if (toVerify.length) {
                setStatus(`Ngecek ${toVerify.length} transaksi beneran masuk ke Instant...`, "run");
                const found = new Set(await verifySubmitted(toVerify, M, snap));
                for (const it of toVerify) {
                    if (found.has(it) && isQris && !bgConfirmChk.checked) {
                        // Confirm sendiri: transaksinya udah dipastiin masuk Instant, sisanya staff yang confirm
                        it.status = "ok";
                        it.manual = true;
                        it.note = "masuk Instant (In Progress), tinggal confirm sendiri";
                    } else if (found.has(it)) {
                        it.status = bgConfirmChk.checked ? "submitted" : "ok";
                        it.note = it.uncertain ? "respons putus, tapi transaksinya masuk" : "";
                        confirmQueue.push(queueItem(it));
                    } else if (isQris) {
                        // Gak nongol di Instant: cek saldo dulu, jangan langsung dianggap gagal (bisa dobel kalau disubmit ulang)
                        const after = it.balBefore != null ? await fetchBalanceAny(it.input, it.key) : null;
                        if (after != null && after - it.balBefore >= it.amount - 1) {
                            it.status = "ok";
                            it.note = `gak lewat Instant, saldo langsung naik ${fmtBal(it.balBefore)} → ${fmtBal(after)}`;
                        } else if (it.serverErr) {
                            // Pesan error dari halaman BO belum tentu soal deposit ini -> jangan bilang "gagal" (bisa dobel kalau disubmit ulang)
                            it.status = "skip";
                            it.note = `panel ngasih pesan: "${it.serverMsg || "tanpa pesan"}" — cek Instant dulu, kalau gak ada baru submit ulang`;
                        } else {
                            it.status = "skip";
                            it.note = "gak ketemu di Instant & saldo gak naik — cek Transaction Record dulu, JANGAN submit ulang" + (it.serverMsg ? ` (pesan panel: ${it.serverMsg})` : "");
                        }
                    } else {
                        it.status = "fail";
                        it.note = it.uncertain
                            ? "koneksi putus & transaksinya GAK ADA di Instant — aman submit ulang (tetap cek dulu)"
                            : "server bilang ok, tapi transaksinya gak muncul di Instant (sesi habis?) — cek dulu sebelum submit ulang";
                    }
                    paint(it);
                }
            }
            // QRISHOKI yang langsung masuk saldo (gak lewat Instant) dihitung berhasil juga
            const directOk = isQris ? resolved.filter((x) => x.status === "ok").length : 0;

            if (!confirmQueue.length) {
                const issues = allIssues();
                const manualN = isQris ? resolved.filter((x) => x.manual).length : 0;
                if (directOk) {
                    setMetric(".m-ok", String(directOk)); setMetric(".m-bad", String(issues.length));
                    const what = manualN ? `${manualN} masuk Instant, tinggal confirm sendiri` + (directOk > manualN ? `, ${directOk - manualN} langsung masuk saldo` : "") : `${directOk} masuk`;
                    setStatus(`Selesai: ${what}${issues.length ? `, ${issues.length} perlu dicek manual (alasan di bawah)` : ""}.`, issues.length ? "err" : "ok");
                } else setStatus("Gak ada yang berhasil disubmit. Alasannya ada di bawah.", "err");
                renderIssues(issues);
                finishUI();
                bulkDoneAlert(directOk, issues, M, manualN ? "masuk Instant, tinggal confirm sendiri" : "");
                return;
            }

            if (bgConfirmChk.checked) {
                // CONFIRM TANPA PINDAH HALAMAN
                setStatus(`Submit beres (${confirmQueue.length}). Confirm di background...`, "run");
                confirmQueue.forEach((it) => paint({ el: it.el, status: "submitted", note: "nunggu confirm" }));
                await sleep(1200); // kasih waktu adjustment nongol di daftar instant
                await confirmBackground(confirmQueue, M, () => {
                    confirmQueue.forEach((it) => paint({ el: it.el, status: it.status === "wait" ? "submitted" : it.status, note: it.note }));
                }, snap, () => stopFlag);
                const ok = confirmQueue.filter((x) => x.status === "ok").length + directOk;
                const issues = collectIssues(invalid, extra, items.filter((x) => x.status !== "submitted"), confirmQueue);
                setMetric(".m-ok", String(ok)); setMetric(".m-bad", String(issues.length));
                setStatus(`Selesai: ${ok} ke-confirm${issues.length ? `, ${issues.length} perlu dicek manual (alasan di bawah)` : ""}.`, issues.length ? "err" : "ok");
                renderIssues(issues);
                finishUI();
                bulkDoneAlert(ok, issues, M);
                return;
            }

            // Yang ke-skip sebelum pindah halaman ikut disimpan, biar muncul di hasil akhir
            const preIssues = allIssues();
            const q = {
                mode: M,
                items: confirmQueue.map((x) => ({ username: x.username, amount: x.amount, status: x.status, note: x.note })),
                preIssues,
                autoConfirm: autoConfirmChk.checked, returnTo: location.href, site: SITE, ts: Date.now(),
                snapshot: snap,   // baris lama yang gak boleh ikut ke-confirm di halaman Instant
            };
            saveQueue(q);
            renderIssues(preIssues);
            if (autoConfirmChk.checked) {
                setStatus(`Submit beres (${confirmQueue.length}). Buka instant transaction buat confirm...`, "ok");
                await sleep(preIssues.length ? 1800 : 900); location.href = INSTANT_URL;
            } else {
                setStatus(`Submit beres (${confirmQueue.length}). Auto confirm mati — confirm manual, atau klik tombol di bawah.`, "ok");
                addOpenInstantButton(); finishUI();
            }
        };

        if (!isQris) showResultIfAny(panel, isAdd);   // hasil confirm pindah halaman cuma punya Bulk
    }

    function showResultIfAny(panel, isAdd) {
        let result = null;
        try { result = JSON.parse(localStorage.getItem(RESULT_KEY) || "null"); } catch (e) { CS.log(e); }
        if (!result || !result.items) return;
        if (Date.now() - (result.ts || 0) > CS.RESULT_MAX_AGE) { try { localStorage.removeItem(RESULT_KEY); } catch (e) { CS.log(e); } return; }
        if (result.mode && result.mode !== MODE) return;
        try { localStorage.removeItem(RESULT_KEY); } catch (e) { CS.log(e); }

        const back = document.getElementById("bulkSaldoBack");
        if (back) back.classList.remove("bs-hide");
        const tblBody = panel.querySelector(".tbl-body");
        const stEl = panel.querySelector(".st");
        const all = (result.preIssues || []).concat(result.items);
        const map = { ok: ["Beres", "ok"], skip: ["Skip", "skip"], fail: ["Gagal", "fail"] };
        tblBody.innerHTML = all.map((it) => {
            const [lbl, cls] = map[it.status] || [it.status, ""];
            return `<div class="tbl-row"><input value="${esc(it.username)}" disabled><input value="${(isAdd ? "" : "-") + esc(fmt(it.amount))}" disabled><div class="c-balance">–</div><input value="${esc(it.note || "")}" disabled><span class="tag ${cls}">${lbl}</span></div>`;
        }).join("");
        const ok = result.items.filter((x) => x.status === "ok").length;
        const issues = collectIssues(all);
        stEl.textContent = `Selesai: ${ok} ke-confirm${issues.length ? `, ${issues.length} perlu dicek manual (alasan di bawah)` : ""}.`;
        stEl.className = "st " + (issues.length ? "err" : "ok");
        if (panel._renderIssues) panel._renderIssues(issues);
        setTimeout(() => bulkDoneAlert(ok, issues, result.mode || MODE), 400);
    }

    // ===== instant page confirm =====
    function buildFloat(mode) {
        injectStyle();
        let f = document.getElementById("bulkSaldoFloat");
        if (!f) {
            f = document.createElement("div");
            f.id = "bulkSaldoFloat";
            f.className = "bs-float " + (mode === "add" ? "bs-add" : "bs-kurang");
            f.innerHTML = `<div class="fh"><b>${mode === "add" ? "Bulk confirm deposit" : "Bulk confirm withdrawal"}</b><span class="fp"></span></div><div class="fb"></div>`;
            document.body.appendChild(f);
        }
        return f;
    }
    function renderFloat(q) {
        const f = buildFloat(q.mode);
        const done = q.items.filter((x) => x.status !== "wait").length;
        f.querySelector(".fp").textContent = `${done}/${q.items.length}`;
        const sign = q.mode === "add" ? "" : "-";
        const all = (q.preIssues || []).concat(q.items);
        f.querySelector(".fb").innerHTML = all.map((it) => {
            const cls = it.status === "ok" ? "s-ok" : it.status === "fail" ? "s-fail" : it.status === "skip" ? "s-skip" : "s-wait";
            const lbl = it.status === "ok" ? "beres" : it.status === "fail" ? "gagal" : it.status === "skip" ? "skip" : "antri";
            const why = (it.status === "skip" || it.status === "fail") && it.note
                ? `<div class="fwhy ${it.status === "fail" ? "fail" : ""}">${esc(it.note)}</div>` : "";
            return `<div class="fi"><b>${esc(it.username)}</b> <span style="opacity:.7">${sign}${esc(fmt(it.amount))}</span><small class="${cls}">${lbl}</small></div>${why}`;
        }).join("");
    }
    async function runConfirm(q) {
        renderFloat(q);
        const mode = q.mode;
        const snap = new Set(q.snapshot || []);
        let rows = [];
        for (let i = 0; i < 40; i++) { rows = scanRows(getAllInstantRows(), mode); if (rows.some((r) => r.match && r.inProgress && !snap.has(rowKey(r)))) break; await sleep(500); }
        await sleep(800);
        rows = scanRows(getAllInstantRows(), mode);
        const used = new Set();
        for (const item of q.items) {
            if (item.status !== "wait") continue;
            let match = null;
            for (let idx = 0; idx < rows.length; idx++) {
                if (used.has(idx)) continue;
                const r = rows[idx];
                if (!r.match || !r.inProgress || !r.confirmLink) continue;
                if (snap.has(rowKey(r))) continue; // baris lama (sebelum submit) -> jangan
                if (r.username.toLowerCase() !== item.username.toLowerCase()) continue;
                if (r.amount === item.amount) { match = { idx, r }; break; }
            }
            if (!match) { item.status = "skip"; item.note = missReason(rows, item, used, mode, snap); saveQueue(q); renderFloat(q); continue; }
            used.add(match.idx);
            const res = await confirmRow(match.r);
            item.status = res.ok ? "ok" : "fail"; item.note = res.ok ? "" : (res.message || "gagal confirm");
            saveQueue(q); renderFloat(q); await sleep(400);
        }
        try { localStorage.setItem(RESULT_KEY, JSON.stringify({ mode, items: q.items, preIssues: q.preIssues || [], ts: Date.now() })); } catch (e) { CS.log(e); }
        clearQueue();
        const ok = q.items.filter((x) => x.status === "ok").length;
        const bad = collectIssues(q.preIssues || [], q.items).length;
        buildFloat(mode).querySelector(".fp").textContent = `${ok} beres${bad ? ` · ${bad} cek` : ""}`;
        if (q.autoConfirm && q.returnTo) { await sleep(bad ? 4000 : 2600); location.href = q.returnTo; }
    }

    // Dipakai Deposit satuan (modul CS Tools di atas) — satu jalur submit & confirm sama Bulk.
    if (MODE) CS.saldo = { resolveMember, submitDepositGroup, snapshotInstant, verifySubmitted, confirmBackground };

    function boot() {
        if (MODE) {
            buildPanel(MODE);

        }
        else if (isInstantPage) {
            const q = loadQueue();
            if (!q || !q.items) return;
            if (!q.items.some((x) => x.status === "wait")) { clearQueue(); return; }
            const stale = Date.now() - (q.ts || 0) > CS.QUEUE_MAX_AGE;
            if (stale || (q.site && q.site !== SITE)) {
                // Antrian kelamaan (browser ketutup / error di tengah jalan). JANGAN auto-confirm.
                clearQueue();
                q.items.forEach((it) => { if (it.status === "wait") { it.status = "skip"; it.note = "antrian kadaluarsa (lebih dari 5 menit), gak di-confirm otomatis — cek manual"; } });
                renderFloat(q);
                return;
            }
            runConfirm(q);
        }
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
})();
const panel = document.getElementById("bulkSaldoPanel"), back = document.getElementById("bulkSaldoBack");
panel.classList.remove("bs-hide"); panel.remove(); back.remove();
return panel;
};
