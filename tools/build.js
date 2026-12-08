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
}
