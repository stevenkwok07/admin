// CS Tools di halaman BO: nyampein status login (dari web WD Checker / chrome.storage) ke content.js lewat atribut <html>,
// dan nyimpen login dari form login di halaman BO.
(() => {
  if (!/admin|backoffice/i.test(location.hostname)) return;
  const HASH = "84e3bfd7967757b90c0ee2ec01e06ec0090c625af5ab4e43248a4ecdc3b1ec3e";
  const de = document.documentElement;
  de.setAttribute("data-wdc-ext", "1");
  chrome.storage.local.get("wdcAuth").then(({ wdcAuth }) => {
    const ok = !!wdcAuth && wdcAuth.h === HASH && wdcAuth.until > Date.now();
    de.setAttribute("data-wdc-auth", ok ? HASH : "");
  });
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.wdcLogin !== HASH) return;
    chrome.storage.local.set({ wdcAuth: { h: HASH, until: Date.now() + 12 * 3600e3 } });
    de.setAttribute("data-wdc-auth", HASH);
  });
})();
