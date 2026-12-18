// Bikin ext/content.js (CS Tools di halaman BO) dari userscript (header ==UserScript== dibuang, isinya sama persis).
// Jalanin tiap kali userscript diubah:  node tools/build.js
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "userscript", "WD-Checker-CS-Tools.user.js"), "utf8");
const end = "// ==/UserScript==";
const i = src.indexOf(end);
if (i < 0) throw new Error("header ==UserScript== nggak ketemu");
const body = "// Dibuat otomatis dari userscript/WD-Checker-CS-Tools.user.js oleh tools/build.js — jangan diedit langsung.\n" + src.slice(i + end.length).replace(/^\s+/, "");
fs.writeFileSync(path.join(root, "ext", "content.js"), body);
console.log("ext/content.js dibuat");

// ---------------------------------------------------------------------------
// cs-panel.js — panel CS Tools (Account Listing) buat web WD Checker (tab Rekening Member).
// Kode CS Tools yang sama persis, dijalanin di web dengan:
//   location -> alamat BO web yang dipilih, fetch -> lewat ekstensi ke BO itu,
//   Ganti nama -> request langsung (ctx.rename), logo -> nama web.
// ---------------------------------------------------------------------------
{
  const L = src.split("\n");
  const cari = (re, dari = 0) => { for (let i = dari; i < L.length; i++) if (re.test(L[i])) return i; throw new Error("nggak ketemu: " + re); };
  const aCS = cari(/^const CS = \{/), aLight = cari(/^\(function injectLightTheme\(\) \{/);
  const endLight = cari(/^\}\)\(\);$/, aLight);
  const aMain = cari(/^\(function \(\) \{$/, endLight + 1), endMain = cari(/^\}\)\(\);$/, aMain + 1);
  let main = L.slice(aMain, endMain + 1).join("\n");
  // Ganti nama: bukan klik-klik tabel BO, tapi request langsung lewat web
  const a = main.indexOf("            async function attempt() {");
  const b = main.indexOf("            try {\n                if (!pid) throw new Error(\"pilih member dulu");
  if (a < 0 || b < 0) throw new Error("blok ganti nama CS Tools nggak ketemu");
  main = main.slice(0, a) + "            async function attempt() {\n                return ctx.rename(pid, newName);\n            }\n\n" + main.slice(b);
  // Panel beberapa web bisa hidup barengan (yang nggak kelihatan tetap jalan): form cari per web, notif nyebut nama web
  const ganti = (dari, ke, n) => { const p = main.split(dari); if (p.length !== n + 1) throw new Error("patch panel nggak cocok: " + dari); main = p.join(ke); };
  ganti("document.querySelector('#member_search_form')", "ctx.form", 2);
  ganti("if (rkToastHost && rkToastHost.isConnected) return rkToastHost;", "rkToastHost = document.getElementById('csToastHost'); if (rkToastHost) return rkToastHost;", 1);
  // logo cadangan (MEGA777) nggak dipakai di web: header selalu nama web yang dipilih
  ganti("const src = (pageLogo && pageLogo.src) || RK_FALLBACK_LOGO[RK_SITE];", 'const src = ""; brand.appendChild(CS.brandChip("cs-logo-chip cs-nama-web"));', 1);
  ganti("text.textContent = msg;", "text.textContent = ctx.label() + msg;", 1);
  const out = `// Dibuat otomatis dari userscript/WD-Checker-CS-Tools.user.js oleh tools/build.js — jangan diedit langsung.
// Panel CS Tools (Account Listing) buat tab Rekening Member di web WD Checker.
window.csMount = function (ctx) {
"use strict";
const location = ctx.location, fetch = ctx.fetch, PW = window;
${L.slice(aCS, endLight + 1).join("\n")}
// logo brand: pakai nama web (web WD Checker nggak punya logo BO)
CS.brandChip = (cls) => { const c = document.createElement("div"); c.className = cls; const t = document.createElement("span"); t.textContent = ctx.nama; c.appendChild(t); return c; };
${main}
};
`;
  fs.writeFileSync(path.join(root, "cs-panel.js"), out);
  console.log("cs-panel.js dibuat");

  // -------------------------------------------------------------------------
  // cs-saldo.js — modul Bulk saldo (add / kurang) buat tab Saldo di web. Kode sama persis, tanpa QRISHOKI.
  // -------------------------------------------------------------------------
  const aBulk = cari(/^\(function \(\) \{$/, cari(/BULK ADJUSTMENT/)), endBulk = cari(/^\}\)\(\);$/, aBulk);
  const bulk = L.slice(aBulk, endBulk + 1).join("\n"), reQris = /^.*if \(MODE === "add"\) buildPanel\("qris"\);.*$/m;
  if (!reQris.test(bulk)) throw new Error("boot QRISHOKI nggak ketemu");
  fs.writeFileSync(path.join(root, "cs-saldo.js"), `// Dibuat otomatis dari userscript/WD-Checker-CS-Tools.user.js oleh tools/build.js — jangan diedit langsung.
// Panel add / cut saldo buat tab Saldo di web WD Checker. Balikin elemen panelnya.
window.csSaldoMount = function (ctx) {
"use strict";
const location = ctx.location, fetch = ctx.fetch, PW = window;
const confirm = (t) => window.confirm("WEB: " + ctx.nama + "\\n\\n" + t);   // nama web selalu kelihatan sebelum saldo dikirim
${L.slice(aCS, endLight + 1).join("\n")}
CS.token = () => "web";   // token aslinya diisi fetchWeb (app.js), sesuai web panel ini
CS.brandChip = (cls) => { const c = document.createElement("div"); c.className = cls; const t = document.createElement("span"); t.textContent = ctx.nama; c.appendChild(t); return c; };
${bulk.replace(reQris, "")}
const panel = document.getElementById("bulkSaldoPanel"), back = document.getElementById("bulkSaldoBack");
panel.classList.remove("bs-hide"); panel.remove(); back.remove();
return panel;
};
`);
  console.log("cs-saldo.js dibuat");
}
