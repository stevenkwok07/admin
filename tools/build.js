// Bikin extension/content.js dari userscript (header ==UserScript== dibuang, isinya sama persis).
// Jalanin tiap kali userscript diubah:  node tools/build.js
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "userscript", "WD-Checker-CS-Tools.user.js"), "utf8");
const end = "// ==/UserScript==";
const i = src.indexOf(end);
if (i < 0) throw new Error("header ==UserScript== nggak ketemu");
const ver = (src.match(/@version\s+(\S+)/) || [])[1];
const body = "// Dibuat otomatis dari userscript/WD-Checker-CS-Tools.user.js oleh tools/build.js — jangan diedit langsung.\n" + src.slice(i + end.length).replace(/^\s+/, "");
fs.writeFileSync(path.join(root, "extension", "content.js"), body);
const mf = path.join(root, "extension", "manifest.json");
const m = JSON.parse(fs.readFileSync(mf, "utf8"));
if (ver && m.version !== ver) { m.version = ver; fs.writeFileSync(mf, JSON.stringify(m, null, 2) + "\n"); }
console.log("extension/content.js dibuat (versi " + (ver || "?") + ")");
