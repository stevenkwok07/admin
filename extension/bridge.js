// Jalan di dunia extension (bukan halaman). Tugasnya cuma nyampein status login dari chrome.storage
// ke script utama (content.js, jalan di halaman) lewat atribut di <html>, dan nyimpen login dari form di halaman.
(() => {
  if (!/admin|backoffice/i.test(location.hostname)) return;
  const HASH = "84e3bfd7967757b90c0ee2ec01e06ec0090c625af5ab4e43248a4ecdc3b1ec3e";
  const de = document.documentElement;
  de.setAttribute("data-wdc-ext", "1");
  chrome.storage.local.get("wdcAuth").then(({ wdcAuth }) => {
    const ok = !!wdcAuth && wdcAuth.h === HASH && wdcAuth.until > Date.now();
    de.setAttribute("data-wdc-auth", ok ? HASH : "");
  });
  // request ke web lain (WD Checker multi web) -> diterusin ke background extension
  window.addEventListener("message", (e) => {
    const d = e.data;
    if (e.source !== window || !d || typeof d.wdcReq !== "string") return;
    const balas = (x) => window.postMessage(Object.assign({ wdcRes: d.wdcReq }, x), location.origin);
    try {
      chrome.runtime.sendMessage({ type: "wdcFetch", url: d.url, method: d.method, headers: d.headers, body: d.body }, (r) => {
        if (chrome.runtime.lastError) return balas({ err: chrome.runtime.lastError.message });
        balas(r || { err: "background nggak jawab" });
      });
    } catch (err) { balas({ err: "extension di-update, refresh halaman ini" }); }
  });
  // form login di halaman -> simpan global (berlaku di semua web)
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.wdcLogin !== HASH) return;
    const until = Math.min(+e.data.until || 0, Date.now() + 12 * 3600e3);
    chrome.storage.local.set({ wdcAuth: { h: HASH, until } });
    de.setAttribute("data-wdc-auth", HASH);
  });
})();
