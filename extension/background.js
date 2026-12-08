// Ngambil halaman BO web lain buat WD Checker multi web, pakai login (cookie) yang ada di Chrome profile ini.
// Cuma mau ke alamat panel admin, cuma kalau udah login extension, dan cuma dari tab panel admin.
const WDC_AUTH_HASH = "84e3bfd7967757b90c0ee2ec01e06ec0090c625af5ab4e43248a4ecdc3b1ec3e";
const bolehHost = (h) => /admin|backoffice/i.test(h);
chrome.runtime.onMessage.addListener((m, sender, kirim) => {
  if (!m || m.type !== "wdcFetch") return;
  (async () => {
    try {
      const asal = new URL(sender.url || (sender.tab && sender.tab.url) || "about:blank");
      if (!bolehHost(asal.hostname)) throw new Error("ditolak: bukan dari panel admin");
      const u = new URL(m.url);
      if (!/^https?:$/.test(u.protocol) || !bolehHost(u.hostname)) throw new Error("ditolak: alamat bukan panel admin");
      const { wdcAuth } = await chrome.storage.local.get("wdcAuth");
      if (!wdcAuth || wdcAuth.h !== WDC_AUTH_HASH || wdcAuth.until < Date.now()) throw new Error("login extension dulu");
      const method = String(m.method || "GET").toUpperCase();
      const r = await fetch(u.href, {
        method, headers: m.headers || {}, body: method === "GET" ? undefined : (m.body || undefined),
        credentials: "include", redirect: "follow", cache: "no-store",
      });
      kirim({ status: r.status, url: r.url, text: await r.text() });
    } catch (e) {
      kirim({ err: e.message || String(e) });
    }
  })();
  return true;
});
