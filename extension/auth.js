// Dipakai bareng bridge.js dan popup.js. Hash harus sama dengan WDC_AUTH_HASH di script utama.
const WDC_AUTH_HASH = "84e3bfd7967757b90c0ee2ec01e06ec0090c625af5ab4e43248a4ecdc3b1ec3e";
const WDC_AUTH_JAM = 12;
async function wdcHash(id, pw) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("wdc-v1|" + String(id).trim().toUpperCase() + "|" + String(pw)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function wdcStatus() {
  const { wdcAuth } = await chrome.storage.local.get("wdcAuth");
  return !!wdcAuth && wdcAuth.h === WDC_AUTH_HASH && wdcAuth.until > Date.now() ? wdcAuth : null;
}
