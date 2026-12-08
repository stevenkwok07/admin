const $ = (id) => document.getElementById(id);
async function tampil() {
  const a = await wdcStatus();
  $("masuk").hidden = !!a;
  $("sudah").hidden = !a;
  if (a) $("info").textContent = "✓ Udah login · berlaku sampai " + new Date(a.until).toLocaleString("id-ID");
  else setTimeout(() => $("uid").focus(), 30);
}
$("masuk").addEventListener("submit", async (e) => {
  e.preventDefault();
  const h = await wdcHash($("uid").value, $("pw").value);
  if (h !== WDC_AUTH_HASH) { $("err").textContent = "ID atau password salah"; $("pw").value = ""; return; }
  await chrome.storage.local.set({ wdcAuth: { h, until: Date.now() + WDC_AUTH_JAM * 3600e3 } });
  $("pw").value = "";
  tampil();
});
$("keluar").addEventListener("click", async () => { await chrome.storage.local.remove("wdcAuth"); tampil(); });
tampil();
