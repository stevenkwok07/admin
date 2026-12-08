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
