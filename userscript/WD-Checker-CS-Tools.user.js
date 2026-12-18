// ==UserScript==
// @name         CS Tools (WD Checker)
// @namespace    http://tampermonkey.net/
// @version      3.1.0
// @description  CS Tools di halaman BO: Account Manager, Rekening Checker, Deposit satuan, Bulk saldo (add & kurang), QRISHOKI, ShopeePay. WD Checker ada di web https://stevenkwok07.github.io/admin/
// @author       You
// @include      *
// @icon         https://www.google.com/s2/favicons?sz=64&domain=ug-admin4.com
// @grant        none
// ==/UserScript==
(async function () {
"use strict";

// ============================================================================
// CS CORE — helper bersama buat semua modul di file ini (dulu tiap modul punya
// versi sendiri: token, esc, sleep, deteksi situs). Ubah di sini = berlaku semua.
// ============================================================================

// @include * tetap dipakai (domain panel sering ganti), tapi di luar domain yang
// ada kata "admin" script langsung berhenti — gak nyentuh website lain.
if (!/admin|backoffice/i.test(location.hostname)) return;

// ============================================================================
// LOGIN — semua fitur baru jalan sesudah login (ID + PW).
// Yang disimpan cuma hash, bukan password-nya. Ini cuma pagar biar orang lain
// nggak asal pakai; script di browser tetap bisa dibongkar orang yang ngerti.
// Versi extension: login disimpan global lewat extension (sekali login buat semua web).
// Versi Tampermonkey: login disimpan per web (localStorage), berlaku WDC_AUTH_JAM jam.
// ============================================================================
const WDC_AUTH_HASH = "84e3bfd7967757b90c0ee2ec01e06ec0090c625af5ab4e43248a4ecdc3b1ec3e";
const WDC_AUTH_KEY = "wdc_auth_v1";
const WDC_AUTH_JAM = 12;
async function wdcHash(id, pw) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("wdc-v1|" + String(id).trim().toUpperCase() + "|" + String(pw)));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function wdcAuthLokal() {
    try { const a = JSON.parse(localStorage.getItem(WDC_AUTH_KEY) || "null"); return !!a && a.h === WDC_AUTH_HASH && a.until > Date.now(); } catch (e) { return false; }
}
async function wdcGate() {
    const de = document.documentElement;
    const viaExt = de.getAttribute("data-wdc-ext") === "1";
    if (viaExt) {   // tunggu bridge extension baca status login dari chrome.storage
        for (let i = 0; i < 40 && !de.hasAttribute("data-wdc-auth"); i++) await new Promise((r) => setTimeout(r, 50));
        if (de.getAttribute("data-wdc-auth") === WDC_AUTH_HASH) return true;
    } else if (wdcAuthLokal()) return true;
    if (window.top !== window.self) return false;   // iframe: nggak usah nampilin form login
    return new Promise((selesai) => {
        const back = document.createElement("div");
        back.id = "wdcLoginBack";
        back.innerHTML = `<style>
#wdcLoginBack{position:fixed;right:18px;bottom:18px;z-index:2147483646;font:13px/1.4 "Segoe UI",system-ui,sans-serif}
#wdcLoginBack form{width:250px;background:#08112a;color:#fff;border:1px solid #22d3ee;border-radius:12px;padding:14px;box-shadow:0 0 24px -4px rgba(34,211,238,.6)}
#wdcLoginBack b{display:block;font-size:14px;margin-bottom:8px}
#wdcLoginBack input{width:100%;box-sizing:border-box;margin:0 0 8px;padding:7px 9px;border-radius:8px;border:1px solid #1e3f8a;background:#050b1d;color:#fff;outline:none}
#wdcLoginBack button{width:100%;padding:8px;border:0;border-radius:8px;background:linear-gradient(90deg,#0891b2,#2563eb);color:#fff;font-weight:700;cursor:pointer}
#wdcLoginBack .e{color:#f87171;min-height:16px;font-size:12px;margin-bottom:6px}
#wdcLoginBack .x{position:absolute;right:10px;top:8px;cursor:pointer;color:#8aa4d6}
</style><form autocomplete="off"><span class="x" title="Tutup">✕</span><b>🔒 WD Checker + CS Tools</b>
<input name="uid" placeholder="ID" autocomplete="off"><input name="pw" type="password" placeholder="Password" autocomplete="off">
<div class="e"></div><button type="submit">Login</button></form>`;
        document.body.appendChild(back);
        const f = back.querySelector("form");
        f.querySelector(".x").onclick = () => { back.remove(); selesai(false); };
        f.addEventListener("submit", async (e) => {
            e.preventDefault();
            const h = await wdcHash(f.elements.uid.value, f.elements.pw.value);
            if (h !== WDC_AUTH_HASH) { f.querySelector(".e").textContent = "ID atau password salah"; f.elements.pw.value = ""; return; }
            const until = Date.now() + WDC_AUTH_JAM * 3600e3;
            if (viaExt) window.postMessage({ wdcLogin: h, until }, location.origin);
            else { try { localStorage.setItem(WDC_AUTH_KEY, JSON.stringify({ h, until })); } catch (e2) {} }
            back.remove();
            selesai(true);
        });
        setTimeout(() => f.elements.uid.focus(), 50);
    });
}
if (!(await wdcGate())) return;

// Objek halaman asli (jQuery, variabel BO). Di Tampermonkey dengan @grant, window = sandbox.
const PW = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;   // eslint-disable-line no-undef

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

(function () {
    "use strict";

    const CONFIG = {
        PATHS: {
            ACCOUNT: "/account_listing",
            DEPOSIT: "/admin_deposit"
        }
    };

    function cleanPath(path) {
        if (!path) return "/";
        return path.replace(/\/+/g, "/").replace(/\/+$/, "") || "/";
    }

    const currentPath = cleanPath(location.pathname);
    const isAccountPage = currentPath === CONFIG.PATHS.ACCOUNT || currentPath.startsWith(CONFIG.PATHS.ACCOUNT + "/");
    const isDepositPage = currentPath === CONFIG.PATHS.DEPOSIT || currentPath.startsWith(CONFIG.PATHS.DEPOSIT + "/");

    // Catatan: auto-confirm lama (simpan pending -> pindah ke Instant -> klik confirm -> balik)
    // udah DIHAPUS. Deposit satuan sekarang confirm di background lewat modul Bulk (CS.saldo),
    // jadi gak ada lagi dua sistem confirm yang bisa balapan di halaman Instant.

    // =========================================================
    // GLOBAL UPPERCASE STYLE — "Account Name" tetap kapital di SEMUA
    // halaman (termasuk tab Bank Listing di member details).
    // =========================================================
    (function injectGlobalUppercaseStyle() {
        if (document.getElementById("csToolsUppercaseStyle")) return;
        const style = document.createElement("style");
        style.id = "csToolsUppercaseStyle";
        style.textContent = `
            [id^="firstname_"][id$="_display"]{text-transform:uppercase}
            [id^="acc_name_"]{text-transform:uppercase}
        `;
        document.head.appendChild(style);
    })();

    if (document.getElementById("csToolsBox")) return;

    // =========================================================
    // HELPERS
    // =========================================================
    function sleep(ms) {
        return CS.sleep(ms);
    }

    function clickElement(element) {
        if (!element) return false;
        try {
            element.click();
            return true;
        } catch (error) {
            return false;
        }
    }

    function setValue(element, value) {
        if (!element) return false;
        element.focus();
        element.value = value;
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
        element.dispatchEvent(new Event("blur", { bubbles: true }));
        return true;
    }

    async function waitFor(selector, maxTry = 30, delay = 100) {
        const selectors = Array.isArray(selector) ? selector : [selector];
        for (let i = 0; i < maxTry; i++) {
            for (const sel of selectors) {
                const element = document.querySelector(sel);
                if (element && element.offsetParent !== null) {
                    return element;
                }
            }
            await sleep(delay);
        }
        return null;
    }

    // Sama kayak waitFor, tapi nyarinya cuma di dalam satu elemen (misal satu baris tabel)
    async function csWaitIn(root, selector, maxTry = 30, delay = 100) {
        for (let i = 0; i < maxTry; i++) {
            const el = root && root.isConnected ? root.querySelector(selector) : null;
            if (el && el.offsetParent !== null) return el;
            await sleep(delay);
        }
        return null;
    }

    // =========================================================
    // SITE ADAPTER — giga-ns3-admin.com vs UG punya format request beda
    // =========================================================
    const RK_SITE = CS.SITE;

    // Batas rekening per method (bank / e-wallet) per member (Active + Inactive).
    const RK_MAX_PER_METHOD = 5;

    // CADANGAN kalau halaman gagal dibaca. Nilai asli SELALU diambil dari dropdown halaman.
    const RK_BANK_OPTIONS_BY_SITE = {
        giga: ['BCA', 'MANDIRI', 'BNI', 'BRI', 'CIMB NIAGA', 'SEABANK'].map((n) => ({ name: n, value: n })),
        ug: [
            { name: 'BCA', value: '1506' },
            { name: 'MANDIRI', value: '1507' },
            { name: 'BNI', value: '1508' },
            { name: 'BRI', value: '1509' },
            { name: 'CIMB', value: '1510' },
            { name: 'BSI', value: '1678' },
            { name: 'SEABANK', value: '1746' },
        ],
    };
    const RK_EWALLET_OPTIONS_BY_SITE = {
        giga: ['DANA', 'GOPAY', 'LINKAJA', 'OVO'].map((n) => ({ name: n, value: n })),
        ug: [
            { name: 'OVO', value: '475' },
            { name: 'GOPAY', value: '476' },
            { name: 'DANA', value: '477' },
            { name: 'LINKAJA', value: '478' },
        ],
    };
    const RK_BANK_OPTIONS = RK_BANK_OPTIONS_BY_SITE[RK_SITE];
    const RK_EWALLET_OPTIONS = RK_EWALLET_OPTIONS_BY_SITE[RK_SITE];

    const RK_FALLBACK_LOGO = {
        ug: "https://files.sitestatic.net/ImageFile/iMlQMVPsqh0ZdflmzkuyjPVYjxjrucJ3qO3PDOWQ.webp",
        giga: "https://files.sitestatic.net/ImageFile/20250526232613000000fdf89dd484__MEGA777__310x80.png",
    };

    // Endpoint yang me-render modal "New Bank" / "New E-Wallet".
    // GIGA: /add_bank_listing = NAMPILIN modal (POST), /add_new_bank = SIMPAN.
    // UG: /add_bank_listing = SIMPAN (POST), modal diambil lewat GET di path yang sama.
    const RK_ADD_FORM_PATHS = {
        ug: {
            bank: (id, name) => ({
                url: `/add_bank_listing/${id}?name=${encodeURIComponent(name || '')}`,
                method: 'GET',
            }),
            ewallet: (id, name) => ({
                url: `/add_bank_listing/${id}?name=${encodeURIComponent(name || '')}&method=7`,
                method: 'GET',
            }),
        },
        giga: {
            bank: (id) => ({ url: '/add_bank_listing', method: 'POST', fields: { player_id: id, method: '5' } }),
            ewallet: (id) => ({ url: '/add_bank_listing', method: 'POST', fields: { player_id: id, method: '7' } }),
        },
    };

    const rkOptionCache = { bank: null, ewallet: null };

    // =========================================================
    // WARNA PILL PER BRAND
    // =========================================================
    const RK_PILL_COLORS = {
        BCA: { bg: 'rgba(55,138,221,.16)', border: 'rgba(55,138,221,.35)', text: '#7fb7f0', textLight: '#0C447C', activeBg: '#378ADD', activeText: '#ffffff' },
        MANDIRI: { bg: 'rgba(29,158,117,.18)', border: 'rgba(29,158,117,.38)', text: '#5dcaa5', textLight: '#0a5c44', activeBg: '#1D9E75', activeText: '#ffffff' },
        BNI: { bg: 'rgba(216,90,48,.18)', border: 'rgba(216,90,48,.38)', text: '#f0997b', textLight: '#8a3517', activeBg: '#D85A30', activeText: '#ffffff' },
        BRI: { bg: 'rgba(24,95,165,.2)', border: 'rgba(24,95,165,.4)', text: '#85b7eb', textLight: '#0C447C', activeBg: '#185FA5', activeText: '#ffffff' },
        CIMB: { bg: 'rgba(226,75,74,.18)', border: 'rgba(226,75,74,.38)', text: '#f09595', textLight: '#8f2323', activeBg: '#E24B4A', activeText: '#ffffff' },
        CIMBNIAGA: { bg: 'rgba(226,75,74,.18)', border: 'rgba(226,75,74,.38)', text: '#f09595', textLight: '#8f2323', activeBg: '#E24B4A', activeText: '#ffffff' },
        BSI: { bg: 'rgba(99,153,34,.18)', border: 'rgba(99,153,34,.38)', text: '#97c459', textLight: '#2e5a0d', activeBg: '#639922', activeText: '#ffffff' },
        SEABANK: { bg: 'rgba(239,159,39,.18)', border: 'rgba(239,159,39,.4)', text: '#f5c26b', textLight: '#7a5305', activeBg: '#EF9F27', activeText: '#412402' },
        DANA: { bg: 'rgba(55,138,221,.16)', border: 'rgba(55,138,221,.35)', text: '#7fb7f0', textLight: '#0C447C', activeBg: '#378ADD', activeText: '#ffffff' },
        GOPAY: { bg: 'rgba(99,153,34,.18)', border: 'rgba(99,153,34,.38)', text: '#97c459', textLight: '#2e5a0d', activeBg: '#639922', activeText: '#ffffff' },
        LINKAJA: { bg: 'rgba(226,75,74,.18)', border: 'rgba(226,75,74,.38)', text: '#f09595', textLight: '#8f2323', activeBg: '#E24B4A', activeText: '#ffffff' },
        OVO: { bg: 'rgba(127,119,221,.2)', border: 'rgba(127,119,221,.4)', text: '#afa9ec', textLight: '#3C3489', activeBg: '#7F77DD', activeText: '#ffffff' },
        DANAMON: { bg: 'rgba(234,88,12,.14)', border: 'rgba(234,88,12,.36)', text: '#fb923c', textLight: '#9a3412', activeBg: '#EA580C', activeText: '#ffffff' },
        SUPERQRIS: { bg: 'rgba(219,39,119,.13)', border: 'rgba(219,39,119,.34)', text: '#f472b6', textLight: '#9d174d', activeBg: '#DB2777', activeText: '#ffffff' },
        QRISHOKI: { bg: 'rgba(124,58,237,.13)', border: 'rgba(124,58,237,.34)', text: '#a78bfa', textLight: '#5b21b6', activeBg: '#7C3AED', activeText: '#ffffff' },
        QRISANDA: { bg: 'rgba(8,145,178,.13)', border: 'rgba(8,145,178,.34)', text: '#22d3ee', textLight: '#155e75', activeBg: '#0891B2', activeText: '#ffffff' },
        QRIS: { bg: 'rgba(225,29,72,.12)', border: 'rgba(225,29,72,.32)', text: '#fb7185', textLight: '#9f1239', activeBg: '#E11D48', activeText: '#ffffff' },
        JAGO: { bg: 'rgba(202,138,4,.15)', border: 'rgba(202,138,4,.38)', text: '#facc15', textLight: '#854d0e', activeBg: '#CA8A04', activeText: '#ffffff' },
        PERMATA: { bg: 'rgba(22,163,74,.13)', border: 'rgba(22,163,74,.34)', text: '#4ade80', textLight: '#166534', activeBg: '#16A34A', activeText: '#ffffff' },
        BTN: { bg: 'rgba(37,99,235,.13)', border: 'rgba(37,99,235,.34)', text: '#60a5fa', textLight: '#1e40af', activeBg: '#2563EB', activeText: '#ffffff' },
        JENIUS: { bg: 'rgba(14,165,233,.13)', border: 'rgba(14,165,233,.34)', text: '#38bdf8', textLight: '#075985', activeBg: '#0EA5E9', activeText: '#ffffff' },
        SHOPEEPAY: { bg: 'rgba(238,77,45,.15)', border: 'rgba(238,77,45,.38)', text: '#ff8a6b', textLight: '#a12a0f', activeBg: '#EE4D2D', activeText: '#ffffff' },
    };
    // Panel kadang nulisnya "SHOPEE" doang — warnanya disamain
    RK_PILL_COLORS.SHOPEE = RK_PILL_COLORS.SHOPEEPAY;
    // Bank / e-wallet yang belum ada warnanya di atas dapet warna dari palet ini (tetap sama tiap dibuka)
    const RK_PILL_FALLBACK = [
        { bg: 'rgba(13,148,136,.13)', border: 'rgba(13,148,136,.34)', text: '#2dd4bf', textLight: '#115e59', activeBg: '#0D9488', activeText: '#ffffff' },
        { bg: 'rgba(192,38,211,.12)', border: 'rgba(192,38,211,.32)', text: '#e879f9', textLight: '#86198f', activeBg: '#C026D3', activeText: '#ffffff' },
        { bg: 'rgba(101,163,13,.14)', border: 'rgba(101,163,13,.36)', text: '#a3e635', textLight: '#3f6212', activeBg: '#65A30D', activeText: '#ffffff' },
        { bg: 'rgba(79,70,229,.12)', border: 'rgba(79,70,229,.32)', text: '#818cf8', textLight: '#3730a3', activeBg: '#4F46E5', activeText: '#ffffff' },
        { bg: 'rgba(217,119,6,.14)', border: 'rgba(217,119,6,.36)', text: '#fbbf24', textLight: '#92400e', activeBg: '#D97706', activeText: '#ffffff' },
        { bg: 'rgba(71,85,105,.13)', border: 'rgba(71,85,105,.34)', text: '#94a3b8', textLight: '#334155', activeBg: '#475569', activeText: '#ffffff' },
    ];

    function rkPillStyle(name) {
        const key = rkNormBankName(name);
        if (!key) return '';
        let c = RK_PILL_COLORS[key];
        if (!c) {
            let h = 0;
            for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
            c = RK_PILL_FALLBACK[h % RK_PILL_FALLBACK.length];
        }
        return `--pill-bg:${c.bg};--pill-border:${c.border};--pill-text:${c.text};--pill-text-light:${c.textLight};--pill-active-bg:${c.activeBg};--pill-active-text:${c.activeText}`;
    }

    // =========================================================
    // FILTER TAMPILAN BANK / E-WALLET — disimpan PER LINK (hostname).
    // Yang disimpan = daftar yang DISEMBUNYIKAN.
    // =========================================================
    const RK_FILTER_KEY = 'csTools_pillFilter_' + location.hostname;

    function rkLoadFilter() {
        try {
            const o = JSON.parse(localStorage.getItem(RK_FILTER_KEY) || '{}');
            return {
                bank: Array.isArray(o.bank) ? o.bank.map(String) : [],
                ewallet: Array.isArray(o.ewallet) ? o.ewallet.map(String) : [],
            };
        } catch (e) {
            return { bank: [], ewallet: [] };
        }
    }

    function rkSaveFilter(f) {
        try { localStorage.setItem(RK_FILTER_KEY, JSON.stringify(f)); } catch (e) { CS.log(e); }
    }

    // Biar banyak kartu yang loading barengan gak nembak form tambah berkali-kali
    const rkOptionInflight = { bank: null, ewallet: null };
    function rkFetchOptionsFromAddForm(kind, playerId, accName) {
        if (rkOptionCache[kind]) return Promise.resolve(rkOptionCache[kind]);
        if (rkOptionInflight[kind]) return rkOptionInflight[kind];
        const p = rkFetchOptionsFromAddFormRaw(kind, playerId, accName)
            .finally(() => { rkOptionInflight[kind] = null; });
        rkOptionInflight[kind] = p;
        return p;
    }

    async function rkFetchOptionsFromAddFormRaw(kind, playerId, accName) {
        if (rkOptionCache[kind]) return rkOptionCache[kind];
        const build = (RK_ADD_FORM_PATHS[RK_SITE] || {})[kind];
        if (!build) return null;
        try {
            const spec = build(playerId, accName);
            let res;
            if (spec.method === 'POST') {
                const fd = new FormData();
                fd.append('_token', rkGetToken());
                Object.entries(spec.fields || {}).forEach(([k, v]) => fd.append(k, v));
                res = await fetch(spec.url, { method: 'POST', body: fd, credentials: 'same-origin' });
            } else {
                res = await fetch(spec.url, { credentials: 'same-origin' });
            }
            if (!res.ok) return null;
            const html = await res.text();
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const sel = doc.querySelector('#bank_name, select[name="bank_name"]');
            if (!sel) return null;
            const opts = Array.from(sel.options || [])
                .filter((o) => o.value)
                .map((o) => ({ name: o.textContent.trim(), value: o.value }));
            if (!opts.length) return null;
            const looksEwallet = rkIsEwalletOptionList(opts);
            if ((kind === 'ewallet') !== looksEwallet) return null;
            rkOptionCache[kind] = opts;
            return opts;
        } catch (e) {
            return null;
        }
    }

    // =========================================================
    // REKENING CHECKER HELPERS
    // =========================================================
    function rkGetToken() {
        return CS.token();
    }

    // Notifikasi muncul di ATAS-tengah layar, ditumpuk (yang baru di bawah yang lama),
    // ukuran lebih gede biar kebaca. error/warn nempel lebih lama karena lebih penting.
    let rkToastHost = null;
    function rkToastContainer() {
        if (rkToastHost && rkToastHost.isConnected) return rkToastHost;
        rkToastHost = document.createElement('div');
        rkToastHost.id = 'csToastHost';
        rkToastHost.style.cssText = `
          position: fixed; top: 135px; left: 50%; transform: translateX(-50%);
          z-index: 2147483647; display: flex; flex-direction: column; align-items: center; gap: 8px;
          width: max-content; max-width: 92vw; pointer-events: none;
        `;
        document.body.appendChild(rkToastHost);
        return rkToastHost;
    }
    function rkToast(msg, type, ms) {
        const map = {
            error: { dot: '#dc2626', bg: '#ffffff', border: 'rgba(220,38,38,.45)' },
            warn:  { dot: '#d97706', bg: '#ffffff', border: 'rgba(217,119,6,.5)' },
            ok:    { dot: '#16a34a', bg: '#ffffff', border: 'rgba(22,163,74,.45)' },
        };
        const c = map[type] || map.ok;
        const host = rkToastContainer();
        const el = document.createElement('div');
        el.style.cssText = `
          display: flex; align-items: center; gap: 11px; pointer-events: auto; cursor: pointer;
          background: ${c.bg}; color: #0f172a; border: 1px solid ${c.border};
          padding: 13px 20px; border-radius: 14px; max-width: 560px;
          font: 700 14.5px/1.4 "Manrope", "Segoe UI", -apple-system, Roboto, sans-serif;
          box-shadow: 0 12px 32px rgba(15,23,42,.16); opacity: 0; transform: translateY(-10px);
          transition: opacity .18s ease, transform .18s ease;
        `;
        const dot = document.createElement('span');
        dot.style.cssText = `width:10px;height:10px;border-radius:50%;flex-shrink:0;background:${c.dot};box-shadow:0 0 0 4px ${c.dot}33`;
        const text = document.createElement('span');
        text.textContent = msg;
        el.appendChild(dot);
        el.appendChild(text);
        host.appendChild(el);
        // Batasi 4 toast; yang paling lama dibuang biar gak numpuk kepanjangan
        while (host.children.length > 4) host.removeChild(host.firstChild);
        requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'translateY(0)'; });
        const life = ms || (type === 'error' ? 7000 : type === 'warn' ? 6000 : 3800);
        const kill = () => {
            if (el._dead) return;
            el._dead = true;
            el.style.opacity = '0';
            el.style.transform = 'translateY(-10px)';
            setTimeout(() => el.remove(), 200);
        };
        const timer = setTimeout(kill, life);
        el.addEventListener('click', () => { clearTimeout(timer); kill(); }); // klik buat nutup lebih cepat
    }

    function rkCopyText(text) {
        const done = () => rkToast('Kesalin: ' + text, 'ok');
        const fallback = () => {
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
                document.body.appendChild(ta);
                ta.select();
                const ok = document.execCommand('copy');
                ta.remove();
                ok ? done() : rkToast('Gagal nyalin', 'error');
            } catch (e) {
                rkToast('Gagal nyalin', 'error');
            }
        };
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(done, fallback);
        } else {
            fallback();
        }
    }

    function rkEscapeHtml(str) {
        return CS.esc(str);
    }

    // Ambil angkanya aja (spasi, strip, titik dibuang). Dipakai buat semua perbandingan nomor.
    function rkDigits(str) {
        return String(str || '').replace(/\D/g, '');
    }

    // Kunci pembanding nomor: 082323504308, 82323504308, 6282323504308, +62 823-2350-4308 -> 82323504308.
    // Awalan 62 (kalau lanjut 8) & nol di depan dibuang, biar nomor yang sama beda format tetap ketauan dobel.
    function rkNumKey(str) {
        let d = rkDigits(str);
        if (/^628\d{6,}$/.test(d)) d = d.slice(2);
        d = d.replace(/^0+/, '');
        return d;
    }

    // Semua bentuk nomor yang perlu dicari ke panel: nomor asli, inti, 0+inti, 62+inti.
    // Dicari satu-satu biar ketemu walau pencarian panel ternyata persis/awalan, bukan cocok sebagian.
    function rkNumVariants(str) {
        const d = rkDigits(str);
        const k = rkNumKey(str);
        const set = new Set([d]);
        if (k.length >= 7) {
            set.add(k);
            if (/^8/.test(k)) { set.add('0' + k); set.add('62' + k); }
        }
        return Array.from(set).filter(Boolean);
    }

    function rkNormBankName(str) {
        return String(str || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    }

    // =========================================================
    // PARSER PESAN STAFF — baca pesan bebas dari staff jadi:
    //   searchNo            : buat nyari member
    //   site                : nama website yang disebut staff (VIP333, vhoki, dll), cuma info
    //   action              : 'rename' | 'add' | 'replace' | 'fix' | 'unknown' | null
    //     add     = tambah rekening baru
    //     replace = GANTI: tambah rekening baru + rekening lama dinonaktifin (tetap disimpan)
    //     fix     = PERBAIKI: nomor lama salah ketik, nomornya diedit langsung
    //   newNo / newBank     : rekening baru (buat tambah / ganti)
    //   name                : nama (HURUF KAPITAL terpanjang)
    // =========================================================
    const CS_CMD_WORDS = new Set([
        'PERBAIKI', 'PERBAIKAN', 'PERBAIKIN', 'DIPERBAIKI', 'BANTU', 'BANTUIN', 'TOLONG', 'MOHON', 'MINTA',
        'GANTI', 'GANTIIN', 'GNTI', 'GANTY', 'GANTII', 'DIGANTI', 'UBAH', 'RUBAH', 'UBAHKAN', 'DIUBAH', 'DIRUBAH', 'BENERIN', 'BETULKAN',
        'BETULIN', 'BENAHI', 'BENARKAN', 'REVISI', 'KOREKSI', 'EDIT', 'EDT', 'EDITIN', 'DIEDIT', 'UPDATE', 'UPDATEIN', 'UPDET', 'SESUAIKAN', 'SAMAKAN', 'GANTINAMA',
        'TUKAR', 'TUKER', 'TUKARIN', 'TUKERIN', 'TUKARKAN', 'DITUKAR', 'TKR', 'GANTIKAN',
        'NAMA', 'NAMANYA', 'NM', 'JADI', 'JADIIN', 'JADIKAN', 'MENJADI', 'JD', 'JDI', 'KE', 'AN', 'A/N', 'ATAS', 'ATASNAMA',
        'REK', 'REKENING', 'NOREK', 'NO', 'NOMOR', 'NOMER', 'NMR', 'PEMILIK', 'YANG', 'YG', 'BENAR', 'BENER', 'SESUAI',
        'DONG', 'YA', 'YAH', 'KAK', 'KA', 'KO', 'KOK', 'BANG', 'BG', 'MIN', 'ADMIN', 'BOS', 'BOSS', 'BOSKU', 'PLS',
        'PLEASE', 'THX', 'MAKASIH', 'TERIMAKASIH', 'SEGERA', 'CEPAT', 'DI', 'BUKU', 'TABUNGAN', 'MEMBER', 'USER',
        'USERNAME', 'ID', 'DAN', 'SAMA', 'DENGAN', 'UNTUK', 'SALAH', 'TYPO', 'KURANG', 'KURANGI', 'HURUF', 'ANGKA', 'LENGKAP',
        'LENGKAPNYA', 'DATA', 'CEK', 'SALDO', 'INI', 'ITU', 'NYA', 'SUDAH', 'UDAH', 'BLM', 'BELUM', 'MENURUT',
        'TERTERA', 'ASLI', 'TAMBAH', 'TAMBAHIN', 'TAMBAHKAN', 'TAMBAHKN', 'TMBAH', 'TMBH', 'TAM', 'ADD', 'DAFTAR', 'DAFTARKAN', 'DAFTARIN', 'BARU',
        'LAMA', 'PINDAH', 'JUGA', 'LAGI', 'NOL', 'DEPAN', 'DEPANNYA', 'BELAKANG', 'BELAKANGNYA', 'HAPUS', 'BUANG', 'TANPA', 'LEBIH',
        'WEB', 'WEBSITE', 'SITUS',
    ]);
    const CS_BANK_ALIASES = {
        BCA: 'BCA', BRI: 'BRI', BNI: 'BNI', MANDIRI: 'MANDIRI', MDR: 'MANDIRI', CIMB: 'CIMB', BSI: 'BSI', SEABANK: 'SEABANK',
        DANA: 'DANA', OVO: 'OVO', GOPAY: 'GOPAY', LINKAJA: 'LINKAJA', JAGO: 'JAGO', JENIUS: 'JENIUS',
        PERMATA: 'PERMATA', DANAMON: 'DANAMON', BTN: 'BTN', BRIMO: 'BRI',
        // ShopeePay (e-wallet). Tulisan "shopee pay" / "shope" / "shoppe" dll disatuin dulu lewat csNormShopee().
        SHOPEEPAY: 'SHOPEEPAY', SHOPEPAY: 'SHOPEEPAY', SHOPPEPAY: 'SHOPEEPAY', SHOPPEEPAY: 'SHOPEEPAY',
        SHOPEE: 'SHOPEEPAY', SHOPPEE: 'SHOPEEPAY', SPAY: 'SHOPEEPAY',
    };
    const CS_BANK_NOISE = new Set(['NIAGA', 'BANK', 'SEA', 'EWALLET', 'E-WALLET', 'WALLET', 'LINK', 'AJA', 'GO', 'PAY']);
    // Nama website yang suka ikut ditulis staff. Tambahin di sini kalau ada yang lain,
    // biar gak kebaca sebagai nama pemilik.
    const CS_KNOWN_SITES = new Set(['VHOKI', 'VIP333']);
    const CS_ADD_WORDS = new Set(['TAMBAH', 'TAMBAHIN', 'TAMBAHKAN', 'TAMBAHKN', 'TMBAH', 'TMBH', 'TAM', 'ADD', 'DAFTAR', 'DAFTARKAN', 'DAFTARIN']);
    // Pasti ganti rekening (yang lama dinonaktifin)
    const CS_REPLACE_WORDS = new Set(['GANTI', 'GANTIIN', 'GNTI', 'GANTY', 'GANTII', 'GANTIKAN', 'DIGANTI', 'TUKAR', 'TUKER', 'TUKARIN', 'TUKERIN', 'TUKARKAN', 'DITUKAR', 'TKR', 'PINDAH']);
    // Kata "netral": bisa perbaiki, bisa ganti. Ditentuin dari mirip-enggaknya nomor.
    const CS_WEAK_WORDS = new Set(['JADI', 'JADIIN', 'JADIKAN', 'MENJADI', 'JD', 'JDI', 'KE', 'UPDATE', 'UPDATEIN', 'UPDET', 'EDIT', 'EDT', 'EDITIN', 'DIEDIT', 'UBAH', 'RUBAH', 'UBAHKAN', 'DIUBAH', 'DIRUBAH']);
    const CS_FIX_WORDS = new Set(['PERBAIKI', 'PERBAIKIN', 'PERBAIKAN', 'DIPERBAIKI', 'BENERIN', 'BETULKAN', 'BETULIN', 'BENARKAN', 'BENAHI', 'KOREKSI', 'REVISI', 'TYPO', 'SALAH']);
    const CS_ZERO_REMOVE_WORDS = new Set(['HAPUS', 'BUANG', 'TANPA', 'LEBIH', 'KURANGI']);
    const CS_EWALLET_NAMES = new Set(['DANA', 'OVO', 'GOPAY', 'LINKAJA', 'SHOPEEPAY']);
    // Ciri nomor SeaBank: 12 digit, depannya 901 (dari nomor-nomor SeaBank yang masuk selama ini).
    // Kalau nanti ada nomor SeaBank dengan pola lain, ubah di sini.
    const CS_SEABANK_NO_RE = /^901\d{9}$/;
    // Kata buat aktifin / nonaktifin rekening (dipakai parser status multi-baris)
    const CS_ACTIVE_WORDS = new Set(['ACTIVE', 'ACTIVEKAN', 'ACTIFKAN', 'ACTIF', 'AKTIF', 'AKTIFKAN', 'AKTIFIN', 'AKTIVKAN', 'AKTIPKAN', 'DIAKTIFKAN', 'DIAKTIFIN', 'ONKAN', 'NYALAIN', 'NYALAKAN', 'BUKA', 'BUKAKAN']);
    const CS_INACTIVE_WORDS = new Set(['INACTIVE', 'INACTIVEKAN', 'INACTIVKAN', 'INAKTIF', 'INAKTIFKAN', 'NONAKTIF', 'NONAKTIFKAN', 'NONAKTIFIN', 'NONAKTIP', 'NONACTIVE', 'MATIIN', 'MATIKAN', 'OFFKAN', 'OFF', 'TUTUP', 'TUTUPKAN', 'DITUTUP', 'CLOSE', 'CLOSED', 'BLOKIR', 'BLOKIRKAN']);
    // Beda digit segini ke bawah = anggap salah ketik (perbaiki), bukan ganti rekening
    const CS_TYPO_MAX_DIGITS = 2;

    // ShopeePay ditulis staff macem-macem: "shopeepay", "shopee pay", "shopee-pay", "shope pay",
    // "shoppe", "shopee", "spay", "s-pay". Semuanya disatuin jadi SHOPEEPAY sebelum pesan dibaca
    // parser mana pun (aman dipanggil berkali-kali, hasilnya sama).
    // Garis pemisah cuma spasi / strip / titik di BARIS YANG SAMA, biar "shopee" di ujung baris
    // gak nyambung ke kata "pay" di baris bawahnya.
    function csNormShopee(s) {
        return String(s == null ? '' : s)
            // "pay" boleh typo: pay / pai / py / pey / pays
            .replace(/\bshop{1,2}e{1,3}[ \t\-_.]*p+[ae]*[yi]+s?\b/gi, ' SHOPEEPAY ')
            .replace(/\bshop{1,2}e{1,3}\b/gi, ' SHOPEEPAY ')
            .replace(/\bs-?pay\b/gi, ' SHOPEEPAY ');
    }

    // Baca pesan yang isinya perintah aktif/inactive/tutup per baris, buat SATU member.
    // Contoh:
    //   083163559585 DANA tolong ACTIVE kan
    //   082191241854 tolong INACTIVE kan
    // Balikin { isStatusOps, ops:[{no, bank, active}], searchNo } kalau semua nomor cuma
    // dikasih perintah aktif/inactive (gak ada tambah/ganti/perbaiki/nama). Kalau campur
    // sama perintah lain, isStatusOps=false biar diproses parser biasa.
    // active = null artinya perintahnya campur (aktif & nonaktif) -> gak dieksekusi otomatis.
    function csParseStatusOps(text) {
        let raw = csNormShopee(text);
        if (!raw.trim()) return { isStatusOps: false };

        // "buka blokir" / "lepas blokir" / "unblock" = minta AKTIFIN.
        // (Dulu kebaca nonaktif karena ada kata BLOKIR di dalamnya.)
        raw = raw
            .replace(/\b(buka|bukain|bukakan|lepas|lepasin|cabut)\s+(blokir|blokiran|block|blok|suspend)\b/gi, ' AKTIFKAN ')
            .replace(/\bun\s*-?\s*(block|blokir|suspend)\b/gi, ' AKTIFKAN ');

        // Nomor yang ditulis pakai titik / strip (0812-3456-7890) disambung dulu,
        // baru titik / strip sisanya jadi spasi.
        const cleaned = raw.replace(/(\d)[.\-](?=\d)/g, '$1').replace(/[.\-]/g, ' ');
        const rawToks = cleaned.split(/[\s,;:()"'\n\r\t]+/).filter(Boolean);
        const toks = rawToks.map((t) => {
            if (/^\d{8,20}$/.test(t)) return { type: 'num', no: t };
            return { type: 'word', key: t.toUpperCase().replace(/[^A-Z0-9\/]/g, '') };
        });

        // Segmen: mulai tiap ketemu nomor, kumpulin kata sampai nomor berikutnya.
        const segs = [];
        let cur = null;
        toks.forEach((t) => {
            if (t.type === 'num') { if (cur) segs.push(cur); cur = { no: t.no, words: [] }; }
            else if (cur) cur.words.push(t.key);
            else { /* kata sebelum nomor pertama diabaikan */ }
        });
        if (cur) segs.push(cur);
        if (!segs.length) return { isStatusOps: false };

        const allWords = toks.filter((t) => t.type === 'word').map((t) => t.key);
        const sawOther = allWords.some((w) =>
            CS_ADD_WORDS.has(w) || CS_REPLACE_WORDS.has(w) || CS_FIX_WORDS.has(w)
            || CS_WEAK_WORDS.has(w) || w === 'NAMA' || w === 'NAMANYA');

        const ops = [];
        let allSegHaveStatus = true;
        segs.forEach((seg) => {
            const wantActive = seg.words.some((w) => CS_ACTIVE_WORDS.has(w));
            const wantInactive = seg.words.some((w) => CS_INACTIVE_WORDS.has(w));
            if (!wantActive && !wantInactive) { allSegHaveStatus = false; return; }
            // Dua-duanya disebut = gak jelas, jangan ditebak
            const active = wantActive && wantInactive ? null : wantActive;
            // Semua bank yang disebut ("inactive kan dana DAN seabank") -> satu op per bank.
            const segBanks = [...new Set(seg.words.map((w) => CS_BANK_ALIASES[w]).filter(Boolean))];
            if (segBanks.length > 1) {
                // Nomornya cuma buat nyari member; rekening yang diubah = rekening bank itu di member
                segBanks.forEach((bank) => ops.push({ no: seg.no, bank, active, bankOnly: true }));
            } else {
                ops.push({ no: seg.no, bank: segBanks[0] || '', active });
            }
        });

        // Cuma "status ops" kalau: gak ada perintah lain, ada op, dan tiap segmen (nomor) punya status.
        if (!sawOther && ops.length && allSegHaveStatus && ops.length >= segs.length) {
            return { isStatusOps: true, ops, searchNo: ops[0].no };
        }
        return { isStatusOps: false };
    }

    // Kata perintah yang typo ("Tamabh", "tambha", "gnati", "perbaki") dibaca sebagai perintah aslinya.
    // Yang dimaklumin cuma: 2 huruf ketuker, 1 huruf kelebihan, atau 1 huruf ketinggalan.
    // Huruf yang KEGANTI (misal GANDI vs GANTI) sengaja gak dimaklumin, biar nama orang gak kebaca perintah.
    const CS_CMD_CANON = [
        "TAMBAH", "TAMBAHIN", "TAMBAHKAN", "DAFTAR", "DAFTARKAN", "DAFTARIN",
        "GANTI", "GANTIIN", "GANTIKAN", "TUKAR", "TUKER", "TUKARIN", "TUKERIN",
        "PERBAIKI", "PERBAIKIN", "BENERIN", "BETULIN", "BETULKAN", "KOREKSI",
    ];
    function csOneTypo(a, b) {
        if (a === b) return false;
        const la = a.length, lb = b.length;
        if (la === lb) {
            // 2 huruf sebelahan ketuker
            let i = 0;
            while (i < la && a[i] === b[i]) i++;
            return i < la - 1 && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
        }
        if (Math.abs(la - lb) !== 1) return false;
        // 1 huruf kelebihan / ketinggalan
        const [lo, sh] = la > lb ? [a, b] : [b, a];
        let i = 0;
        while (i < sh.length && lo[i] === sh[i]) i++;
        return lo.slice(i + 1) === sh.slice(i);
    }
    let csLastTypoFixes = [];   // [{from, to}] dari pesan terakhir, ditampilin di hasil baca
    function csFuzzyCmd(k) {
        if (!k || k.length < 4 || !/^[A-Z]+$/.test(k)) return "";
        if (CS_CMD_WORDS.has(k) || CS_BANK_ALIASES[k] || CS_BANK_NOISE.has(k) || CS_KNOWN_SITES.has(k)) return "";
        if (csFuzzyBank(k)) return "";                       // lebih mirip nama bank
        const hits = CS_CMD_CANON.filter((c) => csOneTypo(k, c));
        if (!hits.length) return "";
        // semua kandidat harus dari "keluarga" yang sama (tambah / ganti / perbaiki), kalau campur -> gak nebak
        const fam = (c) => CS_ADD_WORDS.has(c) ? "add" : CS_REPLACE_WORDS.has(c) ? "replace" : "fix";
        return hits.every((h) => fam(h) === fam(hits[0])) ? hits[0] : "";
    }

    function csLevenshtein(a, b) {
        a = String(a || ''); b = String(b || '');
        const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
        for (let j = 1; j <= b.length; j++) dp[0][j] = j;
        for (let i = 1; i <= a.length; i++) {
            for (let j = 1; j <= b.length; j++) {
                dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            }
        }
        return dp[a.length][b.length];
    }

    // Tebak bank dari kata yang typo ("mandri", "gopy", "seabnk", "bcaa").
    // Cuma dipakai buat kata yang nempel ke nomor, biar kata biasa gak kebaca bank.
    function csFuzzyBank(key) {
        if (!key || CS_CMD_WORDS.has(key) || CS_BANK_NOISE.has(key) || CS_KNOWN_SITES.has(key)) return '';
        if (CS_BANK_ALIASES[key]) return CS_BANK_ALIASES[key];
        if (!/^[A-Z]+$/.test(key)) return '';
        // BCA / BRI / BNI dll: toleransi 1 huruf kelebihan di belakang ("bcaq", "brii")
        const short = Object.keys(CS_BANK_ALIASES).find((a) => a.length === 3 && key.length === 4 && key.startsWith(a));
        if (short) return CS_BANK_ALIASES[short];
        if (key.length < 4) return '';
        let best = '', bestD = 99, tie = false;
        Object.keys(CS_BANK_ALIASES).forEach((a) => {
            if (a.length < 4) return;
            const d = csLevenshtein(key, a);
            if (d < bestD) { best = a; bestD = d; tie = false; }
            else if (d === bestD && CS_BANK_ALIASES[a] !== CS_BANK_ALIASES[best]) tie = true;
        });
        const limit = key.length >= 7 ? 2 : 1;
        return (!tie && bestD <= limit) ? CS_BANK_ALIASES[best] : '';
    }

    function csParseStaffMessage(text) {
        let raw = String(text || '');

        // --- 0. rapihin tulisan bank yang kepisah / nempel ---
        raw = raw
            .replace(/\bsea\s*-?\s*bank\b/gi, ' SEABANK ')
            .replace(/\bgo\s*-?\s*pay\b/gi, ' GOPAY ')
            .replace(/\blink\s*-?\s*aja\b/gi, ' LINKAJA ')
            .replace(/\bcimb\s*niaga\b/gi, ' CIMB ')
            .replace(/\bbank\s+(bca|bri|bni|bsi|btn|mandiri|jago|permata|danamon|cimb)\b/gi, ' $1 ')
            // nomor nempel ke nama bank: "901567227011seabank" / "dana0812..."
            .replace(/(\d{8,})([A-Za-z])/g, '$1 $2')
            .replace(/\b(bca|bri|bni|bsi|mandiri|seabank|dana|ovo|gopay|linkaja|jago|cimb|shopeepay|shopepay|shopee|spay)(\d{8,})/gi, '$1 $2');
        // ShopeePay: "shopee pay" / "shope" / "spay" dll -> SHOPEEPAY (setelah nomor yang nempel dipisah)
        raw = csNormShopee(raw);

        // --- 1. nomor-nomor (urut dari kiri) ---
        const nums = [];
        // Gak boleh nyambung dari huruf (VIP333) dan gak boleh lewat baris baru
        const working = raw.replace(/(?<![A-Za-z0-9])\d[\d \t.\-]{6,30}\d(?![A-Za-z])/g, (m, offset) => {
            // "+62 812..." = nomor HP format internasional, diubah jadi 0812...
            // Cuma kalau ada tanda "+", soalnya ada nomor rekening bank yang memang diawali 62.
            const plus = raw[offset - 1] === '+';
            const parts = m.split(/[ \t]+/).map((p) => p.replace(/\D/g, '')).filter(Boolean);
            const longParts = parts.filter((p) => p.length >= 8);
            // "0819097267 8821029856" = dua nomor; "0857 4033 7312" = satu nomor (grup pendek)
            let pieces;
            if (longParts.length >= 2) pieces = longParts.slice();
            else if (parts.every((p) => p.length <= 5) || (plus && parts[0] === '62')) pieces = [parts.join('')];
            else pieces = longParts.length ? longParts.slice() : [parts.join('')];
            if (plus && pieces[0] && pieces[0].startsWith('62')) {
                const rest = pieces[0].slice(2);
                pieces[0] = rest.startsWith('0') ? rest : '0' + rest;
            }
            const out = pieces.map((d) => {
                if (d.length < 8 || d.length > 20) return ' ';
                nums.push(d);
                return ` \u00a7${nums.length - 1}\u00a7 `;
            });
            return out.join(' ');
        });

        // --- 2. token berurutan ---
        const clean = (t) => t.replace(/^[.'`\-\/+]+|[.'`\-\/]+$/g, '');
        const key = (t) => clean(t).toUpperCase().replace(/\./g, '');
        csLastTypoFixes = [];
        const seq = working.split(/[\s,;:()"\[\]{}<>!?*_~|+]+/).filter(Boolean).map((t) => {
            const m = t.match(/^\u00a7(\d+)\u00a7$/);
            if (m) return { type: 'num', value: nums[+m[1]] };
            let k = key(t);
            const fixed = csFuzzyCmd(k);
            if (fixed) { csLastTypoFixes.push({ from: clean(t), to: fixed }); k = fixed; }
            return { type: 'word', raw: t, key: k };
        });
        const bankOf = (it) => (it && it.type === 'word' && CS_BANK_ALIASES[it.key]) || '';
        // Kata yang nempel ke nomor boleh typo dikit
        const bankNear = (it) => (it && it.type === 'word' ? csFuzzyBank(it.key) : '');

        // --- 3. bank buat tiap nomor (kata bank tepat sesudah / sebelum nomornya) ---
        const numInfo = [];
        const claimed = new Set();
        const typoBanks = new Set();
        seq.forEach((it, i) => {
            if (it.type !== 'num') return;
            let bank = '', bankIdx = -1;
            if (bankNear(seq[i + 1])) { bank = bankNear(seq[i + 1]); bankIdx = i + 1; }
            else if (bankNear(seq[i - 1]) && !claimed.has(i - 1)) { bank = bankNear(seq[i - 1]); bankIdx = i - 1; }
            if (bankIdx >= 0) claimed.add(bankIdx);
            // Bank yang ditulis habis kata perintah ("ganti dana 0852...", "ke dana 0852...") = bank tujuan
            const prev = seq[bankIdx - 1];
            const bankIsTarget = bankIdx >= 0 && !!prev && prev.type === 'word'
                && (CS_REPLACE_WORDS.has(prev.key) || CS_WEAK_WORDS.has(prev.key) || CS_FIX_WORDS.has(prev.key));
            numInfo.push({ no: it.value, bank, bankIsTarget });
        });
        claimed.forEach((i) => { if (!CS_BANK_ALIASES[seq[i].key]) typoBanks.add(seq[i].key); });

        const words = seq.filter((it) => it.type === 'word');
        const has = (set) => words.some((w) => set.has(w.key));
        const hasAdd = has(CS_ADD_WORDS);
        const hasReplace = has(CS_REPLACE_WORDS);
        const hasWeak = has(CS_WEAK_WORDS);
        const hasFix = has(CS_FIX_WORDS);
        // "ganti NAMA ..." = ganti nama, bukan ganti bank ("0878... ganti GOPAY SUMAIDI" tetap ganti bank)
        const isNameKey = (k) => k === 'NAMA' || k === 'NAMANYA' || k === 'NM' || k === 'AN' || k === 'A/N';
        const hasNameWord = words.some((w) => isNameKey(w.key));
        const hasZero = words.some((w) => w.key === '0' || w.key === 'NOL');
        const zeroRemove = hasZero && has(CS_ZERO_REMOVE_WORDS);
        const zeroBack = hasZero && words.some((w) => w.key === 'BELAKANG' || w.key === 'BELAKANGNYA');

        // --- 4. nama (kata kapital terpanjang, nomor jadi pemisah) ---
        const isNoise = (k) => CS_CMD_WORDS.has(k) || !!CS_BANK_ALIASES[k] || CS_BANK_NOISE.has(k)
            || CS_KNOWN_SITES.has(k) || typoBanks.has(k);
        const isCapsWord = (t) => /^[A-Z][A-Z.'`\-\/]*$/.test(t);
        const runs = [];
        let cur = [];
        seq.forEach((it) => {
            if (it.type === 'word' && isCapsWord(it.raw)) { cur.push(it); } else { if (cur.length) runs.push(cur); cur = []; }
        });
        if (cur.length) runs.push(cur);
        const trimEdges = (w) => {
            w = w.slice();
            while (w.length && isNoise(w[0].key)) w.shift();
            while (w.length && isNoise(w[w.length - 1].key)) w.pop();
            return w;
        };
        let best = [];
        runs.map(trimEdges).forEach((w) => {
            const len = w.map((x) => x.raw).join(' ').length;
            if (w.length > best.length || (w.length === best.length && len > best.map((x) => x.raw).join(' ').length)) best = w;
        });

        // --- 5. nama website (daftar CS_KNOWN_SITES, huruf + angka kayak VIP333, atau 1 kata huruf kecil kayak vhoki) ---
        let site = '';
        const knownSite = words.find((w) => CS_KNOWN_SITES.has(w.key));
        const siteTok = knownSite || words.find((w) => /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9_.]{3,20}$/.test(w.raw) && !/\u00a7/.test(w.raw));
        if (siteTok) site = siteTok.raw;

        if (!best.length) {
            // Gak ada kapital: kata huruf biasa selain kata perintah.
            // 2+ kata = nama, 1 kata = kemungkinan nama website.
            const plain = words.filter((w) => /^[A-Za-z][A-Za-z.'`\-]*$/.test(w.raw) && !isNoise(w.key));
            if (plain.length >= 2) best = plain;
            else if (plain.length === 1 && !site) site = plain[0].raw;
        }

        const outWord = (t) => {
            const c = t.replace(/^[.'`\-\/]+|['`\-\/]+$/g, '');
            return c.length > 2 ? c.replace(/\.+$/, '') : c;
        };
        const name = best.map((x) => outWord(x.raw)).filter(Boolean).join(' ').toUpperCase().trim();

        // --- 6. tentuin aksi ---
        let searchNo = '', searchBank = '', newNo = '', newBank = '', action = null, sameNo = false, note = '';
        const freeBanks = seq.map((it, i) => (bankOf(it) && !claimed.has(i) ? bankOf(it) : '')).filter(Boolean);
        // Bank yang ditulis LANGSUNG sesudah kata perintah = tujuan, walau ada kata NAMA di pesan:
        //   "087... ganti DANA dan NAMA HARTONO" / "ganti DANA nama HARTONO" / "ganti DANA atas nama HARTONO"
        // Beda sama "ganti nama HARTONO di dana" / "ganti nama dana BUDI" / "ganti nama jadi dana BUDI":
        // di situ bank cuma keterangan, pesannya tetap ganti nama doang.
        const freeBankIsTarget = seq.some((it, i) => {
            if (!bankOf(it) || claimed.has(i)) return false;
            const prev = seq[i - 1], prev2 = seq[i - 2];
            if (!prev || prev.type !== 'word') return false;
            if (!(CS_REPLACE_WORDS.has(prev.key) || CS_WEAK_WORDS.has(prev.key) || CS_FIX_WORDS.has(prev.key))) return false;
            return !(prev2 && prev2.type === 'word' && isNameKey(prev2.key));
        });

        if (numInfo.length >= 3) {
            // Kemungkinan beberapa permintaan ketempel jadi satu
            searchNo = numInfo[0].no; searchBank = numInfo[0].bank;
            action = 'multi';
            note = `Ada ${numInfo.length} nomor, kayaknya lebih dari 1 permintaan. Tempel satu-satu ya`;
        } else if (numInfo.length === 2) {
            searchNo = numInfo[0].no; searchBank = numInfo[0].bank;
            newNo = numInfo[1].no; newBank = numInfo[1].bank;
            if (!newBank && freeBanks.length) newBank = freeBanks[freeBanks.length - 1];
            const close = csLevenshtein(searchNo, newNo) <= CS_TYPO_MAX_DIGITS;
            const bankChanged = !!(newBank && searchBank && newBank !== searchBank);
            if (hasAdd) action = 'add';
            else if (hasReplace) action = 'replace';
            else if (hasFix) action = 'fix';
            else if (close && !bankChanged) action = 'fix';       // "0881...26 jadi 0881...29", "edit no rek ..."
            else if (hasWeak && newBank) action = 'replace';      // "0812... jadi dana 0857..."
            else action = 'unknown';
        } else if (numInfo.length === 1) {
            const n0 = numInfo[0];
            if (hasZero) {
                // "895604725700 tambah 0" / "kurang 0 di depan" / "hapus 0 depannya"
                searchNo = n0.no; searchBank = n0.bank;
                if (zeroRemove) newNo = zeroBack ? n0.no.replace(/0$/, '') : n0.no.replace(/^0/, '');
                else newNo = zeroBack ? n0.no + '0' : '0' + n0.no;
                if (newNo !== n0.no && newNo.length >= 8 && newNo.length <= 20) {
                    action = 'fix';
                } else {
                    newNo = '';
                    note = 'Maksud "0"-nya gak kebaca, cek manual ya';
                }
            } else if (hasAdd) {
                // "081991280886 tambah gopay": nomor yang sama didaftarin di bank/e-wallet lain.
                // Member dicari pakai nomor itu; kalau gak ketemu, cari manual dan form tetap keisi.
                searchNo = n0.no;
                newNo = n0.no;
                newBank = n0.bank || freeBanks[freeBanks.length - 1] || '';
                action = 'add';
                sameNo = true;
            } else if ((hasReplace || hasWeak || hasFix) && (freeBanks.length || n0.bankIsTarget) && !(name && hasNameWord && !freeBankIsTarget)) {
                // "085591550301 edit ke dana" / "0852... ganti dana" / "ganti dana 0852...":
                // nomornya sama, bank/e-wallet-nya yang diganti.
                //   "tukar / ganti / pindah" -> rekening lama DINONAKTIFIN, bank baru DITAMBAH (jejaknya tetap ada)
                //   "perbaiki / edit / jadi" -> bank di kartu lama diedit langsung
                searchNo = n0.no;
                searchBank = n0.bankIsTarget ? '' : n0.bank;
                newNo = n0.no;
                newBank = freeBanks.length ? freeBanks[freeBanks.length - 1] : n0.bank;
                //   Pengecualian: tujuannya SEABANK -> selalu "fix" (edit bank di kartu lama, gak tambah baru).
                //   Dulu fund method SEABANK belum ada, nomor SeaBank didaftarin sebagai CIMB NIAGA.
                //   Server nolak/diem-diem gak nyimpen kalau nomor bank yang sama ditambah lagi di member itu.
                //   Cek nomornya beneran nomor SeaBank atau bukan ada di csApplyIntent (kartu member baru kebaca di situ).
                action = (hasReplace && !hasFix && newBank !== 'SEABANK') ? 'replace' : 'fix';
            } else {
                searchNo = n0.no; searchBank = n0.bank;
                if (name) action = 'rename';
            }
        } else if (name) {
            action = 'rename';
        }

        // Bank gak nempel ke nomor (misal "tambah 0812... NAMA / LINKAJA")? pakai bank yang nganggur
        if (newNo && !newBank && freeBanks.length && action !== 'fix') newBank = freeBanks[freeBanks.length - 1];

        return {
            accNo: searchNo, searchNo, searchBank, site, action, newNo, newBank, sameNo, note,
            newIsEwallet: CS_EWALLET_NAMES.has(newBank), name,
        };
    }

    function rkIsEwalletOptionList(opts) {
        return (opts || []).some((o) => /^(OVO|GOPAY|DANA|LINKAJA|JENIUS|QRIS|SHOPEE\s*-?\s*PAY|SHOPEE)$/i.test(String(o.name).trim()));
    }

    function rkGetSearchFormAction() {
        const form = document.querySelector('#member_search_form');
        if (form && form.action) return form.action;
        return location.origin + '/account_listing';
    }

    function rkBuildSearchFormData(query, searchType) {
        const form = document.querySelector('#member_search_form');
        const fd = new FormData();
        if (form) {
            new FormData(form).forEach((v, k) => fd.append(k, v));
        }
        if (!fd.has('_token')) fd.set('_token', rkGetToken());
        fd.set('page', '1');
        if (!fd.has('rows') || !fd.get('rows')) fd.set('rows', '50');
        if (searchType === 'rekening') {
            fd.set('user_account_number', query);
            fd.set('user_name', '');
        } else {
            fd.set('user_name', query);
            fd.set('user_account_number', '');
        }
        return fd;
    }

    async function rkSearchMembers(query, searchType) {
        const url = rkGetSearchFormAction();
        const fd = rkBuildSearchFormData(query, searchType);
        const res = await fetch(url, { method: 'POST', body: fd, credentials: 'same-origin' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.text();
    }

    // Cari member by rekening pakai semua bentuk nomor (lihat rkNumVariants), hasil digabung tanpa dobel.
    // Semua bentuk dicari BARENGAN (paralel), jadi waktunya kurang lebih sama kayak 1 pencarian.
    // Kalau salah satu pencarian gagal -> lempar error, biar dianggap "gagal cek" (bukan "aman").
    async function rkSearchMembersAnyFormat(accNo) {
        const htmls = await Promise.all(rkNumVariants(accNo).map((q) => rkSearchMembers(q, 'rekening')));
        const seen = new Map();
        htmls.forEach((html) => {
            rkParseMemberResults(html).forEach((m) => { const id = String(m.agentId); if (!seen.has(id)) seen.set(id, m); });
        });
        return Array.from(seen.values());
    }

    function rkParseMemberResults(html) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const table = doc.querySelector('#noPaginationTable') || doc.querySelector('table.account_list_table');
        if (!table) return [];
        const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent.trim());
        const colIndex = (label) => headers.findIndex((h) => h === label);
        const rows = table.querySelectorAll('tbody tr');
        const results = [];
        rows.forEach((row) => {
            const cells = row.querySelectorAll('td');
            if (!cells.length) return;
            const get = (label) => {
                const idx = colIndex(label);
                return idx >= 0 && cells[idx] ? cells[idx].textContent.trim() : '';
            };
            const usernameEl = row.querySelector('[id^="uname_"]');
            const statusEl = row.querySelector('[id^="status_"][id$="_display"]');
            const suspendEl = row.querySelector('[id^="suspend_"][id$="_display"]');
            const firstnameEl = row.querySelector('[id^="firstname_"][id$="_display"]');
            const playerId = usernameEl ? usernameEl.id.replace(/^uname_/, '') : get('Agent ID');
            results.push({
                agentId: playerId,
                username: usernameEl ? usernameEl.textContent.trim() : get('Username'),
                status: statusEl ? statusEl.textContent.trim() : get('Status'),
                suspend: suspendEl ? suspendEl.textContent.trim() : get('Suspend'),
                accountName: firstnameEl ? firstnameEl.textContent.trim() : get('Account Name'),
                bankMethod: get('Bank/Fund Method'),
                balance: get('Balance'),
                createdDate: get('Created Date'),
            });
        });
        return results;
    }

    async function rkFetchMemberBankListing(agentId) {
        if (RK_SITE === 'ug') {
            const res = await fetch(`/member_details/bank_listing/${agentId}`, { credentials: 'same-origin' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return await res.text();
        }
        const data = new URLSearchParams();
        data.set('_token', rkGetToken());
        data.set('player_id', agentId);
        const res = await fetch(`/member_details/bank_listing`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: data.toString(),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.text();
    }

    function rkParseBanks(html) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const token = (doc.querySelector('meta[name="csrf-token"]') || {}).content
            || (doc.querySelector('input[name="_token"]') || {}).value
            || rkGetToken();
        const statusEls = doc.querySelectorAll('[id^="acc_status_"]');
        const banks = [];
        statusEls.forEach((el) => {
            if (el.id.includes('_edit_')) return;
            const fundId = el.id.replace('acc_status_', '');
            const badge = el.querySelector('.badge') || el.querySelector('span');
            const statusText = (badge ? badge.textContent : el.textContent).trim().toLowerCase();
            const bankName = (doc.getElementById('acc_code_' + fundId) || {}).textContent || '';
            const bankIdEl = doc.getElementById('acc_bank_id_' + fundId);
            const bankId = bankIdEl ? bankIdEl.textContent.trim() : '';
            const accNo = (doc.getElementById('acc_no_' + fundId) || {}).textContent || '';
            const accName = (doc.getElementById('acc_name_' + fundId) || {}).textContent || '';
            let method = '5';
            const methodInput = doc.getElementById('method_' + fundId);
            if (methodInput) {
                method = methodInput.value;
            } else {
                const delBtn = doc.querySelector(`a[onclick*="deleteBank('${fundId}'"]`);
                if (delBtn && delBtn.dataset.method) method = delBtn.dataset.method;
            }
            let pageOptions = null;
            const codeSelect = doc.getElementById('bank_code_' + fundId);
            if (codeSelect && codeSelect.options && codeSelect.options.length) {
                pageOptions = Array.from(codeSelect.options)
                    .filter((o) => o.value)
                    .map((o) => ({ name: o.textContent.trim(), value: o.value }));
            }
            banks.push({
                fundId,
                bankName: bankName.trim(),
                bankId,
                accNo: accNo.trim(),
                accName: accName.trim(),
                method,
                pageOptions,
                active: statusText === 'active',
            });
        });

        const discovered = { bank: null, ewallet: null };
        Array.from(
            doc.querySelectorAll('select[id^="bank_code_"], select[name="bank_name"], #bank_name')
        ).forEach((sel) => {
            const opts = Array.from(sel.options || [])
                .filter((o) => o.value)
                .map((o) => ({ name: o.textContent.trim(), value: o.value }));
            if (!opts.length) return;
            const slot = rkIsEwalletOptionList(opts) ? 'ewallet' : 'bank';
            if (!discovered[slot] || opts.length > discovered[slot].length) {
                discovered[slot] = opts;
            }
        });
        if (discovered.bank && !rkOptionCache.bank) rkOptionCache.bank = discovered.bank;
        if (discovered.ewallet && !rkOptionCache.ewallet) rkOptionCache.ewallet = discovered.ewallet;

        return { banks, token, discovered };
    }

    function rkBankValueFor(bank) {
        return RK_SITE === 'ug' ? (bank.bankId || bank.bankName) : bank.bankName;
    }

    // =========================================================
    // REKENING YANG BARU DIOTAK-ATIK — ditandain di kartunya (tambah / perbaiki / aktif / nonaktif).
    // Disimpan per link panel, berlaku RK_RECENT_TTL. Dicatat cuma kalau aksinya beneran sukses.
    // =========================================================
    const RK_RECENT_KEY = 'csTools_recentBanks_' + location.hostname;
    const RK_RECENT_TTL = 60 * 60 * 1000;   // 1 jam — ubah di sini kalau mau lebih lama
    function rkRecentLoad() {
        try {
            const a = JSON.parse(localStorage.getItem(RK_RECENT_KEY) || '[]');
            const now = Date.now();
            return Array.isArray(a) ? a.filter((x) => x && now - x.t < RK_RECENT_TTL) : [];
        } catch (e) { return []; }
    }
    // act: 'add' | 'fix' | 'on' | 'off'
    function rkMarkRecent(playerId, accNo, bankValue, bankLabel, act) {
        const p = String(playerId), n = rkDigits(accNo), v = String(bankValue || ''), l = rkNormBankName(bankLabel || '');
        const list = rkRecentLoad().filter((x) => !(x.p === p && x.n === n && ((v && x.v === v) || (l && x.l === l))));
        list.push({ p, n, v, l, a: act, t: Date.now() });
        try { localStorage.setItem(RK_RECENT_KEY, JSON.stringify(list.slice(-200))); } catch (e) { CS.log(e); }
    }
    function rkRecentFor(playerId, bank) {
        const p = String(playerId), n = rkDigits(bank.accNo), v = String(rkBankValueFor(bank)), l = rkNormBankName(bank.bankName);
        const hits = rkRecentLoad().filter((x) => x.p === p && x.n === n && (x.v === v || (x.l && x.l === l)));
        return hits.length ? hits[hits.length - 1] : null;
    }

    // Semua edit / aktif / nonaktif lewat sini -> yang sukses dicatat.
    async function rkSubmitBankEdit(bank, payload, token, playerId) {
        const r = await rkSubmitBankEditRaw(bank, payload, token, playerId);
        if (r && r.ok) {
            const sameAcc = rkDigits(payload.accNo) === rkDigits(bank.accNo)
                && String(payload.bankValue) === String(rkBankValueFor(bank));
            const act = sameAcc && String(payload.status) !== (bank.active ? '1' : '0')
                ? (String(payload.status) === '1' ? 'on' : 'off')
                : 'fix';
            rkMarkRecent(playerId, payload.accNo, payload.bankValue, sameAcc ? bank.bankName : '', act);
        }
        return r;
    }

    async function rkSubmitBankEditRaw(bank, payload, token, playerId) {
        if (!payload.bankValue) {
            return { ok: false, message: 'Batal, nilai bank gak kebaca. Pakai form bawaan panel ya.' };
        }
        if (!payload.accNo) {
            return { ok: false, message: 'Batal, nomor rekening kosong.' };
        }
        if (RK_SITE === 'ug') {
            const data = new URLSearchParams();
            data.set('_token', token);
            data.set('bank_name', payload.bankValue);
            data.set('method', bank.method);
            data.set('bank_acc_no', payload.accNo);
            data.set('bank_acc_name', payload.accName);
            data.set('bank_acc_status', payload.status);
            data.set('old_acc_no', bank.accNo);
            data.set('old_bank_name', bank.bankId || bank.bankName);
            const res = await fetch(`/member_details/edit_bank/${bank.fundId}`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: data.toString(),
            });
            if (!res.ok) return { ok: false, message: 'HTTP ' + res.status };
            let json = null;
            try { json = await res.json(); } catch (e) { CS.log(e); }
            if (json === false) return { ok: false, message: 'Ditolak server' };
            if (json && json.status === 0) return { ok: false, message: json.message || 'Gagal ubah rekening' };
            return { ok: true };
        }
        const data = new URLSearchParams();
        data.set('_token', token);
        data.set('bank_name', payload.bankValue);
        data.set('method', bank.method);
        // BO GIGA (update Nov 2026): nomor sekarang dikirim sebagai acc_no (dulu bank_acc_no),
        // plus wajib old_acc_no + old_bank_name. bank_acc_no tetap ikut buat panel yang belum update.
        data.set('acc_no', payload.accNo);
        data.set('bank_acc_no', payload.accNo);
        data.set('bank_acc_name', payload.accName);
        data.set('bank_acc_status', payload.status);
        data.set('old_acc_no', bank.accNo);
        data.set('old_bank_name', bank.bankName);
        data.set('player_id', playerId);
        // Cek bawaan BO sebelum simpan (/check_edit_acc): balasan false = ditolak BO.
        // Kalau cek-nya sendiri error / gak ada di panel itu, lanjut simpan seperti biasa.
        try {
            const chk = new URLSearchParams();
            chk.set('_token', token);
            chk.set('method', bank.method);
            chk.set('acc_no', payload.accNo);
            chk.set('old_acc_no', bank.accNo);
            chk.set('bank_name', payload.bankValue);
            chk.set('old_bank_name', bank.bankName);
            chk.set('player_id', playerId);
            const cres = await fetch('/check_edit_acc', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: chk.toString(),
            });
            if (cres.ok) {
                let cj = null;
                try { cj = await cres.json(); } catch (e) { CS.log(e); }
                if (cj === false) return { ok: false, message: 'Ditolak BO: rekening ini gak lolos cek (kemungkinan udah kepakai)' };
            }
        } catch (e) { CS.log(e); }
        const res = await fetch(`/member_details/edit_bank/${bank.fundId}`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: data.toString(),
        });
        if (!res.ok) return { ok: false, message: 'HTTP ' + res.status };
        let gj = null;
        try { gj = await res.clone().json(); } catch (e) { CS.log(e); }
        if (gj === false) return { ok: false, message: 'Ditolak server' };
        if (gj && typeof gj === 'object' && gj.status === 0) {
            return { ok: false, message: gj.message || 'Gagal ubah rekening' };
        }
        return { ok: true };
    }

    async function rkToggleBankStatus(bank, token, playerId) {
        return rkSubmitBankEdit(bank, {
            bankValue: rkBankValueFor(bank),
            accNo: bank.accNo,
            accName: (bank.accName || '').toUpperCase(),
            status: bank.active ? '0' : '1',
        }, token, playerId);
    }

    async function rkDeleteBankAccount(bank, token, playerId) {
        let res;
        if (RK_SITE === 'ug') {
            const data = new URLSearchParams();
            data.set('_token', token);
            res = await fetch(`/member_details/delete_bank/${bank.fundId}`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: data.toString(),
            });
        } else {
            const data = new URLSearchParams();
            data.set('_token', token);
            data.set('fund_id', bank.fundId);
            data.set('player_id', playerId);
            res = await fetch('/member_details/delete_bank', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: data.toString(),
            });
        }
        if (!res.ok) return false;
        let dj = null;
        try { dj = await res.clone().json(); } catch (e) { CS.log(e); }
        if (dj === false) return false;
        if (dj && typeof dj === 'object' && (dj.status === 0 || dj.error)) return false;
        return true;
    }

    async function rkAddBankAccount({ playerId, method, bankValue, accNo, accName, token }) {
        const url = RK_SITE === 'ug' ? '/add_bank_listing' : '/add_new_bank';
        const data = new URLSearchParams();
        data.set('_token', token);
        data.set('method', method);
        data.set('bank_name', bankValue);
        data.set('acc_no', accNo);
        data.set('acc_name', accName);
        data.set('player_id', playerId);
        const res = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: data.toString(),
        });
        let payload = null;
        try { payload = await res.clone().json(); } catch (e) { CS.log(e); }
        let text = '';
        try { text = await res.clone().text(); } catch (e) { CS.log(e); }
        return { ok: res.ok, status: res.status, payload, text };
    }

    // opts.mark === false: jangan tandain "Baru ditambah" (dipakai habis EDIT bank, bukan tambah)
    async function rkVerifyAccountExists(playerId, accNo, bankValue, bankLabel, opts) {
        try {
            const html = await rkFetchMemberBankListing(playerId);
            const { banks } = rkParseBanks(html);
            const found = banks.some((b) => {
                if (rkDigits(b.accNo) !== rkDigits(accNo)) return false;
                if (!bankValue && !bankLabel) return true;
                return String(rkBankValueFor(b)) === String(bankValue)
                    || rkNormBankName(b.bankName) === rkNormBankName(bankLabel || '');
            });
            // Dipanggil habis tambah rekening: kalau udah beneran masuk, tandain "baru ditambah"
            if (found && !(opts && opts.mark === false)) rkMarkRecent(playerId, accNo, bankValue, bankLabel, 'add');
            return found;
        } catch (e) {
            return null;
        }
    }


    // =========================================================
    // UI — TEMA GRAFIT + NEON (samain sama toolbar CS Tools Suspend/Reset), font Manrope.
    // =========================================================
    const CS_ICON_CLOSE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
    // Style tombol "Satuan add saldo" (.bs-launch) sekarang cuma ada di blok BULK di bawah,
    // biar gak dobel. Blok bulk selalu jalan di halaman deposit.

    const CS_BASE_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&display=swap');
[id^="firstname_"][id$="_display"]{text-transform:uppercase}
[id^="acc_name_"]{text-transform:uppercase}

/* ===== GELAP ===== */
#csToolsBox{
  --cs-bg:#1e1f23;--cs-content:#1e1f23;--cs-panel:#26272b;--cs-inset:#2e2f34;--cs-raise:#36373d;
  --cs-line:#3d3e45;--cs-line-soft:#323338;
  --cs-text:#f2f2f3;--cs-muted:#9a9ba3;--cs-dim:#6b6c74;
  --cs-accent:#f2f2f3;--cs-accent-hover:#ffffff;--cs-on-accent:#26272b;--cs-accent-ink:#f2f2f3;--cs-accent-soft:rgba(255,255,255,.08);
  --cs-accent-2:#c6ff4d;
  --cs-ok:#8ff0b8;--cs-ok-soft:rgba(143,240,184,.12);
  --cs-bad:#ff5c8a;--cs-bad-soft:rgba(255,92,138,.12);
  --cs-warn:#ffc44d;--cs-warn-soft:rgba(255,196,77,.12);
  --cs-ok-line:rgba(143,240,184,.45);--cs-bad-line:rgba(255,92,138,.45);--cs-on-bad:#16171a;
  --cs-ok-deep:rgba(143,240,184,.06);--cs-bad-deep:rgba(255,92,138,.06);
  --cs-shadow:0 24px 60px rgba(10,10,14,.55);
  position:fixed;z-index:999999;display:flex;flex-direction:column;overflow:hidden;
  max-width:96vw;max-height:92vh;
  background:var(--cs-bg);color:var(--cs-text);
  border:1px solid var(--cs-line);border-radius:20px;box-shadow:var(--cs-shadow);
  font-family:"Manrope","Segoe UI",-apple-system,Roboto,Arial,sans-serif;
  font-size:13px;font-weight:600;line-height:1.4;-webkit-font-smoothing:antialiased
}
/* ===== TERANG ===== */
#csToolsBox[data-theme="light"]{
  --cs-bg:#ffffff;--cs-content:#f3f5fa;--cs-panel:#ffffff;--cs-inset:#f6f8fc;--cs-raise:#eceff6;
  --cs-line:#dde2ec;--cs-line-soft:#e9ecf3;
  --cs-text:#1a2133;--cs-muted:#5a6478;--cs-dim:#97a0b1;
  --cs-accent:#4f46e5;--cs-accent-hover:#4338ca;--cs-on-accent:#ffffff;--cs-accent-ink:#4338ca;--cs-accent-soft:rgba(79,70,229,.10);
  --cs-accent-2:#06b6d4;
  --cs-ok:#15803d;--cs-ok-soft:rgba(21,128,61,.09);
  --cs-bad:#dc2626;--cs-bad-soft:rgba(220,38,38,.08);
  --cs-warn:#c2410c;--cs-warn-soft:rgba(194,65,12,.09);
  --cs-ok-line:rgba(21,128,61,.35);--cs-bad-line:rgba(220,38,38,.32);--cs-on-bad:#ffffff;
  --cs-ok-deep:rgba(21,128,61,.05);--cs-bad-deep:rgba(220,38,38,.045);
  --cs-shadow:0 24px 60px rgba(26,33,51,.16),0 2px 6px rgba(26,33,51,.06)
}
/* garis aksen tipis di atas box */
#csToolsBox::before{content:"";position:absolute;left:0;right:0;top:0;height:3px;z-index:3;
  background:linear-gradient(90deg,var(--cs-accent),var(--cs-accent-2))}

#csToolsBox *{box-sizing:border-box;font-family:inherit}
#csToolsBox button{appearance:none;-webkit-appearance:none;text-transform:none;letter-spacing:normal;line-height:1.2;margin:0}
#csToolsBox button:focus-visible,#csToolsBox input:focus-visible,#csToolsBox select:focus-visible{outline:2px solid var(--cs-accent);outline-offset:1px}

/* ---------- header ---------- */
#csToolsBox .header{
  display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;
  padding:13px 12px 11px 18px;border-bottom:1px solid var(--cs-line-soft);cursor:grab;user-select:none
}
#csToolsBox .header:active{cursor:grabbing}
#csToolsBox .header-actions{justify-self:end;display:flex;align-items:center;gap:4px}
#csToolsBox .cs-site-badge{justify-self:start;display:flex;align-items:center;gap:8px;pointer-events:none}
#csToolsBox .cs-site-dot{width:8px;height:8px;border-radius:50%;background:var(--cs-ok);box-shadow:0 0 0 3px var(--cs-ok-soft);flex-shrink:0}
#csToolsBox .cs-site-label{font-size:13px;font-weight:800;color:var(--cs-text);letter-spacing:.2px}
#csToolsBox .cs-brand{justify-self:center;display:flex;align-items:center;min-width:0;pointer-events:none}
#csToolsBox .cs-logo-chip{display:inline-flex;align-items:center;padding:6px 18px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid var(--cs-line)}
#csToolsBox[data-theme="light"] .cs-logo-chip{background:#1a2133;border-color:#1a2133}
#csToolsBox .cs-brand img{display:block;max-height:26px;max-width:180px;object-fit:contain}
#csToolsBox .close-btn{
  width:32px;height:32px;padding:0;border:0;border-radius:10px;background:transparent;color:var(--cs-muted);
  cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background .15s,color .15s
}
#csToolsBox .close-btn:hover{background:var(--cs-raise);color:var(--cs-text)}

/* ---------- layout ---------- */
#csToolsBox .content{display:flex;flex-wrap:wrap;align-items:stretch;gap:12px;padding:14px;overflow-y:auto;background:var(--cs-content)}
#csToolsBox .content::-webkit-scrollbar,#csToolsBox .rk-results::-webkit-scrollbar{width:6px}
#csToolsBox .content::-webkit-scrollbar-thumb,#csToolsBox .rk-results::-webkit-scrollbar-thumb{background:var(--cs-line);border-radius:99px}
#csToolsBox .panel{flex:1;min-width:250px;padding:14px;border-radius:16px;background:var(--cs-panel);border:1px solid var(--cs-line-soft)}
#csToolsBox[data-theme="light"] .panel{box-shadow:0 1px 2px rgba(26,33,51,.04),0 4px 14px rgba(26,33,51,.03)}
#csToolsBox .panel-title{display:flex;align-items:center;gap:9px;margin-bottom:12px;font-size:14.5px;font-weight:800;color:var(--cs-text);letter-spacing:-.1px}
#csToolsBox .panel-title::before{content:"";width:4px;height:16px;border-radius:4px;flex-shrink:0;
  background:linear-gradient(180deg,var(--cs-accent),var(--cs-accent-2))}
#csToolsBox .account-manager-content{display:flex;gap:10px}
#csToolsBox .account-manager-content>div{flex:1}

/* ---------- form ---------- */
#csToolsBox label{display:block;margin:0 0 5px;font-size:12px;font-weight:700;color:var(--cs-muted);text-transform:none;letter-spacing:0}
#csToolsBox input,#csToolsBox select{
  width:100%;height:38px;padding:0 12px;margin:0 0 10px;border:1px solid var(--cs-line);border-radius:11px;
  background:var(--cs-inset);color:var(--cs-text);font-size:13px;font-weight:700;
  transition:border-color .15s,box-shadow .15s,background .15s
}
#csToolsBox select option{background:var(--cs-panel);color:var(--cs-text)}
#csToolsBox input::placeholder{color:var(--cs-dim);font-weight:600}
#csToolsBox input:hover,#csToolsBox select:hover{border-color:var(--cs-dim)}
#csToolsBox input:focus,#csToolsBox select:focus{outline:none;border-color:var(--cs-accent);background:var(--cs-panel);box-shadow:0 0 0 3px var(--cs-accent-soft)}
#csToolsBox input[type=checkbox],#csToolsBox input[type=radio]{
  width:16px;height:16px;margin:0;padding:0;accent-color:var(--cs-accent);cursor:pointer;flex:0 0 auto;box-shadow:none
}

#csToolsBox .btn{
  width:100%;height:40px;margin:0 0 8px;padding:0 14px;border:0;border-radius:11px;
  background:var(--cs-accent);color:var(--cs-on-accent);font-size:13.5px;font-weight:800;cursor:pointer;
  box-shadow:0 4px 14px var(--cs-accent-soft);transition:background .15s,transform .08s,box-shadow .15s
}
#csToolsBox .btn:hover{background:var(--cs-accent-hover);box-shadow:0 6px 18px var(--cs-accent-soft)}
#csToolsBox .btn:active{transform:scale(.985)}
#csToolsBox .btn:disabled{opacity:.45;cursor:not-allowed;transform:none;box-shadow:none}
#csToolsBox .btn.secondary{background:var(--cs-raise);color:var(--cs-text);border:1px solid var(--cs-line);box-shadow:none}

#csToolsBox .adjustment-row{
  display:flex;align-items:center;gap:9px;margin-bottom:12px;padding:9px 11px;
  border-radius:11px;background:var(--cs-inset);border:1px solid var(--cs-line-soft)
}
#csToolsBox .adjustment-row label{margin:0;cursor:pointer;color:var(--cs-text);font-size:13px;font-weight:700}
#csToolsBox .notes-grid{
  display:grid;grid-template-columns:1fr 1fr;gap:3px;margin-bottom:12px;padding:5px;
  border-radius:11px;background:var(--cs-inset);border:1px solid var(--cs-line-soft)
}
#csToolsBox .note-item{display:flex;align-items:center;gap:8px;min-width:0;padding:7px 8px;border-radius:8px;transition:background .15s}
#csToolsBox .note-item:hover{background:var(--cs-raise)}
#csToolsBox .note-item:has(input:checked){background:var(--cs-accent-soft)}
#csToolsBox .note-item label{margin:0;font-size:12.5px;color:var(--cs-text);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

#csToolsBox .status{
  display:flex;align-items:center;gap:8px;margin-top:4px;padding:8px 11px;border-radius:10px;
  background:var(--cs-inset);color:var(--cs-muted);font-size:12.5px;font-weight:700;line-height:1.35
}
#csToolsBox .status::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;flex-shrink:0}
#csToolsBox .status.success{color:var(--cs-ok);background:var(--cs-ok-soft)}
#csToolsBox .status.error{color:var(--cs-bad);background:var(--cs-bad-soft)}
#csToolsBox .status.warn{color:var(--cs-warn);background:var(--cs-warn-soft)}
#csToolsBox .status.loading{color:var(--cs-accent-ink);background:var(--cs-accent-soft)}

#csToolsBox .resize-handle{
  position:absolute;right:4px;bottom:4px;width:14px;height:14px;cursor:nwse-resize;opacity:.45;transition:opacity .15s;
  background:linear-gradient(135deg,transparent 46%,var(--cs-dim) 46%,var(--cs-dim) 54%,transparent 54%,transparent 72%,var(--cs-dim) 72%,var(--cs-dim) 80%,transparent 80%)
}
#csToolsBox .resize-handle:hover{opacity:1}

/* ---------- rekening checker ---------- */
#csToolsBox .rk-left-col{flex:1.3;min-width:520px;display:flex;flex-direction:column;gap:12px}
#csToolsBox .rk-left-row{display:flex;gap:12px}
#csToolsBox .rk-left-row .panel{flex:1;min-width:230px}
#csToolsBox .rk-search-panel{flex:1.5}
#csToolsBox .rk-rename-panel{flex:.85;min-width:190px}
#csToolsBox .rk-add-panel{flex:1;display:flex;flex-direction:column;min-height:220px}
#csToolsBox .rk-add-mount{flex:1;display:flex;flex-direction:column}
#csToolsBox .rk-add-mount .rk-empty{margin:auto}
#csToolsBox .rk-add-owner{margin-bottom:10px;font-size:12.5px;color:var(--cs-muted)}
#csToolsBox .rk-add-owner b{color:var(--cs-text);font-weight:800}
#csToolsBox .rk-owner-corner{margin-left:auto;padding-left:14px;text-align:right;font-size:12.5px;font-weight:700;color:var(--cs-muted)}
#csToolsBox .rk-owner-corner b{margin-left:4px;font-size:14.5px;font-weight:800;color:var(--cs-accent-ink);text-transform:uppercase}
#csToolsBox .rk-panel{flex:1;min-width:340px;display:flex;flex-direction:column}
#csToolsBox .rk-results{margin-top:10px;overflow-y:auto;max-height:520px;padding-right:2px}

#csToolsBox .rk-card{margin-bottom:10px;border-radius:14px;background:var(--cs-inset);border:1px solid var(--cs-line-soft);overflow:hidden;transition:border-color .15s,box-shadow .15s}
#csToolsBox .rk-card-head{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:11px 13px;border-bottom:1px solid var(--cs-line-soft)}
#csToolsBox .rk-username{font-size:14.5px;font-weight:800;color:var(--cs-text)}
#csToolsBox .rk-badge{display:inline-flex;align-items:center;margin-left:5px;padding:4px 9px;border-radius:999px;border:0;font-size:11.5px;font-weight:800}
#csToolsBox .rk-badge.on{background:var(--cs-ok-soft);color:var(--cs-ok)}
#csToolsBox .rk-badge.off{background:var(--cs-bad-soft);color:var(--cs-bad)}
#csToolsBox .rk-badge.susp{background:var(--cs-warn-soft);color:var(--cs-warn)}
#csToolsBox .rk-field{margin:2px 0;font-size:12px;color:var(--cs-muted)}
#csToolsBox .rk-field span{color:var(--cs-text);font-weight:700}

#csToolsBox .rk-bank-list{padding:10px}
#csToolsBox .rk-bank-item-v2{margin-bottom:8px;padding:11px;border-radius:12px;background:var(--cs-panel);border:1px solid var(--cs-line-soft);transition:border-color .15s}
#csToolsBox .rk-bank-item-v2:hover{border-color:var(--cs-line)}
#csToolsBox .rk-bank-header{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:10px}
#csToolsBox .rk-bank-name-line{display:flex;flex-direction:column;gap:2px;min-width:0}
#csToolsBox .rk-bank-name-line .rk-bank-name{font-size:12.5px;font-weight:800;color:var(--pill-text,var(--cs-muted))}
#csToolsBox[data-theme="light"] .rk-bank-name-line .rk-bank-name{color:var(--pill-text-light,var(--cs-muted))}
#csToolsBox .rk-bank-name-line .rk-bank-accno{font-size:17px;font-weight:800;color:var(--cs-text);letter-spacing:.5px;font-variant-numeric:tabular-nums;word-break:break-all}
#csToolsBox .rk-bank-header .rk-badge{margin-left:0;flex-shrink:0;gap:6px;padding:6px 12px;font-size:13px}
#csToolsBox .rk-bank-header .rk-badge::before{content:"";width:8px;height:8px;border-radius:50%;background:currentColor}

/* kartu diwarnain sesuai status rekening */
#csToolsBox .rk-bank-item-v2.rk-is-active,
#csToolsBox .rk-bank-item-v2.rk-is-active:hover{
  background:linear-gradient(var(--cs-ok-deep),var(--cs-ok-deep)),var(--cs-panel);
  border-color:var(--cs-ok-line);box-shadow:inset 4px 0 0 var(--cs-ok)
}
#csToolsBox .rk-bank-item-v2.rk-is-inactive,
#csToolsBox .rk-bank-item-v2.rk-is-inactive:hover{
  background:linear-gradient(var(--cs-bad-deep),var(--cs-bad-deep)),var(--cs-panel);
  border-color:var(--cs-bad-line);box-shadow:inset 4px 0 0 var(--cs-bad)
}
#csToolsBox .rk-bank-item-v2.rk-is-inactive .rk-bank-accno{color:var(--cs-muted)}

#csToolsBox .rk-edit-name,#csToolsBox .rk-edit-accno{height:36px;margin-bottom:7px;font-size:12.5px}
#csToolsBox .rk-edit-name{background:var(--pill-bg,var(--cs-inset));border-color:var(--pill-border,var(--cs-line));color:var(--pill-text,var(--cs-text));font-weight:800}
#csToolsBox[data-theme="light"] .rk-edit-name{color:var(--pill-text-light,var(--cs-text))}
#csToolsBox .rk-bank-row-btns{display:flex;gap:6px;margin-bottom:4px}
#csToolsBox .rk-bank-row-btns button{flex:1;height:34px;padding:0 8px;border-radius:9px;border:1px solid transparent;cursor:pointer;font-size:12.5px;font-weight:800;transition:background .15s,border-color .15s}
#csToolsBox .rk-bank-row-btns button:disabled{opacity:.45;cursor:not-allowed}
#csToolsBox .rk-edit-submit{background:var(--cs-accent);color:var(--cs-on-accent)}
#csToolsBox .rk-edit-submit:hover{background:var(--cs-accent-hover)}
#csToolsBox .rk-toggle-btn.rk-to-off{background:linear-gradient(var(--cs-bad-soft),var(--cs-bad-soft)),var(--cs-panel);border-color:var(--cs-bad-line)!important;color:var(--cs-bad)}
#csToolsBox .rk-toggle-btn.rk-to-off:hover{border-color:var(--cs-bad)}
#csToolsBox .rk-toggle-btn.rk-to-on{background:linear-gradient(var(--cs-ok-soft),var(--cs-ok-soft)),var(--cs-panel);border-color:var(--cs-ok-line)!important;color:var(--cs-ok)}
#csToolsBox .rk-toggle-btn.rk-to-on:hover{border-color:var(--cs-ok)}
#csToolsBox .rk-delete-btn-full{
  width:100%;height:32px;margin-top:2px;border:1px solid var(--cs-bad-line);border-radius:9px;
  background:var(--cs-panel);color:var(--cs-bad);
  font-size:12.5px;font-weight:800;cursor:pointer;transition:background .15s,color .15s,border-color .15s
}
#csToolsBox .rk-delete-btn-full:hover{background:var(--cs-bad);border-color:var(--cs-bad);color:#fff}
#csToolsBox .rk-delete-btn-full:disabled{opacity:.45;cursor:not-allowed}
#csToolsBox .rk-empty{padding:18px 8px;text-align:center;color:var(--cs-dim);font-size:12.5px;font-weight:700}
#csToolsBox .rk-loading{padding:16px 0;text-align:center;color:var(--cs-muted);font-size:12.5px;font-weight:700}

#csToolsBox .rk-add-toggle{width:100%;height:34px;margin-top:6px;border-radius:9px;border:0;background:var(--cs-ok-soft);color:var(--cs-ok);font-size:12.5px;font-weight:800;cursor:pointer}
#csToolsBox .rk-note{margin:8px 2px 0;font-size:11.5px;line-height:1.5;color:var(--cs-dim);font-weight:600}
#csToolsBox .rk-note b{color:var(--cs-muted)}
#csToolsBox .rk-add-form{display:none;margin-top:9px;padding-top:9px;border-top:1px solid var(--cs-line-soft)}
#csToolsBox .rk-add-form.rk-open{display:block}
#csToolsBox .rk-add-label{display:flex;align-items:center;gap:4px;margin:12px 0 7px;font-size:13px;font-weight:800;color:var(--cs-text)}
#csToolsBox .rk-cap{font-weight:700}
#csToolsBox .rk-cap.ok{color:var(--cs-dim)}
#csToolsBox .rk-cap.full{color:var(--cs-bad)}
#csToolsBox .rk-pill-group{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:4px}
#csToolsBox .rk-pill{
  height:32px;padding:0 13px;border-radius:999px;cursor:pointer;
  border:1px solid var(--pill-border,var(--cs-line));background:var(--pill-bg,var(--cs-inset));color:var(--pill-text,var(--cs-muted));
  font-size:12.5px;font-weight:800;transition:box-shadow .15s,background .15s
}
#csToolsBox[data-theme="light"] .rk-pill{color:var(--pill-text-light,var(--cs-muted))}
#csToolsBox .rk-pill:hover{box-shadow:0 0 0 2px var(--pill-border,var(--cs-line))}
#csToolsBox .rk-pill.active,#csToolsBox[data-theme="light"] .rk-pill.active{
  background:var(--pill-active-bg,var(--cs-accent));border-color:var(--pill-active-bg,var(--cs-accent));color:var(--pill-active-text,var(--cs-on-accent));
  box-shadow:0 0 0 2px var(--cs-panel),0 0 0 4px var(--pill-active-bg,var(--cs-accent))
}
#csToolsBox .rk-pill:disabled{opacity:.35;cursor:not-allowed;box-shadow:none}
#csToolsBox .rk-pill.rk-hidden{display:none}
#csToolsBox .rk-gear{
  margin-left:auto;height:24px;padding:0 9px;border-radius:7px;border:1px solid var(--cs-line);background:transparent;
  color:var(--cs-muted);font-size:11.5px;font-weight:700;cursor:pointer;transition:color .15s,border-color .15s,background .15s
}
#csToolsBox .rk-gear:hover,#csToolsBox .rk-gear.rk-open{color:var(--cs-accent-ink);border-color:var(--cs-accent);background:var(--cs-accent-soft)}
#csToolsBox .rk-filter-panel{display:none;margin:0 0 8px;padding:10px;border-radius:11px;background:var(--cs-inset);border:1px solid var(--cs-line-soft)}
#csToolsBox .rk-filter-panel.rk-open{display:block}
#csToolsBox .rk-filter-hint{margin:0 0 8px;font-size:11.5px;font-weight:700;color:var(--cs-dim)}
#csToolsBox .rk-filter-grid{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
#csToolsBox .rk-filter-chip{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px 0 6px;border-radius:999px;cursor:pointer;
  font-size:12px;font-weight:800;letter-spacing:.2px;border:1px dashed var(--cs-line);background:var(--cs-panel);color:var(--cs-dim);
  transition:background .15s,border-color .15s,color .15s,opacity .15s}
#csToolsBox .rk-filter-chip:not(.on){opacity:.7;text-decoration:line-through;text-decoration-thickness:1.5px}
#csToolsBox .rk-filter-chip:not(.on):hover{opacity:1}
#csToolsBox .rk-filter-chip.on{border-style:solid;border-color:var(--pill-border,var(--cs-line));background:var(--pill-bg,var(--cs-inset));color:var(--pill-text,var(--cs-text))}
#csToolsBox[data-theme="light"] .rk-filter-chip.on{color:var(--pill-text-light,var(--cs-text))}
#csToolsBox .rk-fc-ic{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;font-size:11px;font-weight:900;
  border:1.5px solid var(--cs-line);background:var(--cs-panel);color:transparent}
#csToolsBox .rk-filter-chip.on .rk-fc-ic{border-color:transparent;background:var(--pill-active-bg,var(--cs-accent));color:var(--pill-active-text,#fff)}
#csToolsBox .rk-filter-actions{display:flex;gap:6px}
#csToolsBox .rk-filter-actions button{flex:1;height:30px;border-radius:9px;border:1px solid var(--cs-line);background:var(--cs-panel);color:var(--cs-muted);font-size:12px;font-weight:800;cursor:pointer;transition:color .15s,border-color .15s,background .15s}
#csToolsBox .rk-filter-actions button:hover{color:var(--cs-accent-ink);border-color:var(--cs-accent);background:var(--cs-accent-soft)}
#csToolsBox .rk-add-accno{height:42px;margin:12px 0 8px;font-size:14px;letter-spacing:.4px}
#csToolsBox .rk-add-form input[readonly]{background:var(--cs-raise);color:var(--cs-muted)}
#csToolsBox .rk-add-submit{
  width:100%;height:42px;border:0;border-radius:11px;background:var(--cs-accent);color:var(--cs-on-accent);
  font-size:13.5px;font-weight:800;cursor:pointer;box-shadow:0 4px 14px var(--cs-accent-soft);transition:background .15s
}
#csToolsBox .rk-add-submit:hover{background:var(--cs-accent-hover)}
#csToolsBox .rk-add-submit:disabled{opacity:.5;cursor:default;box-shadow:none}
/* ---------- kotak tempel pesan staff ---------- */
#csToolsBox .cs-paste-box{margin-bottom:12px;padding:4px 6px;border-radius:13px;background:var(--cs-inset);border:1.5px dashed var(--cs-line);transition:border-color .15s,background .15s}
#csToolsBox .cs-paste-box:focus-within{border-style:solid;border-color:var(--cs-accent);background:var(--cs-panel)}
#csToolsBox .cs-paste-input{
  display:block;width:100%;min-height:52px;max-height:130px;resize:vertical;margin:0;padding:8px 6px;border:0;border-radius:8px;
  background:transparent;color:var(--cs-text);font-size:13px;font-weight:700;line-height:1.45;outline:none;box-shadow:none
}
#csToolsBox .cs-paste-input::placeholder{color:var(--cs-dim);font-weight:600}
#csToolsBox .cs-paste-summary{margin-top:12px;padding-top:12px;border-top:1px solid var(--cs-line-soft)}
#csToolsBox .cs-paste-summary-title{margin-bottom:8px;font-size:12px;font-weight:700;color:var(--cs-muted)}
#csToolsBox .cs-paste-result{display:flex;flex-direction:column;align-items:stretch;gap:6px}
#csToolsBox .cs-paste-result:empty::before{
  content:"Tempel pesan staff di kotak kiri, hasilnya muncul di sini";
  display:block;padding:12px;border-radius:11px;border:1px dashed var(--cs-line);
  font-size:12px;font-weight:600;color:var(--cs-dim);text-align:center;line-height:1.45
}
#csToolsBox .cs-paste-result .cs-chip{border-radius:9px;padding:7px 10px;flex-wrap:wrap;word-break:break-all;line-height:1.35}
#csToolsBox .cs-paste-result .cs-chip-btn{height:30px;border-radius:9px}
#csToolsBox .cs-paste-result .cs-paste-clear{align-self:flex-end;margin-left:0}
#csToolsBox .cs-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;background:var(--cs-panel);border:1px solid var(--cs-line-soft);font-size:12px;font-weight:700;color:var(--cs-muted)}
#csToolsBox .cs-chip b{color:var(--cs-text);font-weight:800;letter-spacing:.2px}
#csToolsBox .cs-chip.miss{color:var(--cs-warn);background:var(--cs-warn-soft);border-color:transparent}
#csToolsBox .cs-chip.act{color:var(--cs-accent-ink);background:var(--cs-accent-soft);border-color:transparent}
#csToolsBox .cs-chip small{font-size:11px;font-weight:800;color:var(--cs-dim)}
#csToolsBox .cs-chip-btn{height:26px;padding:0 11px;border-radius:999px;border:1px solid var(--cs-accent);background:transparent;color:var(--cs-accent-ink);font-size:12px;font-weight:800;cursor:pointer}
#csToolsBox .cs-chip-btn:hover{background:var(--cs-accent-soft)}
#csToolsBox .cs-rd{display:flex;flex-direction:column;gap:7px;padding:10px 11px;border-radius:12px;background:var(--cs-panel);border:1px solid var(--cs-line)}
#csToolsBox .cs-rd-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
#csToolsBox .cs-rd-lbl{display:inline-flex;align-items:center;gap:4px;min-width:52px;font-size:11.5px;font-weight:800;color:var(--cs-dim)}
#csToolsBox .cs-rd-val{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;font-size:13px;color:var(--cs-text)}
#csToolsBox .cs-rd-val b{font-weight:800;letter-spacing:.2px;word-break:break-all}
#csToolsBox .cs-rd-bank{display:inline-flex;align-items:center;height:19px;padding:0 7px;border-radius:999px;font-size:10.5px;font-weight:800;letter-spacing:.3px;
  background:var(--pill-bg,var(--cs-inset));border:1px solid var(--pill-border,var(--cs-line));color:var(--pill-text,var(--cs-muted))}
#csToolsBox[data-theme="light"] .cs-rd-bank{color:var(--pill-text-light,var(--pill-text,var(--cs-muted)))}
#csToolsBox .cs-rd-badge{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px;border-radius:7px;font-size:11.5px;font-weight:800;flex-shrink:0;
  background:var(--cs-accent-soft);color:var(--cs-accent-ink)}
#csToolsBox .cs-rd-replace,#csToolsBox .cs-rd-off{background:var(--cs-warn-soft);color:var(--cs-warn)}
#csToolsBox .cs-rd-on{background:var(--cs-ok-soft);color:var(--cs-ok)}
#csToolsBox .cs-rd-sep{height:1px;background:var(--cs-line-soft);margin:0 -2px}
#csToolsBox .cs-rd-oldrow{padding-left:4px}
#csToolsBox .cs-rd-oldrow .cs-rd-lbl{order:2;min-width:0;font-weight:700}
#csToolsBox .cs-rd-oldrow .cs-rd-val{order:1;opacity:.75}
#csToolsBox .cs-rd-oldrow .cs-rd-val b{text-decoration:line-through;text-decoration-thickness:1.5px;font-weight:800}
#csToolsBox .cs-rd-oldrow::before{content:"↳";color:var(--cs-dim);font-weight:800;margin-right:-2px}
#csToolsBox .cs-rd-row small.cs-name-state{flex-basis:100%;padding-left:60px;font-size:11.5px;font-weight:800;color:var(--cs-ok)}
#csToolsBox .cs-rd-row.diff small.cs-name-state{color:var(--cs-warn)}
#csToolsBox .cs-rd-meta{display:flex;flex-wrap:wrap;gap:5px}
#csToolsBox .cs-rd-tag{display:inline-flex;align-items:center;gap:4px;height:21px;padding:0 8px;border-radius:999px;font-size:11px;font-weight:700;
  color:var(--cs-muted);background:var(--cs-inset);border:1px solid var(--cs-line-soft)}
#csToolsBox .cs-rd-tag b{color:var(--cs-text);font-weight:800}
#csToolsBox .cs-rd-warn{padding:6px 9px;border-radius:8px;font-size:12px;font-weight:700;line-height:1.35;color:var(--cs-warn);background:var(--cs-warn-soft)}
#csToolsBox .cs-step-no{font-size:13px;font-weight:800}
#csToolsBox .cs-pick-t .cs-rd-bank{margin-left:4px;vertical-align:1px}
#csToolsBox .cs-pick-go{font-size:18px;font-weight:800;color:var(--cs-dim);flex-shrink:0}
#csToolsBox .cs-step-opened{opacity:.72}
#csToolsBox .cs-step-opened .cs-pick-go{color:var(--cs-ok);font-size:15px}
#csToolsBox .cs-steps{display:flex;flex-direction:column;gap:6px;padding:8px 9px;border-radius:11px;background:var(--cs-inset);border:1px solid var(--cs-line-soft)}
#csToolsBox .cs-steps-top{display:flex;align-items:center;justify-content:space-between;font-size:11.5px;font-weight:800;color:var(--cs-muted)}
#csToolsBox .cs-steps-all{border:0;background:transparent;padding:0;font-size:11.5px;font-weight:800;color:var(--cs-accent-ink);cursor:pointer;text-decoration:underline;text-underline-offset:2px}
#csToolsBox .cs-steps-tabs{display:flex;flex-wrap:wrap;gap:5px}
#csToolsBox .cs-step-tab{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 10px 0 4px;border-radius:999px;cursor:pointer;
  font-size:11.5px;font-weight:800;border:1px solid var(--cs-line);background:var(--cs-panel);color:var(--cs-muted)}
#csToolsBox .cs-step-tab b{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;font-size:10.5px;background:var(--cs-inset);color:var(--cs-muted)}
#csToolsBox .cs-step-tab.on{border-color:var(--cs-accent);background:var(--cs-accent);color:var(--cs-on-accent)}
#csToolsBox .cs-step-tab.on b{background:rgba(255,255,255,.25);color:var(--cs-on-accent)}
#csToolsBox .cs-step-tab.opened:not(.on){color:var(--cs-ok)}
#csToolsBox .cs-pick-q{display:flex;align-items:center;gap:7px;padding:2px 2px 4px;font-size:12.5px;font-weight:800;color:var(--cs-text);word-break:break-all}
#csToolsBox .cs-pick-q small{color:var(--cs-muted);font-weight:800}
#csToolsBox .cs-pick-q-ic{display:inline-flex;color:var(--cs-warn);flex-shrink:0}
#csToolsBox .cs-paste-result .cs-pick{display:flex;align-items:center;gap:10px;width:100%;height:auto;min-height:0;padding:8px 10px;border-radius:11px;
  border:1px solid var(--cs-line);background:var(--cs-panel);color:var(--cs-text);text-align:left;white-space:normal;cursor:pointer;
  transition:border-color .15s,background .15s}
#csToolsBox .cs-pick:hover{border-color:var(--cs-accent);background:var(--cs-accent-soft)}
#csToolsBox .cs-pick-ic{width:28px;height:28px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;
  background:var(--cs-accent-soft);color:var(--cs-accent-ink)}
#csToolsBox .cs-pick-tx{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0}
#csToolsBox .cs-pick-t{font-size:12.5px;font-weight:800;color:var(--cs-text)}
#csToolsBox .cs-pick-s{font-size:11.5px;font-weight:700;color:var(--cs-muted);line-height:1.3;word-break:break-word}
#csToolsBox .cs-pick-ok{visibility:hidden;font-size:14px;font-weight:800;color:var(--cs-accent-ink);flex-shrink:0}
#csToolsBox .cs-pick-replace{border-color:var(--cs-warn)}
#csToolsBox .cs-pick-replace .cs-pick-ic{background:var(--cs-warn-soft);color:var(--cs-warn)}
#csToolsBox .cs-pick-replace:hover{border-color:var(--cs-warn);background:var(--cs-warn-soft)}
#csToolsBox .cs-pick.cs-intent-target{border-width:2px;padding:7px 9px;border-color:var(--cs-accent);outline:none!important}
#csToolsBox .cs-pick-replace.cs-intent-target{border-color:var(--cs-warn)}
#csToolsBox .cs-pick.cs-intent-target .cs-pick-ok{visibility:visible}
#csToolsBox .cs-pick-replace.cs-intent-target .cs-pick-ok{color:var(--cs-warn)}
#csToolsBox .cs-pick.cs-pick-off,#csToolsBox .cs-pick:disabled{cursor:not-allowed;border-style:dashed;border-color:var(--cs-line-soft);background:transparent}
#csToolsBox .cs-pick.cs-pick-off .cs-pick-ic{background:var(--cs-inset);color:var(--cs-dim)}
#csToolsBox .cs-pick.cs-pick-off .cs-pick-t,#csToolsBox .cs-pick.cs-pick-off .cs-pick-s{color:var(--cs-dim)}
#csToolsBox .rk-bank-item-v2 .rk-bank-header{align-items:center;margin-bottom:0}
#csToolsBox .rk-bank-name-line{flex:1}
#csToolsBox .rk-bank-name-line .rk-bank-name{display:inline-flex;align-items:center;gap:5px}
/* Pil bank: warnanya sama kayak tombol bank di Tambah rekening */
#csToolsBox .rk-bank-pill{display:inline-flex;align-items:center;height:21px;padding:0 9px;border-radius:999px;font-size:11.5px;font-weight:800;letter-spacing:.3px;
  border:1px solid var(--pill-border,var(--cs-line));background:var(--pill-bg,var(--cs-inset));color:var(--pill-text,var(--cs-muted))}
#csToolsBox[data-theme="light"] .rk-bank-pill{color:var(--pill-text-light,var(--pill-text,var(--cs-muted)))}
/* Pil status: garis tepi tegas + teks terang, biar gak nyatu sama warna kartu */
#csToolsBox .rk-state{display:inline-flex;align-items:center;height:21px;padding:0 9px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.3px;
  border:1.5px solid currentColor;background:rgba(0,0,0,.18);color:var(--cs-dim)}
#csToolsBox .rk-state.on{color:#8ff0b8}
#csToolsBox .rk-state.off{color:#ff5c8a}
#csToolsBox[data-theme="light"] .rk-state{background:#fff}
#csToolsBox[data-theme="light"] .rk-state.on{color:#15803d}
#csToolsBox[data-theme="light"] .rk-state.off{color:#dc2626}
#csToolsBox .rk-bank-name-line .rk-bank-accno{margin-top:3px}
#csToolsBox .rk-card-acts{display:flex;align-items:center;gap:6px;flex-shrink:0}
#csToolsBox .rk-card-acts .rk-toggle-btn{height:30px;padding:0 11px;border-radius:9px;border:1px solid transparent;font-size:12px;font-weight:800;cursor:pointer;transition:border-color .15s}
#csToolsBox .rk-card-acts .rk-toggle-btn:disabled{opacity:.45;cursor:not-allowed}
#csToolsBox .rk-edit-open{width:30px;height:30px;display:inline-flex;align-items:center;justify-content:center;padding:0;border-radius:9px;cursor:pointer;
  border:1px solid var(--cs-line);background:var(--cs-panel);color:var(--cs-muted);transition:background .15s,color .15s,border-color .15s}
#csToolsBox .rk-edit-open:hover{border-color:var(--cs-accent);color:var(--cs-accent-ink)}
#csToolsBox .rk-edit-open .rk-ic-close{display:none}
#csToolsBox .rk-bank-item-v2.rk-open .rk-edit-open{background:var(--cs-accent-soft);border-color:transparent;color:var(--cs-accent-ink)}
#csToolsBox .rk-bank-item-v2.rk-open .rk-edit-open .rk-ic-edit{display:none}
#csToolsBox .rk-bank-item-v2.rk-open .rk-edit-open .rk-ic-close{display:inline}
#csToolsBox .rk-card-edit{display:none}
#csToolsBox .rk-bank-item-v2.rk-open .rk-card-edit{display:block;margin-top:10px;padding-top:10px;border-top:1px dashed var(--cs-line)}
#csToolsBox .rk-edit-row{display:grid;grid-template-columns:minmax(0,118px) minmax(0,1fr);gap:6px}
#csToolsBox .rk-card-edit .rk-edit-name,#csToolsBox .rk-card-edit .rk-edit-accno{margin-bottom:0;height:32px}
#csToolsBox .rk-edit-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px}
#csToolsBox .rk-card-edit .rk-delete-btn-full{width:auto;height:28px;margin:0;padding:0 7px;display:inline-flex;align-items:center;gap:5px;
  border:0;border-radius:7px;background:transparent;color:var(--cs-bad);font-size:12px;font-weight:800}
#csToolsBox .rk-card-edit .rk-delete-btn-full:hover{background:var(--cs-bad-soft);color:var(--cs-bad)}
#csToolsBox .rk-card-edit .rk-edit-submit{height:32px;padding:0 20px;border:0;border-radius:9px;font-size:12.5px;font-weight:800;cursor:pointer}
#csToolsBox .rk-card-edit .rk-edit-submit:disabled{opacity:.45;cursor:not-allowed}
#csToolsBox .rk-recent-tag{display:inline-flex;align-items:center;gap:6px;margin:0 0 7px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.2px;
  background:var(--cs-accent-soft);color:var(--cs-accent-ink)}
#csToolsBox .rk-recent-tag::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
#csToolsBox .rk-bank-item-v2.rk-recent-add,#csToolsBox .rk-bank-item-v2.rk-recent-fix{outline:2px solid var(--cs-accent);outline-offset:2px}
#csToolsBox .rk-recent-on .rk-recent-tag{background:var(--cs-ok-soft);color:var(--cs-ok)}
#csToolsBox .rk-recent-off .rk-recent-tag{background:var(--cs-bad-soft);color:var(--cs-bad)}
#csToolsBox .rk-bank-item-v2.cs-need-deactivate{outline:2px dashed var(--cs-warn);outline-offset:2px}
#csToolsBox .cs-deact-note{display:flex;align-items:center;gap:6px;margin:0 0 8px;padding:6px 10px;border-radius:8px;background:var(--cs-warn-soft);color:var(--cs-warn);font-size:12px;font-weight:800}
#csToolsBox .rk-toggle-btn.cs-deact-btn{box-shadow:0 0 0 2px var(--cs-warn)}
#csToolsBox .cs-chip.ok{color:var(--cs-ok);background:var(--cs-ok-soft);border-color:transparent}
#csToolsBox .cs-chip.diff{box-shadow:inset 3px 0 0 var(--cs-warn)}
#csToolsBox .cs-chip small.cs-name-state{flex-basis:100%;font-size:11.5px;font-weight:800;color:inherit}
#csToolsBox .cs-chip.diff small.cs-name-state{color:var(--cs-warn)}
#csToolsBox .cs-dup-box{margin:0 0 8px}
#csToolsBox .cs-dup-box:empty{display:none}
#csToolsBox .cs-dup-info{padding:4px 2px;font-size:12px;font-weight:700;color:var(--cs-muted)}
#csToolsBox .cs-dup-ok{padding:4px 2px;font-size:12px;font-weight:800;color:var(--cs-ok)}
#csToolsBox .cs-dup-warn{padding:9px 11px;border-radius:10px;background:var(--cs-bad-soft);color:var(--cs-bad);font-size:12.5px;font-weight:700;line-height:1.5}
#csToolsBox .cs-dup-warn small{color:var(--cs-muted);font-weight:700}
#csToolsBox .cs-dup-hint{margin-top:4px;font-size:11.5px}
#csToolsBox .rk-add-submit.cs-confirm-save,#csToolsBox .rk-add-submit.cs-confirm-save:hover{background:var(--cs-bad);color:var(--cs-on-bad)}
#csToolsBox .cs-next-step{display:flex;align-items:center;gap:10px;margin:0 0 10px;padding:9px 11px;border-radius:11px;background:var(--cs-ok-soft);color:var(--cs-ok);font-size:12.5px;font-weight:700;line-height:1.45}
#csToolsBox .cs-next-step>div{flex:1;min-width:0}
#csToolsBox .cs-next-deact{flex-shrink:0;height:32px;padding:0 12px;border:0;border-radius:9px;background:var(--cs-bad);color:var(--cs-on-bad);font-size:12.5px;font-weight:800;cursor:pointer}
#csToolsBox .cs-next-deact:disabled{opacity:.6;cursor:default}
#csToolsBox .cs-ask-ew{margin:0 0 10px;padding:10px 12px;border-radius:11px;background:var(--cs-accent-soft);border:1px solid var(--cs-accent);color:var(--cs-text);font-size:12.5px;font-weight:700}
#csToolsBox .cs-ask-title{margin-bottom:8px;color:var(--cs-accent-ink);font-weight:800}
#csToolsBox .cs-ask-btns{display:flex;flex-wrap:wrap;gap:6px}
#csToolsBox .cs-ask-btns button{height:32px;padding:0 14px;border:1px solid var(--cs-accent);border-radius:9px;background:var(--cs-accent);color:var(--cs-on-accent);font-size:12.5px;font-weight:800;cursor:pointer}
#csToolsBox .cs-ask-btns .cs-ask-cancel{background:transparent;color:var(--cs-muted);border-color:var(--cs-line)}
#csToolsBox .cs-rule-warn{margin:0 0 10px;padding:10px 12px;border-radius:11px;background:var(--cs-bad-soft);border:1px solid var(--cs-bad-line);color:var(--cs-text);font-size:12.5px;font-weight:700}
#csToolsBox .cs-rule-title{margin-bottom:6px;color:var(--cs-bad);font-weight:800}
#csToolsBox .cs-rule-list{margin:0 0 6px;padding-left:18px}
#csToolsBox .cs-rule-list li{margin:3px 0;line-height:1.45}
#csToolsBox .cs-rule-hint{color:var(--cs-muted);font-weight:700}
#csToolsBox .cs-rule-hint b{color:var(--cs-text)}
#csToolsBox .cs-name-gate{margin:0 0 10px;padding:10px 11px;border-radius:11px;background:var(--cs-warn-soft);border:1px solid var(--cs-warn);color:var(--cs-text);font-size:12.5px;font-weight:700}
#csToolsBox .cs-gate-title{margin-bottom:6px;color:var(--cs-warn);font-weight:800}
#csToolsBox .cs-gate-warns{margin:6px 0;padding:7px 9px;border-radius:8px;background:var(--cs-bad-soft);color:var(--cs-bad);font-size:12px;font-weight:700;line-height:1.5}
#csToolsBox .cs-gate-row{display:flex;gap:8px;margin:2px 0}
#csToolsBox .cs-gate-row span{width:62px;flex-shrink:0;color:var(--cs-muted)}
#csToolsBox .cs-gate-row b{font-weight:800;text-transform:uppercase}
#csToolsBox .cs-gate-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
#csToolsBox .cs-gate-btns button{height:32px;padding:0 12px;border-radius:9px;border:1px solid var(--cs-line);background:var(--cs-panel);color:var(--cs-text);font-size:12.5px;font-weight:800;cursor:pointer}
#csToolsBox .cs-gate-btns button:disabled{opacity:.55;cursor:default}
#csToolsBox .cs-gate-btns .cs-gate-rename{flex:1 1 100%;border:0;background:var(--cs-accent);color:var(--cs-on-accent)}
#csToolsBox .cs-gate-btns .cs-gate-go{flex:1}
#csToolsBox .cs-gate-btns .cs-gate-cancel{background:transparent;color:var(--cs-muted)}
#csToolsBox .cs-auto-toggle{display:inline-flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;font-weight:700;color:var(--cs-muted);cursor:pointer;user-select:none}
#csToolsBox .cs-auto-toggle input{margin:0}
#csToolsBox .cs-auto-toggle:has(input:checked){color:var(--cs-accent-ink)}
#csToolsBox .rk-card-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end}
#csToolsBox .rk-card.rk-selected{border-color:var(--cs-accent);box-shadow:0 0 0 1px var(--cs-accent),0 6px 18px var(--cs-accent-soft)}
#csToolsBox .rk-pick-btn,#csToolsBox .rk-load-btn{height:26px;padding:0 10px;border:1px solid var(--cs-line);border-radius:8px;background:var(--cs-raise);color:var(--cs-text);font-size:12px;font-weight:800;cursor:pointer}
#csToolsBox .rk-card.rk-selected .rk-pick-btn{background:var(--cs-accent);border-color:var(--cs-accent);color:var(--cs-on-accent)}
#csToolsBox .rk-load-btn{width:calc(100% - 26px);margin:10px 13px;height:32px}
#csToolsBox .rk-load-btn:disabled{opacity:.6;cursor:default}
#csToolsBox .cs-intent-target{outline:2px solid var(--cs-accent)!important;outline-offset:2px;animation:csIntentPulse 1.1s ease-out 2}
@keyframes csIntentPulse{0%{box-shadow:0 0 0 0 rgba(242,242,243,.4)}100%{box-shadow:0 0 0 14px rgba(242,242,243,0)}}
@media (prefers-reduced-motion: reduce){#csToolsBox .cs-intent-target{animation:none}}
#csToolsBox .cs-paste-clear{margin-left:auto;height:26px;padding:0 10px;border:0;border-radius:7px;background:transparent;color:var(--cs-dim);font-size:12px;font-weight:700;cursor:pointer}
#csToolsBox .cs-paste-clear:hover{background:var(--cs-raise);color:var(--cs-text)}

/* ---------- klik nomor rekening buat salin ---------- */
#csToolsBox .rk-bank-name-line .rk-bank-accno{align-self:flex-start;margin-left:-5px;padding:0 5px;border-radius:6px;cursor:copy;transition:background .15s}
#csToolsBox .rk-bank-name-line .rk-bank-accno:hover{background:var(--cs-accent-soft)}
#csToolsBox .rk-bank-name-line .rk-bank-accno::after{content:"salin";margin-left:8px;font-size:11px;font-weight:800;letter-spacing:0;color:var(--cs-accent-ink);opacity:0;vertical-align:middle;transition:opacity .15s}
#csToolsBox .rk-bank-name-line .rk-bank-accno:hover::after{opacity:1}

#csToolsBox .rk-warn-box{margin:0 0 10px;padding:9px 11px;border-radius:10px;background:var(--cs-warn-soft);color:var(--cs-warn);font-size:12px;font-weight:700;line-height:1.45}

/* ---------- preview nominal (deposit satuan) ---------- */
#csToolsBox .cs-amt-preview{margin:-4px 2px 10px;font-size:12px;font-weight:700;color:var(--cs-muted)}
#csToolsBox .cs-amt-preview:empty{display:none}
#csToolsBox .cs-amt-preview b{color:var(--cs-accent-ink);font-weight:800;font-size:13px}
#csToolsBox .cs-amt-preview.big b{color:var(--cs-bad)}
#csToolsBox .cs-amt-preview.bad{color:var(--cs-bad)}

/* ---------- versi ringkas ---------- */
#csToolsBox .content{gap:10px;padding:12px}
#csToolsBox .rk-left-col,#csToolsBox .rk-left-row{gap:10px}
#csToolsBox .panel{padding:12px}
#csToolsBox .panel-title{margin-bottom:9px;font-size:13.5px}
#csToolsBox input,#csToolsBox select{height:33px;margin-bottom:7px;font-size:12.5px}
#csToolsBox .btn{height:34px;font-size:12.5px}
#csToolsBox .status{margin-top:0;padding:6px 10px;font-size:12px}
#csToolsBox .status:not(.success):not(.error):not(.warn):not(.loading){display:none}
#csToolsBox .cs-inline-row{display:flex;align-items:center;gap:6px;margin-bottom:7px}
#csToolsBox .cs-inline-row input{flex:1;min-width:0;margin:0}
#csToolsBox .cs-inline-row .btn{width:auto;flex-shrink:0;margin:0;padding:0 14px}
#csToolsBox .cs-paste-box{margin-bottom:7px}
#csToolsBox .cs-paste-input{min-height:40px;padding:5px}
#csToolsBox .cs-paste-summary{margin-top:7px;padding-top:7px}
#csToolsBox .cs-paste-result:empty::before{padding:7px}
#csToolsBox .rk-add-label{margin:7px 0 4px}
#csToolsBox .rk-pill{height:27px;padding:0 10px;font-size:12px}
#csToolsBox .rk-add-accno{height:36px;margin:8px 0 6px}
#csToolsBox .rk-add-submit{height:36px}
#csToolsBox .rk-bank-item-v2{padding:9px}

/* ---------- gaya grafit + neon ---------- */
#csToolsBox::before{display:none}
#csToolsBox .panel{border:0}
#csToolsBox .panel-title::before{display:none}
#csToolsBox .btn,#csToolsBox .rk-add-submit{box-shadow:none}
#csToolsBox input,#csToolsBox select{border-color:transparent;background:rgba(255,255,255,.06)}
#csToolsBox input:hover,#csToolsBox select:hover{border-color:rgba(255,255,255,.18)}
#csToolsBox input:focus,#csToolsBox select:focus{border-color:rgba(255,255,255,.38);background:rgba(255,255,255,.1);box-shadow:none}
#csToolsBox .status.success,#csToolsBox .status.error,#csToolsBox .status.warn,#csToolsBox .status.loading{background:transparent;padding-left:2px}
#csToolsBox .rk-pill,#csToolsBox .rk-pill:hover{background:transparent;border:1.5px solid var(--pill-text,var(--cs-muted));color:var(--pill-text,var(--cs-muted));box-shadow:none}
#csToolsBox .rk-pill:hover{box-shadow:0 0 12px -3px var(--pill-text,var(--cs-muted))}
#csToolsBox .rk-pill.active{background:var(--pill-text,var(--cs-accent));border-color:var(--pill-text,var(--cs-accent));color:#16171a;box-shadow:0 0 14px -2px var(--pill-text,var(--cs-accent))}
#csToolsBox .rk-bank-pill,#csToolsBox .cs-rd-bank{background:transparent;border:1.5px solid var(--pill-text,var(--cs-line));color:var(--pill-text,var(--cs-muted))}
#csToolsBox .rk-state{background:transparent}
#csToolsBox .rk-bank-item-v2.rk-is-active,#csToolsBox .rk-bank-item-v2.rk-is-active:hover{border-color:transparent;box-shadow:inset 3px 0 0 var(--cs-ok)}
#csToolsBox .rk-bank-item-v2.rk-is-inactive,#csToolsBox .rk-bank-item-v2.rk-is-inactive:hover{border-color:transparent;box-shadow:inset 3px 0 0 var(--cs-bad)}
#csToolsBox .rk-toggle-btn.rk-to-off,#csToolsBox .rk-toggle-btn.rk-to-on{background:transparent;border-width:1.5px!important;transition:background .12s,color .12s,box-shadow .12s}
#csToolsBox .rk-toggle-btn.rk-to-off:hover{background:var(--cs-bad);color:#16171a;box-shadow:0 0 14px -2px var(--cs-bad)}
#csToolsBox .rk-toggle-btn.rk-to-on:hover{background:var(--cs-ok);color:#16171a;box-shadow:0 0 14px -2px var(--cs-ok)}
#csToolsBox .rk-card.rk-selected{border-color:rgba(255,255,255,.38);box-shadow:none}
#csToolsBox .rk-recent-tag{background:transparent;border:1.5px solid rgba(255,196,77,.6);color:var(--cs-warn)}
#csToolsBox .rk-recent-on .rk-recent-tag{border-color:var(--cs-ok-line);color:var(--cs-ok)}
#csToolsBox .rk-recent-off .rk-recent-tag{border-color:var(--cs-bad-line);color:var(--cs-bad)}
#csToolsBox .rk-bank-item-v2.rk-recent-add,#csToolsBox .rk-bank-item-v2.rk-recent-fix{outline-color:rgba(255,196,77,.6)}
#csToolsBox .cs-auto-toggle:has(input:checked){color:var(--cs-accent-2)}
#csToolsBox input[type=checkbox],#csToolsBox input[type=radio]{accent-color:#c6ff4d;background:transparent}
`;

    const CS_ACCOUNT_CSS = `
#csToolsBox{width:1180px;right:22px;bottom:22px;min-width:720px;height:auto}
#csToolsBox .content{max-height:78vh}
@media(max-width:1200px){#csToolsBox{width:calc(100vw - 28px)}}
@media(max-width:850px){
  #csToolsBox{width:calc(100vw - 24px);min-width:0;right:12px;bottom:12px}
  #csToolsBox .content{flex-direction:column;flex-wrap:nowrap}
  #csToolsBox .panel,#csToolsBox .rk-left-col{min-width:0}
  #csToolsBox .rk-left-row{flex-direction:column}
}
`;

    // Halaman deposit: CS Tools jadi popup "Satuan add saldo", bentuknya disamain sama popup Bulk
    const CS_DEPOSIT_CSS = `
#csDepBack{position:fixed;inset:0;z-index:999997;background:rgba(12,12,15,.72);backdrop-filter:blur(3px);display:flex;align-items:flex-start;justify-content:center;padding:48px 16px;overflow-y:auto}
#csDepBack.cs-hide{display:none}
#csToolsBox{position:relative;right:auto;bottom:auto;width:640px;max-width:100%;max-height:none;min-width:0;min-height:0;border-radius:18px}
#csToolsBox .header{grid-template-columns:1fr auto 1fr;padding:12px 12px 10px 16px;cursor:default}
#csToolsBox .cs-logo-chip span{color:#fff;font-size:12.5px;font-weight:800;letter-spacing:.4px;white-space:nowrap}
#csToolsBox .header:active{cursor:default}
#csToolsBox .cs-site-label{font-size:14px}
#csToolsBox .cs-site-tag{margin-right:6px;padding:3px 9px;border-radius:999px;background:var(--cs-accent-soft);font-size:11.5px;font-weight:800;color:var(--cs-accent-ink)}
#csToolsBox .content{flex-direction:column;flex-wrap:nowrap;padding:13px 16px;max-height:none;overflow:visible}
#csToolsBox .panel{min-width:0}
#csToolsBox .resize-handle{display:none}
#csToolsBox .cs-presets{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}
#csToolsBox .cs-presets button{
  height:28px;padding:0 11px;border:1px solid var(--cs-line);border-radius:999px;background:transparent;
  color:var(--cs-muted);font-size:12px;font-weight:800;cursor:pointer;transition:border-color .15s,color .15s,background .15s
}
#csToolsBox .cs-presets button:hover{border-color:var(--cs-dim);color:var(--cs-text)}
#csToolsBox .cs-presets button.on{background:var(--cs-accent-soft);border-color:var(--cs-accent);color:var(--cs-accent-ink)}
`;

    // Aksi rekening dari pesan staff (tambah / ganti) yang nunggu daftar rekening kebuka
    let csPendingIntent = null;
    // Perintah aktif/inactive/tutup buat satu member: [{no, bank, active}]
    let csPendingStatusOps = null;
    // Nomor rekening lama yang harus dinonaktifin (hasil pesan "ganti")
    let csPendingDeactivate = null;
    // Nama bank rekening lama (biar gak ketuker kalau nomornya sama, misal BCA -> DANA nomor sama)
    let csPendingDeactivateBank = null;
    // true = rekening lama DIHAPUS (bukan dinonaktifin), dipakai buat kasus salah daftar DANAMON padahal DANA
    let csPendingOldDelete = false;
    function csOldVerb() { return csPendingOldDelete ? "hapus" : "nonaktifin"; }
    // Cocokin nama bank tanpa ketuker DANA <-> DANAMON ("CIMB NIAGA" tetap cocok sama CIMB)
    function csBankIs(name, want) {
        const n = rkNormBankName(name);
        if (!want) return false;
        if (n === want) return true;
        // ShopeePay: di panel bisa kebaca "SHOPEEPAY", "SHOPEE PAY", "ShopeePay", atau "SHOPEE" doang
        if (want === 'SHOPEEPAY') return /^(SHOPEE|SHOPE|SHOPPE|SPAY)/.test(n);
        if (n.startsWith('DANAMON') || want === 'DANAMON') return n.startsWith('DANAMON') && want === 'DANAMON';
        return n.startsWith(want);
    }
    function csIsOldAcc(b) {
        return !!csPendingDeactivate && rkDigits(b.accNo) === csPendingDeactivate
            && (!csPendingDeactivateBank || rkNormBankName(b.bankName) === csPendingDeactivateBank);
    }
    // true kalau rekening baru hasil "ganti" udah kesimpen, tinggal nonaktifin yang lama
    let csReplaceSaved = false;
    // Nama dari pesan staff, buat dicocokin sama nama di panel
    let csPendingName = null;
    // Pesan terakhir yang aksinya belum jelas (buat bikin label tombol pilihan jadi spesifik)
    let csLastParsed = null;
    // Pesan multi-permintaan: { key: teks asli, steps: [...], active: index atau -1 (belum pilih) }
    let csMulti = null;
    // Isian form tambah yang belum disimpan, biar gak ilang pas daftar rekening dirender ulang
    let csAddDraft = null;
    // Siap nonaktifin rekening lama otomatis: { playerId, newNo } (diisi habis rekening baru kecek masuk)
    let csAutoDeactArmed = null;
    // Fungsi ganti nama member yang dipilih (diisi di blok halaman account), dipakai tombol "Ganti nama & lanjut"
    let csRenameFn = null;
    // Toggle "Auto simpan" disimpan di browser
    const CS_AUTO_KEY = "csTools_autoSave";
    function csAutoEnabled() {
        const cb = box.querySelector(".cs-auto-save");
        return !!(cb && cb.checked);
    }

    // true = pesan minta ganti nama JUGA ("... tambah BNI dan perbaiki NAMA ..."):
    // kalau nama di panel beda, nama diganti otomatis dulu baru rekening disimpan.
    let csWantRename = false;

    // "082169734217 tambah BNI dan perbaiki NAMA 2120772136 MARSELINUS IWAN"
    // "082189675347 tambah GOPAY dan perbaiki NAMA YOHAN CRISTIANO WANMA"
    // Frasa "perbaiki/ganti/ubah nama" dibuang, sisanya dibaca parser biasa:
    //   -> tambah BNI 2120772136 + nama MARSELINUS IWAN
    //   -> tambah GOPAY 082189675347 (nomor sama) + nama YOHAN CRISTIANO WANMA
    // Cuma dipakai kalau ada perintah rekening lain (tambah / ganti / perbaiki nomor).
    // Pesan yang isinya cuma ganti nama tetap jalan kayak biasa.
    const CS_RENAME_PHRASE = /(?:\s*(?:,|&|\+|\bdan\b|\bsama\b|\bjuga\b|\bserta\b))?\s*\b(?:tolong\s+)?(?:perbaiki|perbaikin|ganti|gantiin|gnti|ubah|rubah|benerin|betulin|betulkan|update|edit|koreksi|revisi|sesuaikan|samakan)\s+(?:nama|namanya|nm|an|a\/n)\b\s*(?:jadi|jd|jdi|ke|menjadi)?\s*:?/gi;
    function csExtractRename(text) {
        const raw = String(text || "");
        CS_RENAME_PHRASE.lastIndex = 0;
        if (!CS_RENAME_PHRASE.test(raw)) return null;
        CS_RENAME_PHRASE.lastIndex = 0;
        const rest = raw.replace(CS_RENAME_PHRASE, " ").replace(/[ \t]{2,}/g, " ").trim();
        const hasAcctCmd = rest.split(/[^A-Za-z]+/).some((w) => {
            const k = w.toUpperCase();
            if (!k) return false;
            if (CS_ADD_WORDS.has(k) || CS_REPLACE_WORDS.has(k) || CS_FIX_WORDS.has(k)) return true;
            return !!csFuzzyCmd(k);
        });
        return hasAcctCmd ? rest : null;
    }

    // ---- Pesan berisi BEBERAPA permintaan (satu per baris) ----
    // Contoh:
    //   085181219541
    //   PERBAIKI 085181219541 DANA
    //   TAMBAH 901151620237 SEABANK
    // -> 2 permintaan. Tiap permintaan = baris konteks (nomor cari, web, nama) + 1 baris aksinya.
    function csLineHasCmd(line) {
        return String(line).split(/[^A-Za-z]+/).some((w) => {
            const k = w.toUpperCase();
            if (!k) return false;
            if (CS_ADD_WORDS.has(k) || CS_REPLACE_WORDS.has(k) || CS_FIX_WORDS.has(k)) return true;
            return !!csFuzzyCmd(k);
        });
    }
    function csSplitRequests(text) {
        // nomor rekening di satu baris (boleh pakai titik / strip di tengah)
        const numsOf = (l) => (l.match(/\d[\d.\-]{6,}\d/g) || []).map((x) => x.replace(/\D/g, "")).filter((x) => x.length >= 8);
        // Satu baris isinya 2 perintah ("... perbaiki DANA 0877... tambah seabank 9051...")? Pecah di kata perintah kedua dst.
        const isCmdWord = (w) => {
            const k = String(w).toUpperCase().replace(/[^A-Z]/g, "");
            return !!k && (CS_ADD_WORDS.has(k) || CS_REPLACE_WORDS.has(k) || CS_FIX_WORDS.has(k) || !!csFuzzyCmd(k));
        };
        const splitLine = (l) => {
            const words = l.split(/\s+/);
            const cmdAt = words.map((w, i) => (isCmdWord(w) ? i : -1)).filter((i) => i > -1);
            if (cmdAt.length < 2) return [l];
            const cuts = [0, ...cmdAt.slice(1), words.length];
            const segs = [];
            for (let k = 0; k < cuts.length - 1; k++) segs.push(words.slice(cuts[k], cuts[k + 1]).join(" "));
            return segs.every((sg) => numsOf(sg).length) ? segs : [l];
        };
        // "tambah dana & ovo" -> 2 baris: "tambah dana" & "tambah ovo" (nomor sama).
        // OVO ditaruh paling belakang: aturannya OVO butuh e-wallet lain dulu.
        const bankOf = (w) => CS_BANK_ALIASES[String(w).toUpperCase().replace(/[^A-Z0-9]/g, "")] || "";
        const expandBanks = (l) => {
            const hasAdd = l.split(/[^A-Za-z]+/).some((w) => {
                const k = w.toUpperCase();
                return CS_ADD_WORDS.has(k) || (csFuzzyCmd(k) && CS_ADD_WORDS.has(csFuzzyCmd(k)));
            });
            if (!hasAdd) return [l];
            const words = l.replace(/[&+\/,]/g, " ").split(/\s+/).filter(Boolean);
            const banks = [...new Set(words.map(bankOf).filter(Boolean))];
            if (banks.length < 2) return [l];
            banks.sort((a, b) => (a === "OVO") - (b === "OVO"));
            const joiners = new Set(["DAN", "N", "AND", "SAMA", "AMA", "JUGA"]);
            return banks.map((bk) => words.filter((w) => {
                const b2 = bankOf(w);
                if (b2) return b2 === bk;
                return !joiners.has(w.toUpperCase());
            }).join(" "));
        };
        const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
            .flatMap(splitLine).flatMap(expandBanks);
        if (lines.length < 2) return null;
        if (!numsOf(lines.join(" ")).length) return null;
        // Baris perintah = ada kata perintah + (nomor ATAU nama bank). "ganti nama BUDI" gak ikut.
        const hasBank = (l) => l.replace(/[&+\/,]/g, " ").split(/\s+/).some((w) => bankOf(w));
        const actIdx = lines.map((l, i) => (csLineHasCmd(l) && (numsOf(l).length || hasBank(l)) ? i : -1)).filter((i) => i > -1);
        if (actIdx.length < 2) return null;
        const ctx = lines.filter((l, i) => !actIdx.includes(i));
        const ctxNoNum = ctx.filter((l) => !numsOf(l).length);
        const ctxHasNum = ctx.length !== ctxNoNum.length;
        // Nomor buat nyari member kalau gak ada baris konteks bernomor:
        // nomor pertama di baris perintah pertama ("54654654 perbaiki DANA 0877...")
        const firstActNum = actIdx.map((i) => numsOf(lines[i])[0]).find(Boolean) || "";
        const searchNo = ctxHasNum ? "" : firstActNum;
        if (!ctxHasNum && !searchNo) return null;
        return actIdx.map((i) => {
            const line = lines[i];
            const own = numsOf(line).length;
            let parts;
            if (own >= 2) parts = [...ctxNoNum, line];                 // baris ini udah lengkap (nomor lama + baru)
            else if (ctxHasNum) parts = [...ctx, line];                  // nomor lama ada di baris konteks
            else if (own === 1 && numsOf(line)[0] === searchNo) parts = [...ctxNoNum, line];   // nomornya sendiri = nomor cari
            else parts = [...ctxNoNum, searchNo, line];                  // pinjem nomor cari dari baris pertama
            const text = parts.join("\n");
            const p = csParseStaffMessage(text);
            const verb = p.action === "add" ? "Tambah" : p.action === "replace" ? "Ganti"
                : p.action === "fix" ? (p.newNo && p.newNo === p.searchNo ? "Ganti bank" : "Perbaiki") : "Cek";
            return { text, line, verb, act: p.action, bank: p.newBank || "", no: p.newNo || "", opened: false };
        });
    }

    // ---- Tampilan "Hasil baca pesan" ----
    // Kartu ringkas: baris "Cari", garis, lalu aksi (badge + bank berwarna + nomor).
    const CS_RD_IC = {
        find: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>',
        add: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
        replace: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
        fix: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
        on: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
        off: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/></svg>',
        name: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c1.2-3.3 3.9-5 7-5s5.8 1.7 7 5"/></svg>',
    };
    function csRdBank(b) {
        return b ? `<span class="cs-rd-bank" style="${rkPillStyle(b)}">${rkEscapeHtml(b)}</span>` : "";
    }
    // kind: find | add | replace | fix | on | off | old | name ; label = teks badge
    function csRdRow(kind, label, bank, no, extraCls) {
        const badge = kind === "find" || kind === "old"
            ? `<span class="cs-rd-lbl">${kind === "find" ? CS_RD_IC.find : ""}${label}</span>`
            : `<span class="cs-rd-badge cs-rd-${kind}">${CS_RD_IC[kind] || ""}${label}</span>`;
        return `<div class="cs-rd-row${extraCls ? " " + extraCls : ""}">${badge}<span class="cs-rd-val">${csRdBank(bank)}${no ? `<b>${rkEscapeHtml(no)}</b>` : ""}</span></div>`;
    }

    function csUpdateNameChip(panelName) {
        const chip = box.querySelector(".cs-name-chip");
        if (!chip || !csPendingName || !panelName) return;
        const norm = (t) => String(t || "").toUpperCase().replace(/[^A-Z]/g, "");
        const old = chip.querySelector(".cs-name-state");
        if (old) old.remove();
        const st = document.createElement("small");
        st.className = "cs-name-state";
        const same = norm(panelName) === norm(csPendingName);
        chip.classList.toggle("ok", same);
        chip.classList.toggle("diff", !same);
        st.textContent = same ? "Sama kayak di panel ✓" : `Di panel: ${String(panelName).toUpperCase()}`;
        chip.appendChild(st);
    }

    // Fungsi rekening (request langsung, tanpa UI) dipakai juga sama WD Checker di Instant Transaction
    CS.rk = {
        fetchBanks: rkFetchMemberBankListing, parseBanks: rkParseBanks, bankValue: rkBankValueFor,
        toggle: rkToggleBankStatus, del: rkDeleteBankAccount, add: rkAddBankAccount, verify: rkVerifyAccountExists,
        options: rkFetchOptionsFromAddForm, norm: rkNormBankName, digits: rkDigits,
        fallback: { bank: RK_BANK_OPTIONS, ewallet: RK_EWALLET_OPTIONS }, max: RK_MAX_PER_METHOD,
    };
    if (!isAccountPage && !isDepositPage) return;

    const box = document.createElement("div");
    box.id = "csToolsBox";
    box.dataset.theme = "light";   // tema grafit + neon
    box.innerHTML = `
<style>${CS_BASE_CSS}${isAccountPage ? CS_ACCOUNT_CSS : CS_DEPOSIT_CSS}</style>
<div class="header">
    <div class="header-actions">
        <button class="close-btn" type="button"${isDepositPage ? "" : ` onclick="this.closest('#csToolsBox').style.display='none'"`}>${CS_ICON_CLOSE}</button>
    </div>
</div>
<div class="content">
${isAccountPage ? `
    <div class="rk-left-col">
        <div class="rk-left-row">
            <div class="panel rk-search-panel">
                <div class="panel-title">Cari member</div>
                <div class="cs-paste-box">
                    <textarea class="cs-paste-input" rows="2" placeholder="Tempel pesan staff di sini, nomor & nama kepisah sendiri"></textarea>
                    <label class="cs-auto-toggle">
                        <input type="checkbox" class="cs-auto-save" checked>
                        <span>Auto simpan &amp; nonaktifin</span>
                    </label>
                </div>
                <div class="cs-inline-row">
                    <input class="account-search" type="text" placeholder="No. rekening">
                    <input class="account-search-username" type="text" placeholder="Username">
                    <button class="btn search-btn" type="button">Cari</button>
                </div>
                <div class="status">Siap</div>
            </div>

            <div class="panel rk-rename-panel">
                <div class="panel-title">Ganti nama</div>
                <div class="cs-inline-row">
                    <input class="account-name" type="text" placeholder="Nama pemilik baru">
                    <button class="btn rename-btn" type="button">Ganti</button>
                </div>
                <div class="status">Siap</div>
                <div class="cs-paste-summary">
                    <div class="cs-paste-summary-title">Hasil baca pesan</div>
                    <div class="cs-paste-result"></div>
                </div>
            </div>
        </div>
        <div class="panel rk-add-panel">
            <div class="panel-title">
                <span>Tambah rekening</span>
                <span class="rk-owner-corner"></span>
            </div>
            <div class="rk-add-mount"><div class="rk-empty">Cari member dulu, nanti form tambah rekening nongol di sini</div></div>
        </div>
    </div>
` : `
    <div class="panel">
        <div class="panel-title">Cari member</div>
        <div class="cs-inline-row">
            <input class="user-search" type="text" placeholder="Username">
            <button class="btn search-user-btn" type="button">Cari</button>
        </div>
        <div class="status">Siap</div>
    </div>

    <div class="panel">
        <div class="panel-title">Tambah saldo</div>
        <div class="adjustment-row">
            <input type="checkbox" id="csAdjustment">
            <label for="csAdjustment">Adjustment</label>
        </div>
        <label>Nominal</label>
        <input class="cs-deposit-amount" type="text" inputmode="decimal" placeholder="Contoh: 50000 / 50.000 / 1,5jt">
        <div class="cs-amt-preview"></div>
        <label>Catatan cepat</label>
        <div class="cs-presets">
            <button type="button" data-value="WD MEMBER INVALID, KEMBALIKAN SALDO MEMBER">INVALID</button>
            <button type="button" data-value="WD GAGAL, KEMBALIKAN SALDO MEMBER">WD GAGAL</button>
            <button type="button" data-value="WD BEDA NAMA, KEMBALIKAN SALDO MEMBER">WD BEDA NAMA</button>
            <button type="button" data-value="WD MEMBER LIMIT, KEMBALIKAN SALDO MEMBER">WD LIMIT</button>
            <button type="button" data-value="WD BLM PREMIUM, KEMBALIKAN SALDO MEMBER">WD BLM PREMIUM</button>
            <button type="button" data-value="WD REFUND, KEMBALIKAN SALDO MEMBER">WD REFUND</button>
            <button type="button" data-value="TERPROSES MANUAL, KEMBALIKAN SALDO MEMBER">TERPROSES MANUAL</button>
        </div>
        <label>Alasan</label>
        <input class="cs-deposit-reason" type="text" placeholder="Tulis alasan atau pilih catatan di atas">
        <button class="btn deposit-btn" type="button">Tambah saldo</button>
        <div class="status">Siap</div>
    </div>
`}
${isAccountPage ? `
    <div class="panel rk-panel">
        <div class="panel-title">Daftar rekening</div>
        <div class="status rk-status">Siap</div>
        <div class="rk-results"></div>
    </div>
` : ``}
</div>
<div class="resize-handle"></div>
`;

    // Deposit: panel dibungkus backdrop (popup), disembunyiin sampai tombol "Satuan" diklik
    let csModalBack = null;
    if (isDepositPage) {
        csModalBack = document.createElement("div");
        csModalBack.id = "csDepBack";
        csModalBack.className = "cs-hide";
        csModalBack.appendChild(box);
        document.body.appendChild(csModalBack);
    } else {
        document.body.appendChild(box);
    }

    const header = box.querySelector(".header");
    const statusBoxes = box.querySelectorAll(".status");
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    // =========================================================
    // BRAND BADGE
    // =========================================================
    (function csMountHeaderBrand() {
        const siteBadge = document.createElement("div");
        siteBadge.className = "cs-site-badge";
        siteBadge.innerHTML = '<span class="cs-site-dot"></span><span class="cs-site-label"></span>';
        if (csModalBack) {
            // Popup satuan: judul di kiri, nama site di kanan (sama kayak popup Bulk)
            siteBadge.querySelector(".cs-site-label").textContent = "Satuan add saldo";
            const tag = document.createElement("span");
            tag.className = "cs-site-tag";
            tag.textContent = RK_SITE.toUpperCase();
            const actions = header.querySelector(".header-actions");
            actions.insertBefore(tag, actions.firstChild);
            // Logo brand website di tengah header (sama kayak popup Bulk)
            const mbrand = document.createElement("div");
            mbrand.className = "cs-brand";
            const mchip = CS.brandChip("cs-logo-chip");
            if (mchip) mbrand.appendChild(mchip);
            header.insertBefore(mbrand, actions);
            header.insertBefore(siteBadge, header.firstChild);
            return;
        }

        siteBadge.querySelector(".cs-site-label").textContent = RK_SITE.toUpperCase();

        const brand = document.createElement("div");
        brand.className = "cs-brand";

        const pageLogo = document.querySelector(".navbar-brand img");
        const src = (pageLogo && pageLogo.src) || RK_FALLBACK_LOGO[RK_SITE];

        if (src) {
            const logoChip = document.createElement("div");
            logoChip.className = "cs-logo-chip";
            const img = document.createElement("img");
            img.src = src;
            img.alt = "";
            img.addEventListener("error", () => logoChip.remove());
            logoChip.appendChild(img);
            brand.appendChild(logoChip);
        }

        header.insertBefore(brand, header.querySelector(".header-actions"));
        header.insertBefore(siteBadge, header.firstChild);
    })();

    // =========================================================
    // POPUP SATUAN (deposit) — tombol di samping "Bulk add saldo"
    // =========================================================
    if (csModalBack) {
        const closeModal = () => csModalBack.classList.add("cs-hide");
        const openModal = () => {
            csModalBack.classList.remove("cs-hide");
            const u = box.querySelector(".user-search");
            if (u) setTimeout(() => u.focus(), 30);
        };
        box.querySelector(".close-btn").addEventListener("click", closeModal);
        csModalBack.addEventListener("mousedown", (e) => { if (e.target === csModalBack) closeModal(); }); // klik area gelap = tutup
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && !csModalBack.classList.contains("cs-hide")) closeModal();
        });

        const launch = document.createElement("button");
        launch.type = "button";
        launch.className = "bs-launch bs-add bs-satuan";
        launch.innerHTML = '<span class="bd"></span>Satuan add saldo';
        launch.addEventListener("click", openModal);
        const titleEl = document.querySelector("h5.text-themecolor");
        if (titleEl) {
            titleEl.appendChild(launch);
        } else {
            launch.style.cssText = "position:fixed;right:22px;bottom:22px;z-index:999996;margin:0";
            document.body.appendChild(launch);
        }
    }
    function setStatus(msg, type = "success", index = 0) {
        const statusBox = statusBoxes[index];
        if (statusBox) {
            statusBox.textContent = msg;
            statusBox.className = "status";
            if (type) statusBox.classList.add(type);
        }
    }

    // Dragging — tombol di header dikecualiin
    header.addEventListener("mousedown", function (e) {
        if (csModalBack) return;
        if (e.target.closest(".close-btn")) return;
        dragging = true;
        const rect = box.getBoundingClientRect();
        offsetX = e.clientX - rect.left;
        offsetY = e.clientY - rect.top;
        document.body.style.userSelect = "none";
    });

    document.addEventListener("mousemove", function (e) {
        if (!dragging) return;
        const x = Math.max(0, Math.min(e.clientX - offsetX, window.innerWidth - box.offsetWidth));
        const y = Math.max(0, Math.min(e.clientY - offsetY, window.innerHeight - box.offsetHeight));
        box.style.right = "auto";
        box.style.bottom = "auto";
        box.style.left = x + "px";
        box.style.top = y + "px";
    });

    document.addEventListener("mouseup", function () {
        dragging = false;
        document.body.style.userSelect = "";
    });

    // =========================================================
    // RESIZING — dibuang (tombol resize gak keliatan & jarang kepakai)
    // =========================================================
    const resizeHandle = box.querySelector(".resize-handle");
    if (resizeHandle) resizeHandle.remove();

    // =========================================================
    // ACCOUNT PAGE
    // =========================================================
    if (isAccountPage) {
        const searchInput = box.querySelector(".account-search");
        const searchUsernameInput = box.querySelector(".account-search-username");
        const nameInput = box.querySelector(".account-name");
        const searchBtn = box.querySelector(".search-btn");
        const renameBtn = box.querySelector(".rename-btn");

        // Auto-kapital saat ngetik
        nameInput.addEventListener("input", function () {
            const pos = this.selectionStart;
            this.value = this.value.toUpperCase();
            this.setSelectionRange(pos, pos);
        });
        const statusBoxArr = Array.from(statusBoxes);
        const searchStatus = statusBoxArr[0];
        const renameStatus = statusBoxArr[1];
        let isProcessing = false;

        function setRenameStatus(msg, type) {
            if (!renameStatus) return;
            renameStatus.textContent = msg;
            renameStatus.className = "status" + (type ? " " + type : "");
        }

        searchBtn.addEventListener("click", async function () {
            const value = searchInput.value.trim();
            const usernameValue = searchUsernameInput ? searchUsernameInput.value.trim() : "";

            if (!value && !usernameValue) {
                if (searchStatus) {
                    searchStatus.textContent = "Isi nomor rekening atau username dulu";
                    searchStatus.className = "status error";
                }
                return;
            }
            if (searchStatus) {
                searchStatus.textContent = "Lagi nyari...";
                searchStatus.className = "status loading";
            }
            searchBtn.disabled = true;

            try {
                const realAccInput = document.querySelector("#user_account_number");
                const realUsernameInput = document.querySelector("#user_name");
                const realSelect = document.querySelector('#test, select[name="form_select"]');
                const realBtn = document.querySelector("#agent_search");

                if (value) {
                    if (realSelect) {
                        realSelect.value = "user_account_number";
                        realSelect.dispatchEvent(new Event("change", { bubbles: true }));
                    }
                    if (realAccInput) setValue(realAccInput, value);
                    if (realBtn) clickElement(realBtn);
                } else if (usernameValue) {
                    if (realSelect) {
                        realSelect.value = "user_name";
                        realSelect.dispatchEvent(new Event("change", { bubbles: true }));
                    }
                    if (realUsernameInput) setValue(realUsernameInput, usernameValue);
                    if (realBtn) clickElement(realBtn);
                }

                if (value) {
                    rekeningChecker.search(value, "rekening");
                } else if (usernameValue) {
                    rekeningChecker.search(usernameValue, "username");
                }

                if (searchStatus) {
                    searchStatus.textContent = "Pencarian jalan";
                    searchStatus.className = "status success";
                }
            } catch (e) {
                if (searchStatus) {
                    searchStatus.textContent = "Gagal: " + e.message;
                    searchStatus.className = "status error";
                }
            } finally {
                searchBtn.disabled = false;
            }
        });

        searchInput.addEventListener("keydown", function (e) {
            if (e.key === "Enter") searchBtn.click();
        });
        if (searchUsernameInput) {
            searchUsernameInput.addEventListener("keydown", function (e) {
                if (e.key === "Enter") searchBtn.click();
            });
        }

        // ---- Disambung ke WD Checker (tab Rekening Member / tombol CS Tools di panel Detail) ----
        // ?wdc_embed=1 : halaman ini dibuka di dalam WD Checker -> yang kelihatan cuma panel CS Tools
        // pesan {wdcCari, tipe} dari WD Checker (cuma dari halaman induknya) -> langsung cari member
        (function wdcSambungan() {
            const q = new URLSearchParams(location.search);
            const cari = (v, tipe) => {
                const rek = tipe === "rekening";
                searchInput.value = rek ? v : (searchUsernameInput ? "" : v);
                if (searchUsernameInput) searchUsernameInput.value = rek ? "" : v;
                searchBtn.click();
            };
            if (q.has("wdc_embed") && window.top !== window.self) {
                const st = document.createElement("style");
                st.textContent = `html,body{overflow:hidden!important;background:#03060f!important}
body>*:not(#csToolsBox):not(#rkToastContainer):not([class*="toast" i]):not([class*="swal" i]){visibility:hidden!important}
#csToolsBox{position:fixed!important;inset:0!important;left:0!important;top:0!important;right:0!important;bottom:0!important;width:auto!important;height:auto!important;max-width:none!important;max-height:none!important;border-radius:0!important;display:flex!important}
#csToolsBox .close-btn{display:none!important}`;
                document.head.appendChild(st);
                window.addEventListener("message", (e) => {
                    const d = e.data;
                    if (e.source !== window.parent || !d || typeof d.wdcCari !== "string" || !d.id) return;
                    try { e.source.postMessage({ wdcAck: d.id }, e.origin); } catch (err) { CS.log(err); }
                    if (wdcSambungan.terakhir === d.id) return;
                    wdcSambungan.terakhir = d.id;
                    cari(d.wdcCari, d.tipe);
                });
            }
        })();

        // ---- Kotak tempel pesan staff ----
        const pasteInput = box.querySelector(".cs-paste-input");
        const pasteResult = box.querySelector(".cs-paste-result");

        function csStepPick(i) {
            if (!csMulti || !csMulti.steps[i]) return;
            csMulti.active = i;
            csMulti.steps[i].opened = true;
            csApplyParsed(true);   // jalan kayak pesan biasa (auto simpan ikut kalau nyala)
        }

        // Belum milih: tampilin daftar permintaan
        function csRenderMultiPicker(autoSearch) {
            const esc = rkEscapeHtml;
            csPendingIntent = null; csPendingStatusOps = null; csPendingDeactivate = null; csPendingDeactivateBank = null;
            csPendingOldDelete = false; csReplaceSaved = false; csPendingName = null; csAddDraft = null; csAutoDeactArmed = null;
            csLastParsed = null;
            // Member-nya dicari dari baris konteks (nomor pertama), biar daftar rekening udah kebuka
            const first = csParseStaffMessage(csMulti.steps[0].text);
            if (first.searchNo) { searchInput.value = first.searchNo; if (searchUsernameInput) searchUsernameInput.value = ""; }

            const cards = csMulti.steps.map((st, i) => `
                <button type="button" class="cs-chip-btn cs-pick cs-pick-${st.act === "replace" ? "replace" : st.act === "fix" ? "fix" : "add"}${st.opened ? " cs-step-opened" : ""}" data-step="${i}">
                    <span class="cs-pick-ic cs-step-no">${i + 1}</span>
                    <span class="cs-pick-tx">
                        <span class="cs-pick-t">${esc(st.verb)} ${st.bank ? csRdBank(st.bank) : ""}</span>
                        <span class="cs-pick-s">${esc(st.no || st.line)}</span>
                    </span>
                    <span class="cs-pick-go">${st.opened ? "✓" : "›"}</span>
                </button>`).join("");
            pasteResult.innerHTML = `
                <div class="cs-pick-q"><span class="cs-pick-q-ic">${CS_RD_IC.find}</span><span>Ada ${csMulti.steps.length} permintaan, kerjain satu-satu:</span></div>
                ${first.searchNo ? `<div class="cs-rd">${csRdRow("find", "Cari", first.searchBank, first.searchNo)}</div>` : ""}
                ${cards}
                <button type="button" class="cs-paste-clear">Bersihin</button>`;
            pasteResult.querySelectorAll("[data-step]").forEach((b) => { b.onclick = () => csStepPick(+b.dataset.step); });
            pasteResult.querySelector(".cs-paste-clear").onclick = () => {
                csMulti = null; csLastParsed = null;
                pasteInput.value = ""; pasteResult.innerHTML = ""; pasteInput.focus();
            };
            if (autoSearch && first.searchNo) searchBtn.click();
        }

        // Udah milih: bar kecil di atas buat pindah ke permintaan lain
        function csInjectMultiBar() {
            if (!csMulti || csMulti.active < 0) return;
            const esc = rkEscapeHtml;
            const tabs = csMulti.steps.map((st, i) => `
                <button type="button" class="cs-step-tab${i === csMulti.active ? " on" : ""}${st.opened ? " opened" : ""}" data-step="${i}">
                    <b>${i + 1}</b>${esc(st.verb)}${st.bank ? " " + esc(st.bank) : ""}${st.opened && i !== csMulti.active ? " ✓" : ""}
                </button>`).join("");
            pasteResult.insertAdjacentHTML("afterbegin", `
                <div class="cs-steps">
                    <div class="cs-steps-top"><span>Permintaan ${csMulti.active + 1} dari ${csMulti.steps.length}</span>
                        <button type="button" class="cs-steps-all">Lihat semua</button></div>
                    <div class="cs-steps-tabs">${tabs}</div>
                </div>`);
            pasteResult.querySelectorAll(".cs-step-tab").forEach((b) => { b.onclick = () => { if (+b.dataset.step !== csMulti.active) csStepPick(+b.dataset.step); }; });
            pasteResult.querySelector(".cs-steps-all").onclick = () => { csMulti.active = -1; csApplyParsed(false); };
        }

        function csApplyParsed(autoSearch) {
            const rawFull = pasteInput.value;
            if (!rawFull.trim()) { pasteResult.innerHTML = ""; csPendingIntent = null; csPendingStatusOps = null; csMulti = null; return; }
            const esc = rkEscapeHtml;

            // --- "tambah ... dan perbaiki NAMA ..." -> frasa ganti nama dibuang, nama diganti otomatis ---
            const renamed = csExtractRename(rawFull);
            csWantRename = !!renamed;
            // ShopeePay ditulis macem-macem ("shopee pay", "shope", "spay") -> disatuin jadi SHOPEEPAY
            // sekali di sini, jadi pemisah multi-permintaan & parser lain semuanya baca versi yang sama.
            const src = csNormShopee(renamed || rawFull);

            // --- Beberapa permintaan dalam 1 pesan? Pilih dulu mau dikerjain yang mana ---
            let rawMsg = src;
            const steps = csSplitRequests(src);
            if (steps) {
                if (!csMulti || csMulti.key !== rawFull) csMulti = { key: rawFull, steps, active: -1 };
                if (csMulti.active < 0) { csRenderMultiPicker(autoSearch); return; }
                rawMsg = csMulti.steps[csMulti.active].text;
            } else {
                csMulti = null;
            }

            // --- Cek dulu: pesan cuma aktif/inactive/tutup buat satu member? ---
            const so = csParseStatusOps(rawMsg);
            csLastParsed = null;
            if (so.isStatusOps) {
                csPendingIntent = null;
                csPendingDeactivate = null;
                csPendingDeactivateBank = null;
                csPendingOldDelete = false;
                csReplaceSaved = false;
                csPendingName = null;
                csAddDraft = null;
                csAutoDeactArmed = null;
                csPendingStatusOps = so.ops;

                searchInput.value = so.searchNo;
                if (searchUsernameInput) searchUsernameInput.value = "";

                const rows = [csRdRow("find", "Cari", "", so.searchNo), `<div class="cs-rd-sep"></div>`];
                so.ops.forEach((op) => {
                    const no = op.bankOnly ? "" : op.no;   // bankOnly: nomor cuma buat nyari member
                    if (op.active === null) rows.push(csRdRow("off", "Gak jelas, cek manual", op.bank, no));
                    else rows.push(op.active ? csRdRow("on", "Aktifin", op.bank, no) : csRdRow("off", "Nonaktifin", op.bank, no));
                });
                const chips = [`<div class="cs-rd">${rows.join("")}</div>`];
                if (so.ops.some((op) => op.active === null)) {
                    chips.push(`<div class="cs-rd-warn">Ada perintah aktif & nonaktif sekaligus di nomor yang sama. Yang itu gak diproses otomatis.</div>`);
                }
                chips.push(`<button type="button" class="cs-paste-clear">Bersihin</button>`);
                pasteResult.innerHTML = chips.join("");
                csInjectMultiBar();
                pasteResult.querySelector(".cs-paste-clear").onclick = () => {
                    csMulti = null;
                    pasteInput.value = ""; pasteResult.innerHTML = "";
                    csPendingStatusOps = null; pasteInput.focus();
                };
                if (autoSearch) searchBtn.click();
                return;
            }
            csPendingStatusOps = null;

            const p = csParseStaffMessage(rawMsg);

            if (p.searchNo) {
                searchInput.value = p.searchNo;
                if (searchUsernameInput) searchUsernameInput.value = "";
            }
            if (p.name) nameInput.value = p.name;

            const makeIntent = (action) => ({
                action, searchNo: p.searchNo, searchBank: p.searchBank, newNo: p.newNo, newBank: p.newBank, newIsEwallet: p.newIsEwallet, sameNo: p.sameNo,
            });
            csPendingIntent = ["add", "replace", "fix"].includes(p.action) && p.newNo ? makeIntent(p.action) : null;
            csPendingDeactivate = null;
            csPendingDeactivateBank = null;
            csPendingOldDelete = false;
            csReplaceSaved = false;
            csPendingName = p.name || null;
            csAddDraft = null;
            csAutoDeactArmed = null;

            const bankTag = (b) => b ? `<small>${esc(b)}</small> ` : "";
            const chips = [];

            // --- Kartu ringkas ---
            const rows = [];
            if (p.searchNo) rows.push(csRdRow("find", "Cari", p.searchBank, p.searchNo));
            else rows.push(`<div class="cs-rd-warn">Nomor rekening lama gak ada, cari member-nya manual</div>`);

            const act = [];
            if (p.action === "add") act.push(csRdRow("add", "Tambah", p.newBank, p.newNo));
            if (p.action === "replace") {
                act.push(csRdRow("replace", "Ganti", p.newBank, p.newNo));
                act.push(csRdRow("old", "nonaktif", p.searchBank || (p.newNo === p.searchNo ? "bank lain" : ""), p.searchNo, "cs-rd-oldrow"));
            }
            if (p.action === "fix") {
                act.push(p.newNo === p.searchNo
                    ? csRdRow("fix", "Ganti bank", p.newBank, "")
                    : csRdRow("fix", "Perbaiki", p.newBank, p.newNo));
            }
            if (p.action === "rename") act.push(`<div class="cs-rd-row cs-name-chip">${`<span class="cs-rd-badge cs-rd-name">${CS_RD_IC.name}Ganti nama</span>`}<span class="cs-rd-val"><b>${esc(p.name)}</b></span></div>`);
            if (act.length) rows.push(`<div class="cs-rd-sep"></div>`, ...act);

            // Nama dari pesan (dicocokin ke panel sama csUpdateNameChip)
            if (p.name && p.action !== "rename") {
                rows.push(csWantRename
                    ? `<div class="cs-rd-row cs-name-chip"><span class="cs-rd-badge cs-rd-name">${CS_RD_IC.name}Ganti nama</span><span class="cs-rd-val"><b>${esc(p.name)}</b></span></div>`
                    : `<div class="cs-rd-row cs-rd-namerow cs-name-chip"><span class="cs-rd-lbl">Nama</span><span class="cs-rd-val"><b>${esc(p.name)}</b></span></div>`);
            }
            chips.push(`<div class="cs-rd">${rows.join("")}</div>`);

            // Info kecil di bawah kartu: web, typo yang dibenerin, catatan parser
            const meta = [];
            if (p.site) meta.push(`<span class="cs-rd-tag">Web <b>${esc(p.site)}</b></span>`);
            csLastTypoFixes.forEach((f) => meta.push(`<span class="cs-rd-tag">"${esc(f.from)}" dibaca ${esc(f.to.toLowerCase())}</span>`));
            if (meta.length) chips.push(`<div class="cs-rd-meta">${meta.join("")}</div>`);
            if (p.note) chips.push(`<div class="cs-rd-warn">${esc(p.note)}</div>`);

            if (p.action === "unknown") {
                // Kartu pilihan. Keterangan kecilnya umum dulu; begitu rekening member kebaca,
                // diganti jadi spesifik (csRefreshChooser): "SEABANK ••5177 dinonaktifin, DANA ••2127 masuk"
                const ic = {
                    add: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
                    replace: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
                    fix: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
                    ask: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.4M12 17h.01"/></svg>',
                };
                const card = (act, title, sub) => `
                    <button type="button" class="cs-chip-btn cs-pick cs-pick-${act}" data-act="${act}">
                        <span class="cs-pick-ic">${ic[act]}</span>
                        <span class="cs-pick-tx"><span class="cs-pick-t">${title}</span><span class="cs-pick-s">${sub}</span></span>
                        <span class="cs-pick-ok">✓</span>
                    </button>`;
                chips.push(`<div class="cs-pick-q"><span class="cs-pick-q-ic">${ic.ask}</span><span>${bankTag(p.newBank)}<b>${esc(p.newNo)}</b> mau diapain?</span></div>`);
                chips.push(card("add", "Tambah rekening", "Nomor baru masuk, rekening lama tetap"));
                chips.push(card("replace", "Ganti rekening", "Rekening lama dinonaktifin, nomor baru masuk"));
                chips.push(card("fix", "Perbaiki nomor lama", "Buat nomor yang salah ketik dikit"));
            }
            chips.push(`<button type="button" class="cs-paste-clear">Bersihin</button>`);
            pasteResult.innerHTML = chips.join("");
            csInjectMultiBar();

            csLastParsed = p.action === "unknown" ? p : null;
            pasteResult.querySelectorAll(".cs-chip-btn").forEach((btn) => {
                btn.onclick = () => {
                    if (btn.disabled) return;
                    csPendingIntent = makeIntent(btn.dataset.act);
                    pasteResult.querySelectorAll(".cs-chip-btn").forEach((b) => b.classList.toggle("cs-intent-target", b === btn));
                    searchBtn.click();
                };
            });
            pasteResult.querySelector(".cs-paste-clear").onclick = () => {
                csLastParsed = null;
                csMulti = null;
                csWantRename = false;
                pasteInput.value = "";
                pasteResult.innerHTML = "";
                csPendingIntent = null;
                csPendingStatusOps = null;
                csPendingDeactivate = null;
                csPendingDeactivateBank = null;
                csPendingOldDelete = false;
                csReplaceSaved = false;
                csPendingName = null;
                csAddDraft = null;
                csAutoDeactArmed = null;
                pasteInput.focus();
            };
            if (autoSearch && p.searchNo) searchBtn.click();
        }

        // Paste = langsung dipisah + dicari
        pasteInput.addEventListener("paste", () => setTimeout(() => csApplyParsed(true), 0));
        // Ngetik manual = dipisah aja, belum dicari
        let csPasteTimer = null;
        pasteInput.addEventListener("input", (e) => {
            if (e.inputType === "insertFromPaste") return;
            clearTimeout(csPasteTimer);
            csPasteTimer = setTimeout(() => csApplyParsed(false), 350);
        });
        // Enter = cari, Shift+Enter = baris baru
        pasteInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                csApplyParsed(true);
            }
        });

        // Ganti nama: CUMA di baris member yang lagi "Dipilih" di kartu rekening.
        // Barisnya dicari lewat id uname_<playerId>, jadi gak bakal nyasar ke member lain.
        // Hasil: { ok, confirmed, message }
        //
        // FIX 2026.10.17:
        //  - Nunggu tabel panel selesai reload dulu (baris harus "diam" ~0,8 detik) sebelum klik edit.
        //    Dulu edit diklik pas tabel masih reload habis Cari -> panel balikin "Request failed".
        //  - Nama udah sama -> gak kirim apa-apa.
        //  - Notif error panel ("Request failed" dll) kebaca -> dicoba ulang 1x, kalau masih gagal = Gagal.
        //  - Nama di kartu / pojok "Pemilik" cuma diganti kalau namanya BENERAN berubah di tabel.
        async function csRenameSelected(newName) {
            newName = String(newName || "").trim().toUpperCase();
            if (!newName) {
                setRenameStatus("Isi nama barunya dulu", "error");
                return { ok: false, message: "nama baru kosong" };
            }
            if (isProcessing) return { ok: false, message: "ganti nama lagi jalan" };

            isProcessing = true;
            renameBtn.disabled = true;
            nameInput.value = newName;

            setRenameStatus("Lagi diproses...", "loading");

            const norm = (t) => String(t || "").toUpperCase().replace(/\s+/g, " ").trim();
            const pid = rekeningChecker.selectedId();

            // Tunggu baris member ada DAN elemennya gak ganti-ganti (tabel udah selesai reload)
            async function waitStableRow() {
                let last = null, since = 0;
                for (let i = 0; i < 60; i++) {
                    const el = document.getElementById("uname_" + pid);
                    if (el && el === last && el.isConnected) {
                        if (Date.now() - since >= 800) return el.closest("tr");
                    } else {
                        last = el;
                        since = Date.now();
                    }
                    await sleep(150);
                }
                return last && last.isConnected ? last.closest("tr") : null;
            }

            // Notif error bawaan panel (bukan toast CS Tools)
            const ERR_SEL = '.jq-toast-single, .toast, .toast-error, .iziToast, .noty_bar, .alert-danger, [class*="toast"], [class*="notif"]';
            const errNodes = () => Array.from(document.querySelectorAll(ERR_SEL))
                .filter((n) => !n.closest("#csToolsBox, #csToastHost"));
            function newPanelError(before) {
                for (const n of errNodes()) {
                    if (before.has(n)) continue;
                    const t = (n.textContent || "").replace(/\s+/g, " ").trim();
                    if (/request failed|failed|error|gagal/i.test(t)) return t.slice(0, 80);
                }
                return "";
            }

            async function attempt() {
                const row = await waitStableRow();
                if (!row) throw new Error("member yang dipilih gak ada di tabel panel, klik Cari lagi");

                const disp0 = document.getElementById("firstname_" + pid + "_display");
                if (disp0 && norm(disp0.textContent) === norm(newName)) return { same: true, confirmed: true, panelErr: "" };

                const before = new Set(errNodes());

                // Kalau barisnya masih kebuka mode edit (sisa percobaan sebelumnya), jangan klik edit lagi
                let nameField = row.querySelector('input[id^="firstname_"], input[name*="firstname"]');
                if (!nameField || nameField.offsetParent === null) {
                    const editBtn = row.querySelector('a[onclick*="edit_button"], a[data-action="edit"], button[title*="Edit"]');
                    if (!editBtn) throw new Error("tombol edit di baris member gak ketemu");
                    clickElement(editBtn);
                    nameField = await csWaitIn(row, 'input[id^="firstname_"], input[name*="firstname"]', 30)
                        || await waitFor(['#firstname_' + pid, 'input[id^="firstname_' + pid + '"]'], 10);
                }
                if (!nameField) throw new Error("kolom nama gak ketemu");
                setValue(nameField, newName);
                await sleep(150);

                const submitBtn = await csWaitIn(row, 'a[onclick*="submit_button"], a[data-action="submit"]', 20)
                    || await waitFor(['a[onclick*="submit_button"]', 'a[data-action="submit"]'], 10);
                if (!submitBtn) throw new Error("tombol simpan gak ketemu");
                clickElement(submitBtn);

                // Popup alasan (kalau panelnya pakai)
                const reasonInput = await waitFor(["#reason"], 20, 100);
                if (reasonInput) {
                    setValue(reasonInput, "DONE");
                    await sleep(100);
                    const confirmBtn = await waitFor([".swal2-confirm"], 10, 100);
                    if (!confirmBtn) throw new Error("tombol OK di popup alasan gak ketemu, cek manual");
                    clickElement(confirmBtn);
                }

                // Tunggu nama berubah di tabel, atau panel ngeluarin error
                let confirmed = false, panelErr = "";
                for (let i = 0; i < 30; i++) {
                    await sleep(150);
                    const disp = document.getElementById("firstname_" + pid + "_display");
                    if (disp && norm(disp.textContent) === norm(newName)) { confirmed = true; break; }
                    panelErr = newPanelError(before);
                    if (panelErr) break;
                }
                return { same: false, confirmed, panelErr };
            }

            try {
                if (!pid) throw new Error("pilih member dulu (tombol Pilih di kartu rekening)");

                let r = await attempt();
                if (!r.confirmed && r.panelErr) {
                    // Biasanya karena tabel lagi reload pas diedit. Tunggu bentar, coba sekali lagi.
                    setRenameStatus("Ditolak panel, coba sekali lagi...", "loading");
                    await sleep(1500);
                    r = await attempt();
                }

                if (r.same) {
                    setRenameStatus("Nama udah sama, gak perlu diganti", "success");
                } else if (r.confirmed) {
                    setRenameStatus("Nama udah diganti", "success");
                } else if (r.panelErr) {
                    setRenameStatus("Gagal: panel nolak ganti nama (" + r.panelErr + "). Cek manual ya", "error");
                    return { ok: false, message: "panel nolak ganti nama" };
                } else {
                    setRenameStatus("Udah dikirim, tapi belum kelihatan berubah di tabel. Cek manual ya", "warn");
                }

                // Nama di kartu & pojok "Pemilik" cuma diganti kalau udah kebukti berubah
                if (r.confirmed) {
                    box.querySelectorAll(`.rk-bank-container[data-player-id="${CSS.escape(String(pid))}"]`).forEach((c) => {
                        c.dataset.accName = newName;
                    });
                    const ownerCorner = box.querySelector(".rk-owner-corner");
                    if (ownerCorner) ownerCorner.innerHTML = `Pemilik <b>${rkEscapeHtml(newName)}</b>`;
                    csUpdateNameChip(newName);
                }
                return { ok: true, confirmed: r.confirmed };
            } catch (e) {
                setRenameStatus("Gagal: " + e.message, "error");
                return { ok: false, message: e.message };
            } finally {
                renameBtn.disabled = false;
                isProcessing = false;
            }
        }
        csRenameFn = csRenameSelected;

        renameBtn.addEventListener("click", () => csRenameSelected(nameInput.value));
    }

    // =========================================================
    // DEPOSIT PAGE
    // =========================================================
    if (isDepositPage) {
        const userSearchInput = box.querySelector(".user-search");
        const adjustmentCheck = box.querySelector("#csAdjustment");
        const amountInput = box.querySelector(".cs-deposit-amount");
        const amountPreview = box.querySelector(".cs-amt-preview");
        const reasonInput = box.querySelector(".cs-deposit-reason");
        const searchUserBtn = box.querySelector(".search-user-btn");
        const depositBtn = box.querySelector(".deposit-btn");
        const presetBtns = box.querySelectorAll(".cs-presets button");
        const statusBoxArr = Array.from(statusBoxes);
        const searchStatus = statusBoxArr[0];
        const depositStatus = statusBoxArr[1];
        let isProcessing = false;
        const rupiah = (n) => Number(n).toLocaleString("id-ID");

        function setBoxStatus(el, msg, type) {
            if (!el) return;
            el.textContent = msg;
            el.className = "status" + (type ? " " + type : "");
        }

        adjustmentCheck.checked = true;

        // Preview nominal: biar kelihatan angka yang beneran bakal dikirim (cegah salah 100x lipat)
        function paintAmountPreview() {
            const raw = amountInput.value.trim();
            amountPreview.className = "cs-amt-preview";
            if (!raw) { amountPreview.innerHTML = ""; return; }
            const n = CS.parseAmount(raw);
            if (!n) {
                amountPreview.classList.add("bad");
                amountPreview.textContent = "Nominal gak kebaca";
                return;
            }
            if (n >= CS.BIG_AMOUNT) amountPreview.classList.add("big");
            amountPreview.innerHTML = `Dikirim: <b>Rp ${rupiah(n)}</b>${n >= CS.BIG_AMOUNT ? " · nominal gede, cek lagi" : ""}`;
        }
        amountInput.addEventListener("input", paintAmountPreview);

        // Catatan cepat: klik pill = isi alasan. Pill nyala kalau alasannya persis sama.
        presetBtns.forEach(function (btn) {
            btn.addEventListener("click", function () {
                setValue(reasonInput, btn.dataset.value);
            });
        });
        reasonInput.addEventListener("input", function () {
            const v = reasonInput.value.trim();
            presetBtns.forEach((b) => b.classList.toggle("on", b.dataset.value === v));
        });

        searchUserBtn.addEventListener("click", async function () {
            const username = userSearchInput.value.trim();
            if (!username) {
                setBoxStatus(searchStatus, "Isi username dulu", "error");
                return;
            }
            setBoxStatus(searchStatus, "Lagi nyari...", "loading");
            searchUserBtn.disabled = true;

            try {
                const memberOption = await waitFor(["#member_option", 'select[name="member_option"]']);
                const playerInput = await waitFor(["#player_id", 'input[name="player_id"]']);

                if (!memberOption || !playerInput) throw new Error("kolom pencarian gak ketemu");

                memberOption.value = "user_name";
                memberOption.dispatchEvent(new Event("change", { bubbles: true }));
                setValue(playerInput, username);

                const searchBtn = document.querySelector("#agent_search");
                if (searchBtn) clickElement(searchBtn);

                rekeningChecker.search(username, "username");

                setBoxStatus(searchStatus, "Member: " + username, "success");
                amountInput.focus();
            } catch (e) {
                setBoxStatus(searchStatus, "Gagal: " + e.message, "error");
            } finally {
                searchUserBtn.disabled = false;
            }
        });

        userSearchInput.addEventListener("keydown", function (e) {
            if (e.key === "Enter") searchUserBtn.click();
        });

        depositBtn.addEventListener("click", async function () {
            if (isProcessing) return;

            // Pakai parser nominal yang sama kayak Bulk: "50.000,00" = 50.000 (bukan 5.000.000)
            const amt = CS.parseAmount(amountInput.value);
            const reason = reasonInput.value.trim();

            if (!amt) {
                setBoxStatus(depositStatus, amountInput.value.trim() ? "Nominal gak kebaca, cek lagi" : "Isi nominal dulu", "error");
                return;
            }
            if (!reason) {
                setBoxStatus(depositStatus, "Isi alasan dulu", "error");
                return;
            }

            const playerIdInput = document.querySelector("#player_id");
            const username = ((playerIdInput && playerIdInput.value) || userSearchInput.value || "").trim();
            if (!username) {
                setBoxStatus(depositStatus, "Cari username dulu", "error");
                return;
            }
            const saldo = CS.saldo;
            if (!saldo) {
                setBoxStatus(depositStatus, "Modul saldo belum siap, refresh halaman dulu", "error");
                return;
            }
            if (amt >= CS.BIG_AMOUNT && !confirm(`Nominal Rp ${rupiah(amt)} buat ${username}.\n\nYakin lanjut?`)) return;

            // Tombol tetap mati sampai SEMUA langkah selesai (bukan cuma 2 detik kayak dulu),
            // jadi klik dobel gak bisa bikin deposit dobel.
            isProcessing = true;
            depositBtn.disabled = true;

            try {
                setBoxStatus(depositStatus, "Cek member...", "loading");
                const m = await saldo.resolveMember(username, "user_name");
                if (!m.ok) throw new Error(m.message || "member gak ketemu");

                // Foto daftar Instant SEBELUM submit: transaksi lama (username + nominal sama)
                // gak bakal ikut ke-confirm.
                setBoxStatus(depositStatus, "Ambil daftar Instant...", "loading");
                const snap = await saldo.snapshotInstant("add");
                if (!snap) throw new Error("gagal ambil daftar Instant Transaction (sesi habis?). Belum ada saldo yang dikirim, coba lagi");

                setBoxStatus(depositStatus, "Kirim deposit " + m.username + "...", "loading");
                const item = { username: m.username, amount: amt, status: "wait", note: "" };
                const r = await saldo.submitDepositGroup([m.id], amt, reason);
                if (!r.ok) {
                    if (!r.uncertain) throw new Error("gagal submit: " + (r.message || "tanpa pesan dari server"));
                    // Koneksi putus: belum tentu gagal. Cek dulu ke Instant sebelum nyuruh submit ulang.
                    setBoxStatus(depositStatus, "Koneksi putus, ngecek deposit udah masuk atau belum...", "loading");
                    const found = await saldo.verifySubmitted([item], "add", snap);
                    if (!found.length) throw new Error("koneksi putus & deposit GAK ADA di Instant — aman buat submit ulang");
                }

                setBoxStatus(depositStatus, "Terkirim, lagi confirm...", "loading");
                await sleep(1000);
                await saldo.confirmBackground([item], "add", null, snap);
                if (item.status === "ok") {
                    setBoxStatus(depositStatus, "Beres: " + m.username + " +" + rupiah(amt) + " udah ke-confirm", "success");
                    amountInput.value = "";
                    paintAmountPreview();
                } else {
                    setBoxStatus(depositStatus, "Deposit MASUK tapi belum ke-confirm: " + (item.note || "cek manual") + ". Jangan submit ulang, confirm manual di Instant", "error");
                }
            } catch (e) {
                setBoxStatus(depositStatus, "Gagal: " + e.message, "error");
            } finally {
                depositBtn.disabled = false;
                isProcessing = false;
            }
        });

        reasonInput.addEventListener("keydown", function (e) {
            if (e.key === "Enter") depositBtn.click();
        });
    }

    // =========================================================
    // REKENING CHECKER PANEL
    // =========================================================
    const rekeningChecker = (function initRekeningChecker() {
        const rkPanel = box.querySelector(".rk-panel");
        if (!rkPanel) return { search: async () => {}, selectedId: () => null };

        const rkStatus = rkPanel.querySelector(".rk-status");
        const rkResults = rkPanel.querySelector(".rk-results");
        const rkAddMount = box.querySelector(".rk-add-mount");

        // Berapa kartu yang daftar rekeningnya langsung diambil. Sisanya pakai tombol "Lihat rekening".
        const RK_AUTOLOAD_CARDS = 5;
        // Berapa member lain yang dicek waktu ngecek nomor dobel.
        const RK_DUP_CHECK_LIMIT = 10;

        // Tiap pencarian dapet nomor generasi. Hasil dari pencarian lama dibuang.
        let rkGen = 0;
        // Pencarian terakhir, buat nentuin member mana yang dapet form tambah
        let rkLastQuery = { query: "", type: "", count: 0 };
        // Member yang lagi pegang form tambah
        let rkSelected = { playerId: null, exact: false, manual: false };
        // Lagi ada proses otomatis (simpan / nonaktifin), biar gak jalan dobel
        let csAutoBusy = false;

        // --- Toggle auto simpan (disimpan di browser) ---
        const autoCb = box.querySelector(".cs-auto-save");
        if (autoCb) {
            try { autoCb.checked = localStorage.getItem(CS_AUTO_KEY) !== "0"; } catch (e) { autoCb.checked = true; }
            autoCb.addEventListener("change", () => {
                try { localStorage.setItem(CS_AUTO_KEY, autoCb.checked ? "1" : "0"); } catch (e) { CS.log(e); }
                if (!autoCb.checked) csAutoDeactArmed = null;
            });
        }

        function rkSetStatus(msg, type) {
            if (!rkStatus) return;
            rkStatus.textContent = msg;
            rkStatus.className = "status rk-status";
            if (type) rkStatus.classList.add(type);
        }

        function rkIsStale(container) {
            return !container.isConnected || container.dataset.gen !== String(rkGen);
        }

        function rkResetAddMount(msg) {
            if (!rkAddMount) return;
            rkAddMount.innerHTML = `<div class="rk-empty">${rkEscapeHtml(msg)}</div>`;
            rkAddMount._csSubmit = null;
            const ownerCorner = box.querySelector(".rk-owner-corner");
            if (ownerCorner) ownerCorner.innerHTML = "";
        }

        function rkBindDigitsOnly(input) {
            input.addEventListener("input", () => {
                const v = input.value;
                const d = rkDigits(v);
                if (v !== d) input.value = d;
            });
        }

        function csNameMismatch(panelName) {
            if (!csPendingName || !panelName) return false;
            const norm = (t) => String(t || "").toUpperCase().replace(/[^A-Z]/g, "");
            return norm(panelName) !== norm(csPendingName);
        }

        async function runRkSearch(query, rkSearchType) {
            query = (query || "").trim();
            if (!query) { rkSetStatus("Isi dulu nomor rekening atau username-nya", "error"); return; }
            const gen = ++rkGen;
            rkSelected = { playerId: null, exact: false, manual: false };
            rkLastQuery = { query, type: rkSearchType, count: 0 };
            rkSetStatus("Lagi nyari...", "loading");
            rkResults.innerHTML = '<div class="rk-loading">Nyari member...</div>';
            rkResetAddMount("Lagi nyari member...");
            try {
                const html = await rkSearchMembers(query, rkSearchType);
                if (gen !== rkGen) return; // udah ada pencarian yang lebih baru
                const members = rkParseMemberResults(html);
                rkLastQuery.count = members.length;
                if (!members.length) rkResetAddMount("Member gak ketemu");
                else if (members.length > 1) rkResetAddMount(`Ada ${members.length} member. Klik "Pilih" di kartu member yang mau ditambahin rekening`);
                rkRenderResults(members, query);
                rkSetStatus(members.length ? `Ketemu ${members.length} member` : "Siap", members.length ? "success" : undefined);
            } catch (err) {
                if (gen !== rkGen) return;
                rkResults.innerHTML = "";
                rkResetAddMount("Pencarian gagal");
                rkSetStatus("Gagal: " + err.message, "error");
            }
        }

        function rkRenderResults(members, query) {
            if (!members.length) {
                rkResults.innerHTML = `<div class="rk-empty">Gak ada member dengan "${rkEscapeHtml(query)}"</div>`;
                return;
            }
            rkResults.innerHTML = "";
            members.forEach((m, i) => rkResults.appendChild(rkRenderCard(m, i < RK_AUTOLOAD_CARDS)));
        }

        function rkRenderCard(m, autoLoad) {
            const card = document.createElement("div");
            card.className = "rk-card";
            card.dataset.playerId = String(m.agentId);
            card.innerHTML = `
                <div class="rk-card-head">
                    <div class="rk-username">${rkEscapeHtml(m.username || "-")}</div>
                    <div class="rk-card-actions">
                        <span class="rk-badge ${m.status === "On" ? "on" : "off"}">${rkEscapeHtml(m.status || "-")}</span>
                        ${m.suspend && m.suspend !== "No" ? `<span class="rk-badge susp">${rkEscapeHtml(m.suspend)}</span>` : ""}
                        <button type="button" class="rk-pick-btn">Pilih</button>
                    </div>
                </div>
                <div class="rk-bank-container"></div>
            `;
            const bankContainer = card.querySelector(".rk-bank-container");
            bankContainer.dataset.accName = m.accountName || "";
            bankContainer.dataset.gen = String(rkGen);
            bankContainer.dataset.playerId = String(m.agentId);
            const loadState = { disabled: false };
            const load = () => rkLoadBanks(m.agentId, m.accountName, m.username, bankContainer, loadState);

            card.querySelector(".rk-pick-btn").addEventListener("click", () => {
                if (bankContainer._rkArgs) {
                    rkSelectMember(bankContainer, true);
                } else {
                    rkSelected = { playerId: String(m.agentId), exact: false, manual: true };
                    rkHighlightSelected();
                    load();
                }
            });

            if (autoLoad) {
                load();
            } else {
                bankContainer.innerHTML = '<button type="button" class="rk-load-btn">Lihat rekening</button>';
                bankContainer.querySelector(".rk-load-btn").addEventListener("click", load);
            }
            return card;
        }

        async function rkLoadBanks(agentId, accountName, username, container, triggerBtn) {
            triggerBtn.disabled = true;
            container.style.display = "block";
            const liveAccountName = container.dataset.accName || accountName || "";
            container.dataset.accName = liveAccountName;
            container.innerHTML = '<div class="rk-loading">Ngambil daftar rekening...</div>';
            try {
                const html = await rkFetchMemberBankListing(agentId);
                if (rkIsStale(container)) return;
                const { banks, token, discovered } = rkParseBanks(html);

                if (!discovered.bank) {
                    discovered.bank = await rkFetchOptionsFromAddForm('bank', agentId, liveAccountName);
                }
                if (!discovered.ewallet) {
                    discovered.ewallet = await rkFetchOptionsFromAddForm('ewallet', agentId, liveAccountName)
                        || rkOptionCache.ewallet;
                }
                if (!discovered.bank) discovered.bank = rkOptionCache.bank;
                if (rkIsStale(container)) return;

                rkRenderBankList(banks, token, agentId, liveAccountName, username, container, triggerBtn, discovered);
                container.dataset.loaded = "1";
            } catch (err) {
                if (rkIsStale(container)) return;
                container.innerHTML = `<div class="rk-empty">Gagal ngambil data rekening: ${rkEscapeHtml(err.message)}</div>`;
            } finally {
                triggerBtn.disabled = false;
            }
        }

        // Nentuin apakah member ini yang dapet form tambah.
        // Urutan: pilihan manual > nomor/username persis sama > satu-satunya hasil.
        function rkMaybeAutoSelect(playerId, banks, username) {
            if (rkSelected.manual) return rkSelected.playerId === playerId;
            if (rkSelected.playerId === playerId) return true;
            const q = rkLastQuery;
            const exact = q.type === "rekening"
                ? banks.some((b) => rkNumKey(b.accNo) === rkNumKey(q.query))
                : String(username || "").toLowerCase() === String(q.query || "").toLowerCase();
            if (exact && !rkSelected.exact) {
                rkSelected = { playerId, exact: true, manual: false };
                return true;
            }
            if (!rkSelected.playerId && q.count === 1) {
                rkSelected = { playerId, exact, manual: false };
                return true;
            }
            return false;
        }

        function rkHighlightSelected() {
            rkResults.querySelectorAll(".rk-card").forEach((c) => {
                const on = c.dataset.playerId === rkSelected.playerId;
                c.classList.toggle("rk-selected", on);
                const btn = c.querySelector(".rk-pick-btn");
                if (btn) btn.textContent = on ? "Dipilih" : "Pilih";
            });
        }

        function rkSelectMember(container, manual) {
            const a = container._rkArgs;
            if (!a) return;
            const pid = String(a.playerId);
            if (manual) rkSelected = { playerId: pid, exact: false, manual: true };
            rkHighlightSelected();
            const liveName = container.dataset.accName || a.accountName;
            rkMountAddForm(a.token, a.playerId, liveName, a.username, a.container, a.triggerBtn,
                a.nBank, a.nWallet, a.banks, a.effBankOptions, a.effWalletOptions, a.discovered, a.hiddenFilter);
            csApplyStatusOps(a);
            csApplyIntent(a.banks, a.wrap, a);
            csMaybeAutoDeactivate(a);
        }

        function rkRenderBankList(banks, token, playerId, accountName, username, container, triggerBtn, discovered) {
            container.innerHTML = "";
            discovered = discovered || { bank: null, ewallet: null };
            const effBankOptions = discovered.bank || RK_BANK_OPTIONS;
            const effWalletOptions = discovered.ewallet || RK_EWALLET_OPTIONS;
            const hiddenFilter = rkLoadFilter();

            const nBank = banks.filter((b) => b.method !== '7').length;
            const nWallet = banks.filter((b) => b.method === '7').length;
            container.dataset.bankCount = nBank;
            container.dataset.ewalletCount = nWallet;
            const reload = () => rkLoadBanks(playerId, container.dataset.accName || accountName, username, container, triggerBtn);

            const wrap = document.createElement("div");
            wrap.className = "rk-bank-list";
            if (!banks.length) {
                wrap.innerHTML = '<div class="rk-empty">Belum ada rekening</div>';
            }
            if (nBank >= RK_MAX_PER_METHOD || nWallet >= RK_MAX_PER_METHOD) {
                const warn = document.createElement("div");
                warn.className = "rk-warn-box";
                const penuh = [];
                if (nBank >= RK_MAX_PER_METHOD) penuh.push(`bank ${nBank}/${RK_MAX_PER_METHOD}`);
                if (nWallet >= RK_MAX_PER_METHOD) penuh.push(`e-wallet ${nWallet}/${RK_MAX_PER_METHOD}`);
                warn.textContent = `Kuota penuh (${penuh.join(', ')}). Hapus yang lama dulu sebelum nambah.`;
                wrap.appendChild(warn);
            }
            banks.forEach((bank) => {
                const nameOptions = bank.pageOptions
                    || (bank.method === '7' ? effWalletOptions : effBankOptions);

                const matched = nameOptions.find(
                    (o) => rkNormBankName(o.name) === rkNormBankName(bank.bankName)
                );
                const hideList = bank.method === '7' ? hiddenFilter.ewallet : hiddenFilter.bank;
                const shownOptions = nameOptions.filter(
                    (o) => o === matched || !hideList.includes(String(o.value))
                );
                const keepOriginal = matched
                    ? ""
                    : `<option value="${rkEscapeHtml(rkBankValueFor(bank))}" selected>${rkEscapeHtml(bank.bankName || "(gak dikenal)")} (nilai asli)</option>`;
                const optionsHtml = keepOriginal + shownOptions
                    .map((o) => `<option value="${rkEscapeHtml(o.value)}" ${matched === o ? "selected" : ""}>${rkEscapeHtml(o.name)}</option>`)
                    .join("");

                const item = document.createElement("div");
                item.className = "rk-bank-item-v2 " + (bank.active ? "rk-is-active" : "rk-is-inactive");
                item.innerHTML = `
                    <div class="rk-bank-header">
                        <div class="rk-bank-name-line" style="${rkPillStyle(bank.bankName)}">
                            <span class="rk-bank-name"><span class="rk-bank-pill">${rkEscapeHtml(bank.bankName)}</span><span class="rk-state ${bank.active ? "on" : "off"}">${bank.active ? "Active" : "Inactive"}</span></span>
                            <span class="rk-bank-accno">${rkEscapeHtml(bank.accNo)}</span>
                        </div>
                        <div class="rk-card-acts">
                            <button type="button" class="rk-toggle-btn ${bank.active ? "rk-to-off" : "rk-to-on"}">${bank.active ? "Nonaktifin" : "Aktifin"}</button>
                            <button type="button" class="rk-edit-open" aria-label="Edit">
                                <svg class="rk-ic-edit" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>
                                <svg class="rk-ic-close" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>
                    </div>
                    <div class="rk-card-edit">
                        <div class="rk-edit-row">
                            <select class="rk-edit-name" style="${rkPillStyle(bank.bankName)}">${optionsHtml}</select>
                            <input class="rk-edit-accno" placeholder="Nomor baru" inputmode="numeric">
                        </div>
                        <div class="rk-edit-foot">
                            <button type="button" class="rk-delete-btn-full">
                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>
                                Hapus permanen
                            </button>
                            <button type="button" class="rk-edit-submit">Simpan</button>
                        </div>
                    </div>
                `;
                // Rekening yang baru diotak-atik: kasih tanda + jam
                const rec = rkRecentFor(playerId, bank);
                if (rec) {
                    item.classList.add("rk-recent", "rk-recent-" + rec.a);
                    const d = new Date(rec.t);
                    const hhmm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
                    const tag = document.createElement("div");
                    tag.className = "rk-recent-tag";
                    tag.textContent = ({ add: "Baru ditambah", fix: "Baru diubah", on: "Baru diaktifin", off: "Baru dinonaktifin" }[rec.a] || "Baru diubah") + " · " + hhmm;
                    item.insertBefore(tag, item.firstChild);
                }

                // Kartu ringkas: kontrol edit baru kebuka kalau ikon pensil diklik
                const editOpenBtn = item.querySelector(".rk-edit-open");
                editOpenBtn.addEventListener("click", () => {
                    const open = item.classList.toggle("rk-open");
                    if (open) setTimeout(() => { const i = item.querySelector(".rk-edit-accno"); if (i) i.focus(); }, 0);
                });
                const accNoEl = item.querySelector(".rk-bank-accno");
                accNoEl.addEventListener("click", () => rkCopyText(bank.accNo));

                const rkEditNameEl = item.querySelector(".rk-edit-name");
                rkEditNameEl.addEventListener("change", () => {
                    const chosen = rkEditNameEl.selectedOptions[0] ? rkEditNameEl.selectedOptions[0].textContent : "";
                    rkEditNameEl.setAttribute("style", rkPillStyle(chosen));
                });

                const editBtn = item.querySelector(".rk-edit-submit");
                const editAccInput = item.querySelector(".rk-edit-accno");
                rkBindDigitsOnly(editAccInput);
                editAccInput.addEventListener("keydown", (e) => {
                    if (e.key === "Enter" && !editBtn.disabled) editBtn.click();
                });

                // Simpan perubahan kartu. Nomor baru dicek dulu ke member ini & member lain.
                async function doEdit(opts) {
                    const auto = !!(opts && opts.auto);
                    const newAccNo = rkDigits(editAccInput.value);
                    if (newAccNo && (newAccNo.length < 8 || newAccNo.length > 20)) {
                        rkToast("Nomor baru harus 8-20 digit angka", "warn");
                        return false;
                    }
                    const chosenValue = rkEditNameEl.value;
                    const chosenLabel = rkEditNameEl.selectedOptions[0] ? rkEditNameEl.selectedOptions[0].textContent : "";
                    const finalNo = newAccNo || rkDigits(bank.accNo);

                    const selfDup = banks.find((b) => b !== bank
                        && rkNumKey(b.accNo) === rkNumKey(finalNo)
                        && (String(rkBankValueFor(b)) === String(chosenValue)
                            || rkNormBankName(b.bankName) === rkNormBankName(chosenLabel)));
                    if (selfDup) {
                        rkToast(`${selfDup.bankName} ${selfDup.accNo} udah ada di member ini, gak bisa dobel`, "warn");
                        return false;
                    }

                    if (newAccNo && newAccNo !== rkDigits(bank.accNo)) {
                        editBtn.disabled = true;
                        editBtn.textContent = "Ngecek nomor...";
                        let chk = null;
                        try { chk = await csFindOtherOwners(newAccNo, playerId); } catch (e) { chk = null; }
                        editBtn.disabled = false;
                        editBtn.textContent = "Simpan";
                        if (csDupLocked(chk)) {
                            rkToast(csDupLockMsg(chk), "error");
                            return false;
                        }
                        const problem = csDupProblem(chk);
                        if (problem) {
                            if (auto) {
                                rkToast(`Auto simpan berhenti: ${problem}. Cek dulu, terus klik Simpan manual`, "warn");
                                return false;
                            }
                            if (!confirm(`${problem}.\n\nTetap simpan ${newAccNo}?`)) return false;
                        }
                    }

                    editBtn.disabled = true;
                    editBtn.textContent = "Nyimpen...";
                    const { ok, message } = await rkSubmitBankEdit(bank, {
                        bankValue: chosenValue,
                        accNo: finalNo,
                        accName: (container.dataset.accName || bank.accName || '').toUpperCase(),
                        status: bank.active ? "1" : "0",
                    }, token, playerId);
                    if (ok) {
                        // Ganti bank: server bisa jawab "sukses" tapi gak nyimpen. Cek ulang daftar rekeningnya.
                        // (null = gak bisa dicek -> dianggap sukses kayak biasa)
                        if (String(chosenValue) !== String(rkBankValueFor(bank))) {
                            const saved = await rkVerifyAccountExists(playerId, finalNo, chosenValue, chosenLabel, { mark: false });
                            if (saved === false) {
                                rkToast(`Server bilang sukses, tapi ${chosenLabel} ${finalNo} gak masuk di daftar. Bank-nya belum berubah, cek manual di panel ya`, "error");
                                reload();
                                return false;
                            }
                        }
                        rkToast(auto ? `Rekening udah diubah otomatis jadi ${chosenLabel} ${finalNo}` : "Rekening udah diubah", "ok");
                        reload();
                        return true;
                    }
                    rkToast(message || "Gagal ubah, mungkin nomornya udah dipakai", "error");
                    editBtn.disabled = false;
                    editBtn.textContent = "Simpan";
                    return false;
                }
                editBtn.addEventListener("click", () => doEdit({ auto: false }));
                item._csEdit = doEdit;

                item.querySelector(".rk-toggle-btn").addEventListener("click", async (e) => {
                    e.target.disabled = true;
                    const { ok, message } = await rkToggleBankStatus(bank, token, playerId);
                    if (ok) {
                        rkToast(`Rekening ${bank.accNo} sekarang ${bank.active ? "nonaktif" : "aktif"}`, "ok");
                        reload();
                    } else {
                        rkToast(message || "Gagal ganti status rekening", "error");
                        e.target.disabled = false;
                    }
                });
                item.querySelector(".rk-delete-btn-full").addEventListener("click", async (e) => {
                    if (!confirm(`Yakin mau hapus rekening ${bank.bankName} ${bank.accNo}?`)) return;
                    e.target.disabled = true;
                    const ok = await rkDeleteBankAccount(bank, token, playerId);
                    if (ok) {
                        rkToast("Rekening udah dihapus", "ok");
                        reload();
                    } else {
                        rkToast("Gagal hapus rekening", "error");
                        e.target.disabled = false;
                    }
                });
                wrap.appendChild(item);
            });
            container.appendChild(wrap);
            container._rkArgs = {
                banks, token, playerId, accountName, username, container, triggerBtn, discovered,
                effBankOptions, effWalletOptions, hiddenFilter, nBank, nWallet, wrap,
            };
            csMarkDeactivate(banks, wrap);
            csRefreshChooser(banks);
            if (rkMaybeAutoSelect(String(playerId), banks, username)) rkSelectMember(container, false);
            else rkHighlightSelected();
        }

        // Cari member LAIN yang punya nomor rekening persis sama.
        // Pencarian panel bisa cocok sebagian, jadi tiap hasil dicek ulang ke daftar rekeningnya.
        // Hasil: { owners: [...], failed: [username], skipped: jumlah yang gak sempet dicek }
        async function csFindOtherOwners(accNo, playerId) {
            const key = rkNumKey(accNo);
            const members = (await rkSearchMembersAnyFormat(accNo)).filter((m) => String(m.agentId) !== String(playerId));
            const toCheck = members.slice(0, RK_DUP_CHECK_LIMIT);
            const owners = [];
            const failed = [];
            await Promise.all(toCheck.map(async (m) => {
                try {
                    const { banks } = rkParseBanks(await rkFetchMemberBankListing(m.agentId));
                    const hits = banks.filter((b) => rkNumKey(b.accNo) === key);
                    if (hits.length) {
                        owners.push({ username: m.username, banks: hits.map((b) => `${b.bankName}${b.active ? "" : " (nonaktif)"}`) });
                    }
                } catch (e) {
                    failed.push(m.username || String(m.agentId));
                }
            }));
            return { owners, failed, skipped: Math.max(0, members.length - toCheck.length) };
        }

        // Nomor udah dipakai member lain (jadi 2 ID) -> DIKUNCI, gak bisa disimpan sama sekali.
        function csDupLocked(res) {
            return !!(res && res.owners && res.owners.length);
        }
        function csDupLockMsg(res) {
            return "DIKUNCI: nomor ini udah dipakai ID lain ("
                + res.owners.map((o) => o.username).join(", ")
                + "). Gak bisa disimpan";
        }

        // Kalimat masalah hasil cek dobel. null = aman.
        function csDupProblem(res) {
            if (!res) return "Gagal ngecek nomor ke member lain";
            if (res.owners.length) {
                return "Nomor ini udah dipakai member lain: "
                    + res.owners.map((o) => `${o.username} (${o.banks.join(", ")})`).join(", ");
            }
            if (res.failed.length) return `Gagal ngecek ${res.failed.length} member (${res.failed.join(", ")})`;
            if (res.skipped) return `Hasil pencarian kebanyakan, ${res.skipped} member belum kecek`;
            return null;
        }

        function csFlash(el) {
            if (!el) return;
            el.classList.remove("cs-intent-target");
            void el.offsetWidth;
            el.classList.add("cs-intent-target");
            setTimeout(() => el.classList.remove("cs-intent-target"), 6000);
        }

        // Jalanin perintah aktif/inactive/tutup buat SATU member (semua nomor di panel yang lagi kebuka).
        // Tiap op dicocokin ke kartu berdasarkan nomor (+ bank kalau disebut). Yang gak ketemu / udah
        // sesuai statusnya di-skip dengan toast. Kalau auto simpan mati, cuma ditandai, gak dijalanin.
        // Op yang perintahnya campur (active === null) gak pernah dijalanin otomatis.
        async function csApplyStatusOps(a) {
            const ops = csPendingStatusOps;
            if (!ops || !ops.length) return;
            csPendingStatusOps = null;
            const banks = a.banks;

            const plan = [];   // {op, bank}
            const misses = [];
            ops.forEach((op) => {
                if (op.active === null) {
                    misses.push(`${op.bank ? op.bank + " " : ""}${op.no}: perintahnya campur aktif & nonaktif, cek manual`);
                    return;
                }
                const no = rkDigits(op.no);
                let cand = banks.filter((b) => rkDigits(b.accNo) === no);
                if (op.bank) {
                    const want = rkNormBankName(op.bank);
                    const byBank = cand.filter((b) => csBankIs(b.bankName, want));
                    if (byBank.length) cand = byBank;
                    else {
                        // Nomor itu bukan punya bank ini -> ambil rekening bank itu di member
                        const sameBank = banks.filter((b) => csBankIs(b.bankName, want));
                        const needs = sameBank.filter((b) => b.active !== op.active);
                        if (sameBank.length === 1) cand = sameBank;
                        else if (needs.length === 1) cand = needs;
                        else if (sameBank.length > 1 && !needs.length) cand = [sameBank[0]];   // semua udah sesuai
                        else if (needs.length > 1) { misses.push(`Ada ${needs.length} rekening ${op.bank} di member ini, pilih manual`); return; }
                        else if (op.bankOnly) cand = [];
                    }
                }
                if (!cand.length) { misses.push(`${op.bank ? op.bank + " " : ""}${op.bankOnly ? "" : op.no + " "}gak ada di member ini`); return; }
                // kalau ada beberapa (nomor sama beda bank), utamain yang statusnya masih perlu diubah
                const need = cand.find((b) => b.active !== op.active) || cand[0];
                if (plan.some((x) => x.bank === need)) return;   // rekening yang sama disebut 2x
                plan.push({ op, bank: need });
            });

            misses.forEach((m) => rkToast(m, "warn"));

            // Tandai kartu biar kelihatan mana yang mau diapain
            plan.forEach(({ bank }) => {
                const i = banks.indexOf(bank);
                const el = i >= 0 ? a.wrap.querySelectorAll(".rk-bank-item-v2")[i] : null;
                if (el) csFlash(el);
            });

            const todo = plan.filter(({ op, bank }) => bank.active !== op.active);
            const already = plan.length - todo.length;
            if (already) rkToast(`${already} rekening udah sesuai status, dilewatin`, "warn");
            if (!todo.length) {
                if (plan.length) rkToast("Semua rekening udah sesuai, gak ada yang diubah", "ok");
                return;
            }

            if (!csAutoEnabled()) {
                rkToast(`${todo.length} rekening siap diubah status. Auto simpan mati — klik Aktifin/Nonaktifin manual ya`, "warn");
                return;
            }

            // Jalanin satu-satu (aktifin/nonaktifin). csAutoBusy biar gak bentrok sama alur lain.
            csAutoBusy = true;
            try {
                for (const { op, bank } of todo) {
                    const verb = op.active ? "aktifin" : "nonaktifin";
                    rkToast(`${op.active ? "Aktifin" : "Nonaktifin"} ${bank.bankName} ${bank.accNo}...`, "ok");
                    const { ok, message } = await rkToggleBankStatus(bank, a.token, a.playerId);
                    if (!ok) { rkToast(`Gagal ${verb} ${bank.accNo}${message ? ": " + message : ""}`, "error"); }
                    await sleep(400);
                }
                rkToast(`Beres, ${todo.length} rekening udah diubah statusnya`, "ok");
            } catch (e) {
                rkToast("Gagal ubah status otomatis: " + e.message, "error");
            } finally {
                csAutoBusy = false;
            }
            rkLoadBanks(a.playerId, a.container.dataset.accName || a.accountName, a.username, a.container, a.triggerBtn);
        }

        // Cek aturan tambah/tukar rekening. Balikin daftar peringatan (string).
        // Semua cuma WARNING — staff yang mutusin, jadi gak nolak/ngunci apa pun.
        //   - Ada rekening BANK (aktif/nonaktif) & belum ada e-wallet lain -> gak boleh OVO
        //   - Tukar/tambah harus ada yang nyambung: nomor baru udah ada di member ini,
        //     ATAU nama di pesan sama dengan nama panel. Kalau dua-duanya gak kebukti -> warning.
        function csRuleWarnings(it, banks, liveName) {
            const warns = [];
            const wantBank = rkNormBankName(it.newBank);

            // --- Aturan OVO ---
            if (wantBank === 'OVO') {
                const hasBank = banks.some((b) => b.method !== '7');           // aktif + nonaktif ikut
                const hasOtherEwallet = banks.some((b) => b.method === '7' && rkNormBankName(b.bankName) !== 'OVO');
                if (hasBank && !hasOtherEwallet) {
                    warns.push('Member ada rekening bank & belum punya e-wallet lain — harusnya gak boleh OVO. Cek dulu.');
                }
            }

            // --- Aturan "harus ada yang nyambung" (cuma buat tambah/tukar, bukan perbaiki) ---
            // Cuma warning kalau nama di pesan ADA tapi BEDA sama panel & nomornya juga gak nyambung.
            // Kalau pesan gak nyebut nama, dibiarin lewat (staff sering gak nulis nama).
            if ((it.action === 'add' || it.action === 'replace') && csPendingName) {
                const noInMember = banks.some((b) => rkDigits(b.accNo) === rkDigits(it.newNo));
                const norm = (t) => String(t || '').toUpperCase().replace(/[^A-Z]/g, '');
                const nameMatch = liveName && norm(csPendingName) === norm(liveName);
                if (!noInMember && !nameMatch) {
                    warns.push('Nomor baru belum ada di member ini & nama di pesan beda sama panel — belum kebukti nyambung. Cek dulu.');
                }
            }
            return warns;
        }

        // Kalau nomor lama kedaftar di >1 e-wallet, staff harus milih tujuannya.
        // Munculin tombol pilihan di atas form tambah; habis diklik, lanjutin sebagai replace.
        function csAskEwalletTarget(it, uniqEw, banks, wrap, a) {
            if (!rkAddMount) return;
            const old = rkAddMount.querySelector(".cs-ask-ew");
            if (old) old.remove();
            const boxEl = document.createElement("div");
            boxEl.className = "cs-ask-ew";
            boxEl.innerHTML = `
                <div class="cs-ask-title">Nomor ${rkEscapeHtml(it.searchNo)} ada di ${uniqEw.length} e-wallet — mau tukar yang mana?</div>
                <div class="cs-ask-btns">${uniqEw.map((e) => `<button type="button" data-ew="${rkEscapeHtml(e)}">${rkEscapeHtml(e)}</button>`).join("")}<button type="button" class="cs-ask-cancel">Batal</button></div>`;
            rkAddMount.insertBefore(boxEl, rkAddMount.firstChild);
            csFlash(boxEl);
            boxEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
            rkToast(`Nomor ${it.searchNo} ada di beberapa e-wallet, pilih tujuannya`, "warn");

            boxEl.querySelectorAll("button[data-ew]").forEach((btn) => {
                btn.addEventListener("click", () => {
                    boxEl.remove();
                    csPendingIntent = { ...it, newBank: btn.dataset.ew, newIsEwallet: true };
                    csApplyIntent(a.banks, a.wrap, a);
                });
            });
            boxEl.querySelector(".cs-ask-cancel").addEventListener("click", () => {
                boxEl.remove();
                rkToast("Oke, dibatalin. Pilih bank di form manual ya", "ok");
            });
        }

        function csApplyIntent(banks, wrap, a) {
            const it = csPendingIntent;
            if (!it) return;

            // "085194146575 Ganti 085119948276" — staff gak nyebut bank tujuan.
            // Tebak dari provider nomor lama di member ini:
            //   - kedaftar 1 e-wallet    -> pakai e-wallet itu (nonaktifin lama + tambah baru)
            //   - kedaftar >1 e-wallet   -> gak jelas, TANYA dulu (munculin pilihan)
            //   - kedaftar bank aja      -> lewat (bank gak disentuh, sesuai permintaan)
            if (it.action === "replace" && !it.newBank && it.searchNo && it.newNo && it.newNo !== it.searchNo) {
                const owned = banks.filter((b) => rkDigits(b.accNo) === it.searchNo);
                const ewallets = owned.filter((b) => b.method === "7");
                const uniqEw = Array.from(new Set(ewallets.map((b) => rkNormBankName(b.bankName))));
                if (uniqEw.length === 1) {
                    it.newBank = uniqEw[0];
                    it.newIsEwallet = true;
                } else if (uniqEw.length > 1) {
                    csPendingIntent = null;
                    csAskEwalletTarget(it, uniqEw, banks, wrap, a);
                    return;
                } else if (!owned.length) {
                    // nomornya gak ada di member ini -> biar alur normal yang urus
                } else {
                    // cuma kedaftar bank -> jangan sentuh
                    csPendingIntent = null;
                    rkToast(`${it.searchNo} kedaftar di bank, bukan e-wallet. Tukar bank gak diproses otomatis, cek manual ya`, "warn");
                    return;
                }
            }

            // Kartu rekening lama. Kalau nomornya sama kayak nomor baru (cuma tukar bank),
            // yang dipilih kartu dengan bank LAIN dari bank tujuan, diutamain yang masih aktif.
            let idx = -1;
            if (it.searchNo) {
                const cands = banks.map((b, i) => ({ b, i })).filter((x) => rkDigits(x.b.accNo) === it.searchNo);
                let pick = cands;
                if (it.newNo === it.searchNo && it.newBank) {
                    const other = cands.filter((x) => !csBankIs(x.b.bankName, it.newBank));
                    if (other.length) pick = other;
                }
                if (it.searchBank) {
                    const sameBank = pick.filter((x) => csBankIs(x.b.bankName, it.searchBank));
                    if (sameBank.length) pick = sameBank;
                }
                const act = pick.find((x) => x.b.active);
                idx = act ? act.i : (pick.length ? pick[0].i : -1);
            }
            if (it.searchNo && idx === -1 && !it.sameNo) return; // bukan kartu member yang dimaksud
            csPendingIntent = null;

            let target = idx >= 0 ? banks[idx] : null;
            let itemEl = idx >= 0 ? wrap.querySelectorAll(".rk-bank-item-v2")[idx] : null;
            let typeMismatch = !!(target && it.newBank && it.newIsEwallet !== (target.method === "7"));
            // Member salah daftar ke DANAMON padahal DANA (nomornya sama): tambah DANA, DANAMON-nya dihapus
            const danamonSwap = !!(target && it.newBank === "DANA" && csBankIs(target.bankName, "DANAMON")
                && rkDigits(it.newNo) === rkDigits(target.accNo));
            const liveName = a.container.dataset.accName || a.accountName;
            const autoOn = csAutoEnabled() && !csAutoBusy;
            const nameBad = csNameMismatch(liveName);

            // "ganti" (replace) tapi provider tujuan UDAH ADA di member:
            //   - nomor baru beda TIPIS dari nomor di kartu provider itu (typo, beda 0/1-2 digit)
            //     -> PERBAIKI (edit langsung). Contoh: "82289 ganti 082289 DANA" (beda 0).
            //   - nomor baru beda JAUH -> tetap TUKAR (tambah baru + nonaktifin lama), gak diedit.
            // Kalau provider tujuan BELUM ADA -> tetap tukar (di bawah).
            if (it.action === "replace" && it.newBank && !danamonSwap) {
                const provIdx = banks.findIndex((b) =>
                    csBankIs(b.bankName, rkNormBankName(it.newBank))
                    && (b.method === "7") === !!it.newIsEwallet);
                if (provIdx !== -1) {
                    const close = csDigitDistance(rkDigits(banks[provIdx].accNo), rkDigits(it.newNo)) <= 3;
                    if (close) {
                        it.action = "fix";
                        idx = provIdx;
                        target = banks[provIdx];
                        itemEl = wrap.querySelectorAll(".rk-bank-item-v2")[provIdx];
                        typeMismatch = false;
                    }
                    // beda jauh -> biarin replace (tukar), di-handle blok di bawah
                }
            }

            // Ganti ke SEABANK di nomor yang sama. Dulu fund method SEABANK belum ada, jadi nomor SeaBank
            // didaftarin sebagai CIMB NIAGA, sekarang diminta dibenerin.
            //   - nomornya format SeaBank -> bank di kartu lama diganti ke SEABANK (blok perbaiki di bawah)
            //   - bukan format SeaBank    -> gak disentuh sama sekali, cuma dikasih tau
            if (it.action === "fix" && it.newBank === "SEABANK" && target && !typeMismatch && !danamonSwap
                && rkDigits(it.newNo) === rkDigits(target.accNo) && !csBankIs(target.bankName, "SEABANK")
                && !CS_SEABANK_NO_RE.test(rkDigits(target.accNo))) {
                if (itemEl) csFlash(itemEl);
                rkToast(`${target.accNo} bukan format nomor SeaBank (12 digit, depan 901), jadi ${target.bankName}-nya gak diubah ke SEABANK. Cek manual ya`, "warn");
                return;
            }

            const runAuto = async (fn) => {
                csAutoBusy = true;
                try { await fn(); } finally { csAutoBusy = false; }
            };

            if (it.action === "fix" && itemEl && !typeMismatch && !danamonSwap) {
                const sel = itemEl.querySelector(".rk-edit-name");
                if (it.newNo === it.searchNo && (!it.newBank || csBankIs(target.bankName, it.newBank))) {
                    csFlash(itemEl);
                    rkToast(`${target.bankName} ${target.accNo} udah sesuai, gak ada yang perlu diubah`, "warn");
                    return;
                }
                if (it.newBank) {
                    const opt = Array.from(sel.options).find((o) => csBankIs(o.textContent, it.newBank));
                    if (!opt) {
                        csFlash(itemEl);
                        rkToast(`${it.newBank} gak ada di pilihan kartu ini, pilih bank-nya manual ya`, "warn");
                        return;
                    }
                    sel.value = opt.value;
                    sel.dispatchEvent(new Event("change"));
                }
                itemEl.querySelector(".rk-edit-accno").value = it.newNo;
                itemEl.classList.add("rk-open");   // kartu dibuka biar kelihatan apa yang diisi otomatis
                csFlash(itemEl);
                itemEl.scrollIntoView({ block: "center", behavior: "smooth" });
                const far = csDigitDistance(it.searchNo, it.newNo) > 3;
                if (far) {
                    rkToast(`Nomornya beda jauh dari ${it.searchNo}, gak disimpan otomatis. Kalau ganti rekening, pakai tambah + nonaktifin`, "warn");
                    return;
                }
                if (autoOn && nameBad && itemEl._csEdit) {
                    csShowNameGate(liveName, () => {
                        if (!itemEl.isConnected || !itemEl._csEdit) {
                            rkToast("Kartu rekeningnya udah ke-refresh, klik Simpan manual ya", "warn");
                            return;
                        }
                        rkToast(`Perbaiki ${it.searchNo} jadi ${it.newNo} otomatis...`, "ok");
                        runAuto(() => itemEl._csEdit({ auto: true }));
                    });
                    return;
                }
                if (autoOn && itemEl._csEdit) {
                    rkToast(it.newNo === it.searchNo
                        ? `Ganti bank ${it.searchNo} ke ${it.newBank} otomatis...`
                        : `Perbaiki ${it.searchNo} jadi ${it.newNo} otomatis...`, "ok");
                    runAuto(() => itemEl._csEdit({ auto: true }));
                    return;
                }
                rkToast(`Perbaiki ${it.searchNo} jadi ${it.newNo}. Cek dulu, terus klik Simpan`, "ok");
                return;
            }

            let ready;
            if (danamonSwap || it.action === "replace" || (it.action === "fix" && typeMismatch)) {
                csPendingOldDelete = danamonSwap;
                if (target && (target.active || danamonSwap)) { csPendingDeactivate = rkDigits(target.accNo); csPendingDeactivateBank = rkNormBankName(target.bankName); }
                csMarkDeactivate(banks, wrap);
                const oldNote = danamonSwap
                    ? ` Habis simpan, DANAMON ${target.accNo} dihapus`
                    : target && target.active ? ` Habis simpan, nonaktifin ${it.searchNo} ya` : "";
                ready = csFillAddForm(banks, wrap, it, null,
                    danamonSwap
                        ? `Kedaftar di DANAMON, harusnya DANA. Form DANA ${it.newNo} udah siap.${oldNote}`
                        : typeMismatch && it.action === "fix"
                        ? `Beda jenis (bank vs e-wallet), jadi disiapin sebagai rekening baru.${oldNote}`
                        : `Form tambah ${it.newBank ? it.newBank + " " : ""}${it.newNo} udah siap.${oldNote}`);
            } else {
                ready = csFillAddForm(banks, wrap, it, null, null);
            }

            if (!ready) return;

            // Cek aturan (OVO, harus nyambung). Cuma warning — form tetap keisi, auto simpan ditahan.
            const warns = csRuleWarnings(it, banks, liveName);

            // Kalau nama beda, tampilin gate nama (ada tombol lanjut). Warning aturan digabung
            // jadi catatan di gate itu, biar staff tetap bisa "ganti nama dulu" atau "lanjut".
            // Pesan minta ganti nama juga: ganti nama otomatis dulu, terus simpan rekening.
            if (nameBad && csWantRename && autoOn && csRenameFn) {
                runAuto(async () => {
                    rkToast(`Ganti nama jadi ${String(csPendingName).toUpperCase()} dulu...`, "ok");
                    const r = await csRenameFn(csPendingName);
                    if (!r || !r.ok) {
                        rkToast(`Ganti nama gagal${r && r.message ? ": " + r.message : ""}. Rekening belum disimpan, cek manual ya`, "error");
                        return;
                    }
                    if (!r.confirmed) rkToast("Nama udah dikirim tapi belum kebaca berubah di tabel. Simpan rekening tetap dilanjut", "warn");
                    const warns2 = csRuleWarnings(it, banks, csPendingName);
                    if (warns2.length) { csShowRuleWarn(warns2); return; }
                    const submit = rkAddMount && rkAddMount._csSubmit;
                    if (!submit) { rkToast("Form tambah rekening gak ketemu, klik Simpan manual ya", "warn"); return; }
                    await submit({ auto: true });
                });
                return;
            }

            if (nameBad) {
                csShowNameGate(liveName, () => {
                    const submit = rkAddMount && rkAddMount._csSubmit;
                    if (!submit) { rkToast("Form tambah rekening gak ketemu, klik Simpan manual ya", "warn"); return; }
                    runAuto(() => submit({ auto: true }));
                }, warns);
                return;
            }

            // Nama cocok tapi ada warning aturan lain (misal OVO) — tahan, tampilin kotak aturan.
            if (warns.length) {
                csShowRuleWarn(warns);
                return;
            }

            if (!autoOn) return;
            if (rkAddMount && rkAddMount._csSubmit) {
                const submit = rkAddMount._csSubmit;
                runAuto(() => submit({ auto: true }));
            }
        }

        // Kotak peringatan aturan di atas form Tambah rekening. Auto simpan ditahan,
        // form tetap keisi. Staff mutusin: Simpan manual (tombol di form) atau batal.
        function csShowRuleWarn(warns) {
            rkToast(warns[0], "warn");
            if (!rkAddMount) return;
            const old = rkAddMount.querySelector(".cs-rule-warn");
            if (old) old.remove();
            const boxEl = document.createElement("div");
            boxEl.className = "cs-rule-warn";
            boxEl.innerHTML = `
                <div class="cs-rule-title">Auto simpan ditahan — cek aturan dulu</div>
                <ul class="cs-rule-list">${warns.map((w) => `<li>${rkEscapeHtml(w)}</li>`).join("")}</ul>
                <div class="cs-rule-hint">Form udah keisi. Kalau menurut kamu aman, klik <b>Simpan rekening</b> di bawah.</div>`;
            rkAddMount.insertBefore(boxEl, rkAddMount.firstChild);
            csFlash(boxEl);
            boxEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }

        // Nama di pesan beda sama di panel: auto simpan ditahan, staff pilih mau diapain.
        function csShowNameGate(liveName, go, warns) {
            if (!rkAddMount) return;
            const old = rkAddMount.querySelector(".cs-name-gate");
            if (old) old.remove();
            const gate = document.createElement("div");
            gate.className = "cs-name-gate";
            const warnHtml = (warns && warns.length)
                ? `<div class="cs-gate-warns">${warns.map((w) => `<div>• ${rkEscapeHtml(w)}</div>`).join("")}</div>`
                : "";
            gate.innerHTML = `
                <div class="cs-gate-title">Nama beda, auto simpan nunggu keputusan kamu</div>
                <div class="cs-gate-row"><span>Di pesan</span><b>${rkEscapeHtml(String(csPendingName || "-").toUpperCase())}</b></div>
                <div class="cs-gate-row"><span>Di panel</span><b>${rkEscapeHtml(String(liveName || "-").toUpperCase())}</b></div>
                ${warnHtml}
                <div class="cs-gate-btns">
                    <button type="button" class="cs-gate-rename">Ganti nama dulu, terus lanjut</button>
                    <button type="button" class="cs-gate-go">Lanjut tanpa ganti nama</button>
                    <button type="button" class="cs-gate-cancel">Batal</button>
                </div>`;
            rkAddMount.insertBefore(gate, rkAddMount.firstChild);
            csFlash(gate);
            gate.scrollIntoView({ block: "nearest", behavior: "smooth" });
            rkToast("Nama di pesan beda sama di panel. Pilih mau lanjut gimana", "warn");

            const btns = gate.querySelectorAll("button");
            const renameBtnEl = gate.querySelector(".cs-gate-rename");
            const lock = (on) => btns.forEach((b) => { b.disabled = on; });

            renameBtnEl.addEventListener("click", async () => {
                if (!csRenameFn) { rkToast("Fitur ganti nama gak kebaca di halaman ini", "error"); return; }
                lock(true);
                renameBtnEl.textContent = "Lagi ganti nama...";
                const r = await csRenameFn(csPendingName);
                if (!r || !r.ok) {
                    rkToast(`Ganti nama gagal${r && r.message ? ": " + r.message : ""}. Rekening belum disimpan`, "error");
                    lock(false);
                    renameBtnEl.textContent = "Ganti nama dulu, terus lanjut";
                    return;
                }
                gate.remove();
                if (!r.confirmed) rkToast("Nama udah dikirim tapi belum kebaca berubah di tabel. Simpan rekening tetap dilanjut", "warn");
                go();
            });
            gate.querySelector(".cs-gate-go").addEventListener("click", () => {
                gate.remove();
                go();
            });
            gate.querySelector(".cs-gate-cancel").addEventListener("click", () => {
                gate.remove();
                rkToast("Oke, auto simpan dibatalin. Simpan manual aja ya", "ok");
            });
        }

        // Tandain kartu rekening lama yang harus dinonaktifin. Dipanggil tiap
        // daftar dirender ulang, jadi tandanya tetap ada habis simpan rekening baru.
        function csMarkDeactivate(banks, wrap) {
            if (!csPendingDeactivate) return;
            const idx = banks.findIndex(csIsOldAcc);
            // Mode hapus: kartunya udah gak ada = beres
            if (idx === -1 && csPendingOldDelete && csReplaceSaved) {
                csPendingDeactivate = null;
                csPendingDeactivateBank = null;
                csPendingOldDelete = false;
                csReplaceSaved = false;
                csAutoDeactArmed = null;
                return;
            }
            if (idx === -1) return;
            if (!csPendingOldDelete && !banks[idx].active) {
                csPendingDeactivate = null;
                csPendingDeactivateBank = null;
                csPendingOldDelete = false;
                csReplaceSaved = false;
                csAutoDeactArmed = null;
                return;
            }
            const itemEl = wrap.querySelectorAll(".rk-bank-item-v2")[idx];
            if (!itemEl || itemEl.classList.contains("cs-need-deactivate")) return;
            itemEl.classList.add("cs-need-deactivate");
            const note = document.createElement("div");
            note.className = "cs-deact-note";
            note.textContent = csPendingOldDelete ? "Salah daftar DANAMON, hapus ya" : "Rekening lama, nonaktifin ya";
            itemEl.insertBefore(note, itemEl.firstChild);
            const btn = itemEl.querySelector(csPendingOldDelete ? ".rk-delete-btn-full" : ".rk-toggle-btn");
            if (btn) btn.classList.add("cs-deact-btn");
            if (csPendingOldDelete) itemEl.classList.add("rk-open");   // tombol hapus ada di dalam mode edit
        }

        // Habis rekening baru (hasil "ganti") kesimpen & kecek ada, nonaktifin yang lama otomatis.
        async function csMaybeAutoDeactivate(a) {
            const armed = csAutoDeactArmed;
            if (!armed || !csReplaceSaved || !csPendingDeactivate || csAutoBusy) return;
            if (!csAutoEnabled()) return;
            if (String(armed.playerId) !== String(a.playerId)) return;
            const del = csPendingOldDelete;
            const old = a.banks.find((b) => csIsOldAcc(b) && (del || b.active));
            if (!old) return;
            // Pastikan rekening baru beneran ada dan aktif sebelum nonaktifin yang lama
            const fresh = a.banks.find((b) => b !== old && rkDigits(b.accNo) === armed.newNo && b.active
                && (!armed.newBank || rkNormBankName(b.bankName) === rkNormBankName(armed.newBank)));
            if (!fresh) {
                csAutoDeactArmed = null;
                rkToast(`Rekening baru belum kelihatan aktif, yang lama gak di${csOldVerb()} otomatis. Cek manual ya`, "warn");
                return;
            }
            csAutoDeactArmed = null;
            csAutoBusy = true;
            const verb = del ? "hapus" : "nonaktifin";
            rkToast(`${del ? "Hapus" : "Nonaktifin"} rekening lama ${old.bankName} ${old.accNo}...`, "ok");
            let ok = false;
            try {
                const r = del
                    ? { ok: await rkDeleteBankAccount(old, a.token, a.playerId), message: "" }
                    : await rkToggleBankStatus(old, a.token, a.playerId);
                ok = r.ok;
                if (ok) rkToast(`Beres. ${fresh.bankName} ${fresh.accNo} masuk, ${old.bankName} ${old.accNo} udah di${verb}`, "ok");
                else rkToast(`Gagal ${verb} otomatis${r.message ? ": " + r.message : ""}. Klik ${del ? "Hapus permanen" : "Nonaktifin"} manual ya`, "error");
            } catch (e) {
                rkToast(`Gagal ${verb} otomatis: ` + e.message, "error");
            } finally {
                csAutoBusy = false;
            }
            rkLoadBanks(a.playerId, a.container.dataset.accName || a.accountName, a.username, a.container, a.triggerBtn);
        }

        // Tombol "mau diapain?" dibikin spesifik begitu rekening member kebaca.
        function csRefreshChooser(banks) {
            const p = csLastParsed;
            const pr = box.querySelector(".cs-paste-result");
            const btns = pr ? pr.querySelectorAll(".cs-pick") : [];
            if (!p || !btns.length || !p.newNo) return;
            const tail = (no) => "••" + String(no || "").slice(-4);
            const owned = p.searchNo ? banks.filter((b) => rkDigits(b.accNo) === p.searchNo) : [];
            if (p.searchNo && !owned.length) return;   // bukan member yang dimaksud
            const old = owned.find((b) => b.active) || owned[0] || null;
            const newLbl = `${p.newBank ? p.newBank + " " : ""}${tail(p.newNo)}`;
            const oldLbl = old ? `${rkNormBankName(old.bankName)} ${tail(old.accNo)}` : "";
            const newIsEw = p.newBank ? !!p.newIsEwallet : null;
            const typeDiff = !!(old && newIsEw !== null && newIsEw !== (old.method === "7"));
            const far = !!(old && csDigitDistance(rkDigits(old.accNo), rkDigits(p.newNo)) > 3);

            btns.forEach((btn) => {
                const act = btn.dataset.act;
                const sub = btn.querySelector(".cs-pick-s");
                btn.disabled = false;
                btn.classList.remove("cs-pick-off");
                btn.removeAttribute("title");
                if (act === "add") {
                    sub.textContent = `${newLbl} masuk` + (old ? (old.active ? `, ${oldLbl} tetap aktif` : `, ${oldLbl} tetap nonaktif`) : "");
                } else if (act === "replace") {
                    sub.textContent = old && old.active
                        ? `${oldLbl} dinonaktifin, ${newLbl} masuk`
                        : `${newLbl} masuk` + (old ? ` (${oldLbl} udah nonaktif)` : "");
                } else if (act === "fix") {
                    if (!old) { sub.textContent = "Buat nomor yang salah ketik dikit"; return; }
                    if (typeDiff || far) {
                        btn.disabled = true;
                        btn.classList.add("cs-pick-off");
                        sub.textContent = `Gak cocok: ${typeDiff ? "beda jenis bank / e-wallet" : "nomornya beda jauh"}`;
                    } else {
                        sub.textContent = `${oldLbl} diubah jadi ${tail(p.newNo)}`;
                    }
                }
            });
        }

        // Jarak antar nomor (berapa digit beda). Pakai fungsi yang sama kayak parser.
        function csDigitDistance(a, b) {
            return csLevenshtein(a, b);
        }

        // Isi form tambah. Balikin true kalau form udah lengkap & aman buat disimpan otomatis.
        function csFillAddForm(banks, wrap, it, forcedMsg, okMsg) {
            // Nomor + bank yang sama udah ada di member ini? gak usah ditambah
            const selfIdx = (banks || []).findIndex((b) =>
                rkDigits(b.accNo) === it.newNo
                && (!it.newBank || csBankIs(b.bankName, it.newBank)));
            if (selfIdx !== -1) {
                const card = wrap && wrap.querySelectorAll(".rk-bank-item-v2")[selfIdx];
                if (card) {
                    csFlash(card);
                    card.scrollIntoView({ block: "center", behavior: "smooth" });
                }
            }
            if (!rkAddMount) return false;
            const pills = Array.from(rkAddMount.querySelectorAll(".rk-pill"));
            const wantMethod = it.newIsEwallet ? "7" : "5";
            let pill = null;
            let msg = forcedMsg;
            let type = forcedMsg ? "warn" : "ok";
            if (it.newBank) {
                pill = pills.find((p) => p.dataset.method === wantMethod && csBankIs(p.textContent, it.newBank))
                    || pills.find((p) => csBankIs(p.textContent, it.newBank));
                if (!pill) { msg = msg || `${it.newBank} gak ada di pilihan panel ini. Pilih manual ya`; type = "warn"; }
                else if (pill.disabled) { msg = msg || `Kuota ${it.newIsEwallet ? "e-wallet" : "bank"} udah penuh, hapus yang lama dulu`; type = "warn"; pill = null; }
                else if (pill.classList.contains("rk-hidden")) { msg = msg || `${it.newBank} lagi disembunyiin di "atur". Munculin dulu terus pilih manual`; type = "warn"; pill = null; }
            } else {
                msg = msg || "Nomor udah keisi, bank-nya pilih manual ya";
                type = "warn";
            }
            if (pill) pill.click();
            const accInp = rkAddMount.querySelector(".rk-add-accno");
            if (accInp) {
                accInp.value = it.newNo;
                accInp.dispatchEvent(new Event("input"));
                accInp.dispatchEvent(new Event("change"));
            }
            csFlash(box.querySelector(".rk-add-panel"));
            const saveBtn = rkAddMount.querySelector(".rk-add-submit");
            if (saveBtn && selfIdx === -1) setTimeout(() => saveBtn.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
            if (selfIdx !== -1) {
                const self = banks[selfIdx];
                rkToast(self.active
                    ? `${self.bankName} ${self.accNo} udah terdaftar di member ini, gak perlu ditambah`
                    : `${self.bankName} ${self.accNo} udah ada di member ini tapi nonaktif, tinggal klik Aktifin`, "warn");
                return false;
            }
            const willAuto = csAutoEnabled() && type === "ok" && !!pill;
            if (!willAuto) {
                rkToast(msg || okMsg || `Form tambah udah keisi ${it.newBank} ${it.newNo}. Cek dulu, terus klik Simpan`, type);
            }
            return type === "ok" && !!pill;
        }

        function rkMountAddForm(token, playerId, accountName, username, container, triggerBtn, nBank, nWallet, existingBanks, effBankOptions, effWalletOptions, discovered, hiddenFilter) {
            if (!rkAddMount) return;
            const ownerCorner = box.querySelector(".rk-owner-corner");
            if (ownerCorner) ownerCorner.innerHTML = `Pemilik <b>${rkEscapeHtml(accountName || "-")}</b>`;
            const reload = () => rkLoadBanks(playerId, container.dataset.accName || accountName, username, container, triggerBtn);

            const bankFull = nBank >= RK_MAX_PER_METHOD;
            const walletFull = nWallet >= RK_MAX_PER_METHOD;
            const cap = (n, full) => full
                ? `<span class="rk-cap full">· penuh ${n}/${RK_MAX_PER_METHOD}</span>`
                : `<span class="rk-cap ok">· ${n}/${RK_MAX_PER_METHOD}</span>`;
            const fallbackMark = `<span class="rk-cap full">· daftar cadangan</span>`;

            const filterPanel = (kind, opts, hiddenList) => `
                <div class="rk-filter-panel" data-kind="${kind}">
                    <div class="rk-filter-hint">Klik buat sembunyiin / munculin di pilihan</div>
                    <div class="rk-filter-grid">
                        ${opts.map((o) => {
                            const shown = !hiddenList.includes(String(o.value));
                            return `<button type="button" class="rk-filter-chip${shown ? " on" : ""}" data-kind="${kind}" data-value="${rkEscapeHtml(o.value)}" style="${rkPillStyle(o.name)}">
                                <span class="rk-fc-ic">${shown ? "✓" : ""}</span>${rkEscapeHtml(o.name)}</button>`;
                        }).join("")}
                    </div>
                    <div class="rk-filter-actions">
                        <button type="button" class="rk-filter-all" data-kind="${kind}">Tampilin semua</button>
                        <button type="button" class="rk-filter-none" data-kind="${kind}">Sembunyiin semua</button>
                    </div>
                </div>`;

            csUpdateNameChip(accountName);
            const oldAcc = csPendingDeactivate
                ? (existingBanks || []).find((b) => csIsOldAcc(b) && (csPendingOldDelete || b.active))
                : null;
            const nextStep = csReplaceSaved && oldAcc
                ? `<div class="cs-next-step">
                        <div><b>Rekening baru udah masuk.</b> Tinggal ${csOldVerb()} yang lama: ${rkEscapeHtml(oldAcc.bankName)} ${rkEscapeHtml(oldAcc.accNo)}</div>
                        <button type="button" class="cs-next-deact">${csPendingOldDelete ? "Hapus sekarang" : "Nonaktifin sekarang"}</button>
                   </div>`
                : "";

            rkAddMount.innerHTML = `
                ${nextStep}
                <div class="rk-add-owner">Member <b>${rkEscapeHtml(username || "-")}</b></div>
                ${(bankFull || walletFull) ? `<div class="rk-warn-box">Maksimal ${RK_MAX_PER_METHOD} rekening per jenis (aktif + nonaktif dihitung). ${bankFull ? "Bank udah penuh. " : ""}${walletFull ? "E-wallet udah penuh. " : ""}Hapus yang lama dulu.</div>` : ""}
                ${(!discovered.bank || !discovered.ewallet) ? `<div class="rk-warn-box">Sebagian daftar gak kebaca dari halaman, jadi pakai daftar cadangan yang bisa salah di panel ini. Buat yang ditandai "daftar cadangan", pakai form bawaan panel aja.</div>` : ""}
                <div class="rk-add-label">Bank ${cap(nBank, bankFull)}${discovered.bank ? "" : fallbackMark}<button type="button" class="rk-gear" data-kind="bank">atur</button></div>
                ${filterPanel('bank', effBankOptions, hiddenFilter.bank)}
                <div class="rk-pill-group" data-method="5">
                    ${effBankOptions.map((o) => `<button type="button" class="rk-pill${hiddenFilter.bank.includes(String(o.value)) ? ' rk-hidden' : ''}" data-value="${rkEscapeHtml(o.value)}" data-method="5" style="${rkPillStyle(o.name)}">${rkEscapeHtml(o.name)}</button>`).join("")}
                </div>
                <div class="rk-add-label">E-wallet ${cap(nWallet, walletFull)}${discovered.ewallet ? "" : fallbackMark}<button type="button" class="rk-gear" data-kind="ewallet">atur</button></div>
                ${filterPanel('ewallet', effWalletOptions, hiddenFilter.ewallet)}
                <div class="rk-pill-group" data-method="7">
                    ${effWalletOptions.map((o) => `<button type="button" class="rk-pill${hiddenFilter.ewallet.includes(String(o.value)) ? ' rk-hidden' : ''}" data-value="${rkEscapeHtml(o.value)}" data-method="7" style="${rkPillStyle(o.name)}">${rkEscapeHtml(o.name)}</button>`).join("")}
                </div>
                <input class="rk-add-accno" placeholder="Nomor rekening (8-20 digit)" inputmode="numeric">
                <div class="cs-dup-box"></div>
                <button type="button" class="rk-add-submit">Simpan rekening</button>
                <div class="rk-note">Nomornya beda jauh? Nonaktifin yang lama, terus tambah yang baru biar jejaknya tetap ada.</div>
            `;
            const pills = rkAddMount.querySelectorAll(".rk-pill");
            const accNoInput = rkAddMount.querySelector(".rk-add-accno");
            const submitBtn = rkAddMount.querySelector(".rk-add-submit");
            rkBindDigitsOnly(accNoInput);
            accNoInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter" && !submitBtn.disabled) submitBtn.click();
            });

            // --- Tombol "Nonaktifin sekarang" (lanjutan ganti rekening) ---
            const nextDeactBtn = rkAddMount.querySelector(".cs-next-deact");
            if (nextDeactBtn) {
                nextDeactBtn.addEventListener("click", () => {
                    const oldToggle = container.querySelector(csPendingOldDelete ? ".cs-need-deactivate .rk-delete-btn-full" : ".cs-need-deactivate .rk-toggle-btn");
                    if (!oldToggle) { rkToast(`Kartu rekening lama gak ketemu, ${csOldVerb()} manual ya`, "warn"); return; }
                    nextDeactBtn.disabled = true;
                    nextDeactBtn.textContent = csPendingOldDelete ? "Lagi dihapus..." : "Lagi dinonaktifin...";
                    oldToggle.click();
                });
            }

            // --- Cek nomor udah dipakai member lain ---
            const dupBox = rkAddMount.querySelector(".cs-dup-box");
            let dupChecked = { no: null, res: undefined };
            let dupRunning = null;
            let confirmedNo = null;

            // Rekening dengan nomor + bank yang sama udah ada di member INI?
            function findSelfDup() {
                const no = rkDigits(accNoInput.value);
                if (!no || !bankValue) return null;
                return (existingBanks || []).find((b) => {
                    if (rkNumKey(b.accNo) !== rkNumKey(no)) return false;
                    return String(rkBankValueFor(b)) === String(bankValue)
                        || rkNormBankName(b.bankName) === rkNormBankName(pillLabelByValue[bankValue] || "");
                }) || null;
            }

            function renderDup() {
                const no = rkDigits(accNoInput.value);
                const parts = [];

                const self = findSelfDup();
                const dupLocked = /^\d{8,20}$/.test(no) && dupChecked.no === no && csDupLocked(dupChecked.res);
                if (self) {
                    parts.push(`
                        <div class="cs-dup-warn">
                            <b>Udah terdaftar di member ini:</b> ${rkEscapeHtml(self.bankName)} ${rkEscapeHtml(self.accNo)} (${self.active ? "aktif" : "nonaktif"}).
                            <div class="cs-dup-hint">${self.active ? "Gak perlu ditambah lagi." : "Gak perlu ditambah, tinggal klik Aktifin di kartunya."}</div>
                        </div>`);
                    delete submitBtn.dataset.dupBlocked;
                    submitBtn.dataset.selfBlocked = "1";
                    submitBtn.disabled = true;
                    submitBtn.classList.remove("cs-confirm-save");
                    submitBtn.textContent = "Udah terdaftar";
                } else if (dupLocked) {
                    // Nomor dipakai ID lain -> kunci tombol, gak ada "Tetap simpan"
                    delete submitBtn.dataset.selfBlocked;
                    submitBtn.dataset.dupBlocked = "1";
                    confirmedNo = null;
                    submitBtn.disabled = true;
                    submitBtn.classList.add("cs-confirm-save");
                    submitBtn.textContent = "Dikunci (dipakai ID lain)";
                } else if (submitBtn.dataset.selfBlocked || submitBtn.dataset.dupBlocked) {
                    delete submitBtn.dataset.selfBlocked;
                    delete submitBtn.dataset.dupBlocked;
                    submitBtn.disabled = false;
                    submitBtn.classList.toggle("cs-confirm-save", confirmedNo === no);
                    submitBtn.textContent = confirmedNo === no ? "Tetap simpan" : "Simpan rekening";
                }

                if (/^\d{8,20}$/.test(no)) {
                    if (dupChecked.no === no) {
                        const r = dupChecked.res;
                        if (!r) {
                            parts.push(`<div class="cs-dup-info">Gagal ngecek ke member lain, cek manual ya</div>`);
                        } else {
                            if (r.owners.length) {
                                parts.push(`
                                    <div class="cs-dup-warn">
                                        <b>Nomor ini udah dipakai member lain:</b>
                                        ${r.owners.map((x) => `<div>${rkEscapeHtml(x.username)} <small>${rkEscapeHtml(x.banks.join(", "))}</small></div>`).join("")}
                                        ${self ? "" : `<div class="cs-dup-hint"><b>Dikunci:</b> nomor yang udah dipakai ID lain gak bisa disimpan.</div>`}
                                    </div>`);
                            }
                            if (r.failed.length) {
                                parts.push(`<div class="cs-dup-info">Gagal ngecek member: ${rkEscapeHtml(r.failed.join(", "))}. Cek manual ya</div>`);
                            }
                            if (r.skipped) {
                                parts.push(`<div class="cs-dup-info">${r.skipped} member lain belum kecek (hasil pencarian kebanyakan). Cek manual ya</div>`);
                            }
                            if (!r.owners.length && !r.failed.length && !r.skipped && !self) {
                                parts.push(`<div class="cs-dup-ok">Nomor ini belum dipakai member lain</div>`);
                            }
                        }
                    } else if (dupRunning && dupRunning.no === no) {
                        parts.push(`<div class="cs-dup-info">Ngecek nomor ke member lain...</div>`);
                    }
                }
                dupBox.innerHTML = parts.join("");
            }

            function runDupCheck() {
                const no = rkDigits(accNoInput.value);
                if (!/^\d{8,20}$/.test(no)) {
                    dupChecked = { no: null, res: undefined };
                    renderDup();
                    return Promise.resolve({ no, res: undefined });
                }
                if (dupChecked.no === no) { renderDup(); return Promise.resolve(dupChecked); }
                if (dupRunning && dupRunning.no === no) return dupRunning.p;
                const p = csFindOtherOwners(no, playerId)
                    .then((res) => ({ no, res }))
                    .catch(() => ({ no, res: null }))
                    .then((out) => {
                        dupRunning = null;
                        if (rkDigits(accNoInput.value) === no) {
                            dupChecked = out;
                            renderDup();
                        }
                        return out;
                    });
                dupRunning = { no, p };
                renderDup();
                return p;
            }

            function csSaveDraft() {
                const no = rkDigits(accNoInput.value);
                csAddDraft = (no || bankValue) ? { playerId: String(playerId), no, bankValue, method } : null;
            }

            accNoInput.addEventListener("input", () => {
                confirmedNo = null;
                submitBtn.classList.remove("cs-confirm-save");
                if (!submitBtn.dataset.selfBlocked && !submitBtn.dataset.dupBlocked) submitBtn.textContent = "Simpan rekening";
                csSaveDraft();
                renderDup();
            });
            accNoInput.addEventListener("change", runDupCheck);
            const pillLabelByValue = {};
            effBankOptions.concat(effWalletOptions).forEach((o) => {
                pillLabelByValue[o.value] = o.name;
            });
            let method = null;
            let bankValue = null;

            // --- Wiring panel "atur" ---
            const applyHidden = (kind, value, hide) => {
                const arr = hiddenFilter[kind];
                const v = String(value);
                const at = arr.indexOf(v);
                if (hide && at === -1) arr.push(v);
                if (!hide && at !== -1) arr.splice(at, 1);
                const dm = kind === 'ewallet' ? '7' : '5';
                const pill = rkAddMount.querySelector(`.rk-pill[data-method="${dm}"][data-value="${CSS.escape(v)}"]`);
                if (pill) {
                    pill.classList.toggle('rk-hidden', hide);
                    if (hide && pill.classList.contains('active')) {
                        pill.classList.remove('active');
                        method = null;
                        bankValue = null;
                        renderDup();
                    }
                }
                rkSaveFilter(hiddenFilter);
            };

            rkAddMount.querySelectorAll(".rk-gear").forEach((gear) => {
                gear.addEventListener("click", () => {
                    const panel = rkAddMount.querySelector(`.rk-filter-panel[data-kind="${gear.dataset.kind}"]`);
                    if (!panel) return;
                    const open = panel.classList.toggle("rk-open");
                    gear.classList.toggle("rk-open", open);
                });
            });

            const paintChip = (chip, shown) => {
                chip.classList.toggle("on", shown);
                chip.querySelector(".rk-fc-ic").textContent = shown ? "✓" : "";
            };
            rkAddMount.querySelectorAll(".rk-filter-chip").forEach((chip) => {
                chip.addEventListener("click", () => {
                    const shown = !chip.classList.contains("on");
                    paintChip(chip, shown);
                    applyHidden(chip.dataset.kind, chip.dataset.value, !shown);
                });
            });

            rkAddMount.querySelectorAll(".rk-filter-all, .rk-filter-none").forEach((btn) => {
                btn.addEventListener("click", () => {
                    const hide = btn.classList.contains("rk-filter-none");
                    rkAddMount
                        .querySelectorAll(`.rk-filter-chip[data-kind="${btn.dataset.kind}"]`)
                        .forEach((chip) => {
                            paintChip(chip, !hide);
                            applyHidden(chip.dataset.kind, chip.dataset.value, hide);
                        });
                });
            });

            pills.forEach((pill) => {
                const full = pill.dataset.method === '7' ? walletFull : bankFull;
                if (full) {
                    pill.disabled = true;
                    return;
                }
                pill.addEventListener("click", () => {
                    pills.forEach((p) => p.classList.remove("active"));
                    pill.classList.add("active");
                    method = pill.dataset.method;
                    bankValue = pill.dataset.value;
                    csSaveDraft();
                    renderDup();
                });
            });

            // Isian yang belum disimpan dibalikin lagi (habis nonaktifin / aktifin rekening lain)
            if (csAddDraft && csAddDraft.playerId === String(playerId)) {
                const d = csAddDraft;
                if (d.bankValue) {
                    const pill = Array.from(pills).find((x) => x.dataset.value === d.bankValue && x.dataset.method === d.method);
                    if (pill && !pill.disabled) {
                        pills.forEach((x) => x.classList.remove("active"));
                        pill.classList.add("active");
                        method = d.method;
                        bankValue = d.bankValue;
                    }
                }
                if (d.no) accNoInput.value = d.no;
                runDupCheck();
            }

            // Simpan rekening baru. auto = dipanggil otomatis dari pesan staff:
            // kalau ada yang meragukan (nomor dobel / gagal ngecek), berhenti & nunggu klik manual.
            async function doSubmit(opts) {
                const auto = !!(opts && opts.auto);
                if (submitBtn.dataset.selfBlocked) return false;
                if (!bankValue) { rkToast("Pilih bank atau e-wallet dulu", "warn"); return false; }

                const nNow = method === '7' ? nWallet : nBank;
                if (nNow >= RK_MAX_PER_METHOD) {
                    rkToast(`Udah ${nNow}/${RK_MAX_PER_METHOD} ${method === '7' ? 'e-wallet' : 'bank'}, hapus yang lama dulu`, "warn");
                    return false;
                }
                const accNo = rkDigits(accNoInput.value);
                accNoInput.value = accNo;
                if (accNo.length < 8 || accNo.length > 20) { rkToast("Nomor rekening harus 8-20 digit angka", "warn"); return false; }
                // Tolak cuma kalau nomor DAN providernya sama.
                const dup = findSelfDup();
                if (dup) {
                    rkToast(`Nomor ini udah terdaftar di ${dup.bankName}`, "warn");
                    return false;
                }
                // Udah ketauan dipakai ID lain -> kunci, apapun yang terjadi (termasuk auto)
                if (dupChecked.no === accNo && csDupLocked(dupChecked.res)) {
                    renderDup();
                    rkToast(csDupLockMsg(dupChecked.res), "error");
                    return false;
                }
                if (confirmedNo !== accNo) {
                    submitBtn.disabled = true;
                    submitBtn.textContent = "Ngecek nomor...";
                    const chk = await runDupCheck();
                    if (csDupLocked(chk.res)) {
                        confirmedNo = null;
                        submitBtn.dataset.dupBlocked = "1";
                        submitBtn.classList.add("cs-confirm-save");
                        submitBtn.textContent = "Dikunci (dipakai ID lain)";
                        rkToast(csDupLockMsg(chk.res), "error");
                        return false;
                    }
                    submitBtn.disabled = false;
                    const problem = csDupProblem(chk.res);
                    if (problem) {
                        confirmedNo = accNo;
                        submitBtn.classList.add("cs-confirm-save");
                        submitBtn.textContent = "Tetap simpan";
                        rkToast(auto
                            ? `Auto simpan berhenti: ${problem}. Cek dulu, kalau aman klik "Tetap simpan"`
                            : `${problem}. Klik sekali lagi kalau tetap mau simpan`, "warn");
                        return false;
                    }
                    submitBtn.textContent = "Simpan rekening";
                }
                submitBtn.disabled = true;
                submitBtn.textContent = auto ? "Nyimpen otomatis..." : "Nyimpen...";
                const liveName = container.dataset.accName || accountName || "";
                try {
                    const { ok, payload, text } = await rkAddBankAccount({
                        playerId,
                        method,
                        bankValue,
                        accNo,
                        accName: liveName.toUpperCase(),
                        token,
                    });

                    const raw = String(text || '').trim().toLowerCase();
                    const boolFalse = payload === false || raw === 'false' || raw === '0';
                    const boolTrue = payload === true || raw === 'true' || raw === '1';
                    const errorInHtml = /has been registered|already (exist|registered)|sudah terdaftar|duplicate/i.test(text || '');
                    const objFailed = payload && typeof payload === 'object'
                        && (payload.exists || payload.status === 0 || payload.error);

                    const failedByResponse = !ok || boolFalse || errorInHtml || objFailed;

                    if (failedByResponse) {
                        const msg = (payload && typeof payload === 'object' && (payload.message || payload.m))
                            || (boolFalse ? "Ditolak server, kemungkinan nomornya udah terdaftar"
                                : errorInHtml ? "Nomor rekening udah terdaftar"
                                : "Gagal nyimpen, mungkin nomornya udah terdaftar atau kena suspend");
                        rkToast(msg, "error");
                        return false;
                    }

                    submitBtn.textContent = "Ngecek...";
                    const exists = await rkVerifyAccountExists(playerId, accNo, bankValue, pillLabelByValue[bankValue]);
                    if (exists === true || boolTrue) {
                        csAddDraft = null;
                        if (csPendingDeactivate) csReplaceSaved = true;
                    }
                    // Nonaktifin otomatis cuma kalau rekening baru udah kecek beneran ada
                    if (exists === true && csPendingDeactivate && csAutoEnabled()) {
                        csAutoDeactArmed = { playerId: String(playerId), newNo: accNo, newBank: pillLabelByValue[bankValue] || "" };
                    }
                    if (exists === true) {
                        rkToast(csAutoDeactArmed
                            ? `Rekening baru udah masuk. Lanjut ${csOldVerb()} yang lama...`
                            : csReplaceSaved ? `Rekening baru udah masuk. Sekarang ${csOldVerb()} yang lama` : "Rekening baru udah masuk", "ok");
                    } else if (exists === false) {
                        rkToast("Gagal, rekeningnya gak ada setelah disimpan. Cek lewat panel ya.", "error");
                    } else {
                        rkToast(boolTrue
                            ? "Server bilang sukses tapi belum bisa dicek, cek manual ya"
                            : "Gak bisa dipastiin kesimpen atau belum, cek manual di panel", "warn");
                    }
                    // Kalau auto lagi jalan, flag busy dilepas dulu biar nonaktifin otomatis bisa lanjut
                    csAutoBusy = false;
                    reload();
                    return exists === true;
                } catch (err) {
                    rkToast("Gagal nyimpen: " + err.message, "error");
                    return false;
                } finally {
                    submitBtn.disabled = false;
                    submitBtn.classList.remove("cs-confirm-save");
                    submitBtn.textContent = "Simpan rekening";
                }
            }

            submitBtn.addEventListener("click", () => doSubmit({ auto: false }));
            rkAddMount._csSubmit = doSubmit;
        }

        return { search: runRkSearch, selectedId: () => rkSelected.playerId };
    })();
})();

/* ============================================================================
   BULK ADJUSTMENT (ADD & KURANG) — UG & GIGA  [v5 - TID UG gak kebaca nominal lagi]
   ----------------------------------------------------------------------------
   - Tombol "Bulk ..." nempel di sebelah judul halaman. Klik buat buka/tutup.
   - Input: tempel daftar -> jadi TABEL yang bisa diedit per baris (ID/nominal/alasan).
   - Alasan bisa diketik sendiri, atau isi yang kosong lewat preset default.
   - Batas 15 member per sekali jalan.
   - Member yang ke-skip / gagal ditampilin di bawah panel lengkap sama alasannya,
     bisa disalin, dan ikut ditulis di popup "SELESAI".
   - TID UG (angka polos 9+ digit, mis. 169083166) dibaca sebagai ALASAN, bukan nominal.
   ============================================================================ */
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
            if (MODE === "add") buildPanel("qris");   // tombol "QRISHOKI add saldo" di halaman Admin Deposit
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


// WD Checker sekarang jadi web sendiri: https://stevenkwok07.github.io/admin/ (pakai ekstensi folder ext).

})(); // akhir CS CORE wrapper