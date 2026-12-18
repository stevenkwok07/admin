// WD CHECKER — Jembatan (web GitHub Pages <-> BO) + CS Tools di halaman BO.
// Web kirim pesan ke sini -> ekstensi ngambil halaman BO pakai login profile Chrome ini, atau pakai cookie tempel
// (BO yang login-nya di profile lain) lewat aturan declarativeNetRequest.
// Keamanan: cuma nerima pesan dari web yang terdaftar (externally_connectable + cek origin), cuma sesudah login WD Checker,
// cuma ke domain BO yang udah disimpan, cuma ke halaman BO yang dipakai WD Checker. Cookie disimpan di ekstensi (PC ini),
// nggak pernah dikirim balik ke web.
const VERSI = chrome.runtime.getManifest().version;
const WEB = 'https://stevenkwok07.github.io/admin/';
const ASAL_OK = /^(https:\/\/stevenkwok07\.github\.io|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;
const AUTH_HASH = '84e3bfd7967757b90c0ee2ec01e06ec0090c625af5ab4e43248a4ecdc3b1ec3e';
const AUTH_JAM = 12;
const RULE0 = 8000;

chrome.action.onClicked.addListener(async () => {
  const [ada] = await chrome.tabs.query({ url: WEB + '*' });
  if (ada) { await chrome.tabs.update(ada.id, { active: true }); await chrome.windows.update(ada.windowId, { focused: true }); }
  else await chrome.tabs.create({ url: WEB });
});

// ---------- login WD Checker (sama dengan login CS Tools di halaman BO) ----------
async function sudahLogin() {
  const { wdcAuth } = await chrome.storage.local.get('wdcAuth');
  return !!wdcAuth && wdcAuth.h === AUTH_HASH && wdcAuth.until > Date.now();
}

// ---------- daftar web ----------
// cfg = { webs:[{id, nama, bo (origin), mode:'profile'|'cookie', cookie, off}] }
const ambilCfg = async () => (await chrome.storage.local.get('cfg')).cfg || { webs: [] };
const host = o => { try { return new URL(o).hostname; } catch (e) { return ''; } };
async function pasangAturan(cfg) {
  const lama = (await chrome.declarativeNetRequest.getSessionRules()).map(r => r.id).filter(id => id >= RULE0 && id < RULE0 + 500);
  const add = [];
  (cfg.webs || []).forEach((w, i) => {
    if (w.mode !== 'cookie' || !w.cookie || !host(w.bo)) return;
    add.push({ id: RULE0 + i, priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'cookie', operation: 'set', value: w.cookie }] },
      // TAB_ID_NONE = request dari ekstensi ini sendiri (bukan dari tab BO) -> login BO di tab biasa nggak kesentuh
      condition: { requestDomains: [host(w.bo)], tabIds: [chrome.tabs.TAB_ID_NONE], resourceTypes: ['xmlhttprequest', 'other'] } });
  });
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: lama, addRules: add });
}
let aturanSiap = null;
const siapkanAturan = () => aturanSiap || (aturanSiap = ambilCfg().then(pasangAturan).catch(e => { aturanSiap = null; throw e; }));
const cfgBuatWeb = c => ({ webs: (c.webs || []).map(w => Object.assign({}, w, { cookie: '', adaCookie: !!w.cookie })) });

// halaman BO yang boleh diakses web (path doang, tanpa ?query)
const BOLEH = [
  /^\/(instanttransaction|transactions\/instant_transaction)$/,                    // token
  /^\/(new_instanttransaction\/ajax|transactions\/new_instant_transaction\/ajax)$/, // daftar WD pending
  /^\/(getStatement|getGameStatement_new_v2)\/[\w-]+$/,                            // Game Statement
  /^\/player_report(_new_v2)?\/[\w-]+$/,                                            // Turn Over
  /^\/member_details\/(details|bank_listing)\/[\w-]+$/, /^\/member_details\/bank_listing$/,
  /^\/member_details\/(edit_bank|delete_bank)\/[\w-]+$/, /^\/member_details\/delete_bank$/,
  /^\/add_bank_listing(\/[\w-]+)?$/, /^\/add_new_bank$/, /^\/check_edit_acc$/,       // rekening member
  /^\/account_listing(\/[\w-]+)?$/,                                                // cari member (UG: /account_listing/<ID agent>)
  /^\/_account_listing\/[\w-]+$/, /^\/update_account_listing$/,                   // ganti nama (UG / GIGA)
  /^\/admin_deposit_form$/, /^\/admin_Withdrawal_form\/[^/]+$/,                     // saldo: cari member + cek saldo
  /^\/save_admin_deposit_excel$/, /^\/save_admin_withdrawal$/,                     // saldo: add / cut (adjustment)
  /^(\/[\w-]+)*\/confirm\/[A-Za-z0-9][^/]*(\/[\w-]+)*$/, /^(\/[\w-]+)*\/confirm_withdraw(\/[^/]+)*$/   // saldo: confirm di Instant
];

async function proses(m) {
  switch (m.op) {
    case 'ping': return { versi: VERSI, auth: await sudahLogin() };
    case 'login': {
      if (m.h !== AUTH_HASH) throw new Error('ID / password salah');
      await chrome.storage.local.set({ wdcAuth: { h: AUTH_HASH, until: Date.now() + AUTH_JAM * 3600e3 } });
      return { auth: true };
    }
    case 'logout': await chrome.storage.local.remove('wdcAuth'); return { auth: false };
  }
  if (!(await sudahLogin())) throw Object.assign(new Error('login WD Checker dulu'), { auth: true });
  switch (m.op) {
    case 'cfg': return cfgBuatWeb(await ambilCfg());
    case 'simpanCfg': {
      const lama = await ambilCfg(), baru = m.cfg || {};
      const webs = (baru.webs || []).slice(0, 60).map(w => {
        const asal = (lama.webs || []).find(x => x.id === w.id) || {};
        let bo = ''; try { const u = new URL(String(w.bo || '').trim()); if (/^https?:$/.test(u.protocol)) bo = u.origin; } catch (e) { /* */ }
        const cookie = w.hapusCookie ? '' : (w.cookie ? String(w.cookie) : (asal.cookie || ''));
        return { id: String(w.id), nama: String(w.nama || '').slice(0, 40), bo, mode: w.mode === 'cookie' ? 'cookie' : 'profile', cookie, off: !!w.off };
      }).filter(w => w.bo);
      const cfg = { webs };
      await chrome.storage.local.set({ cfg });
      aturanSiap = null; await siapkanAturan();
      return cfgBuatWeb(cfg);
    }
    case 'bo': {
      await siapkanAturan();
      const cfg = await ambilCfg(), w = (cfg.webs || []).find(x => x.id === m.web);
      if (!w || !w.bo) throw new Error('web belum disimpan');
      const path = String(m.path || ''), p0 = path.split('?')[0];
      if (!path.startsWith('/') || !BOLEH.some(re => re.test(p0))) throw new Error('halaman BO nggak diizinkan: ' + p0);
      if (w.mode === 'cookie' && !w.cookie) throw new Error('login BO = cookie tempel, tapi cookie belum ditempel');
      const post = String(m.method || 'GET').toUpperCase() === 'POST';
      const headers = post ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' } : (m.xhr ? { 'X-Requested-With': 'XMLHttpRequest' } : {});
      const res = await fetch(w.bo + path, { method: post ? 'POST' : 'GET', credentials: w.mode === 'cookie' ? 'omit' : 'include', cache: 'no-store',
        headers, body: post ? String(m.body || '') : undefined, redirect: m.manual ? 'manual' : 'follow' });
      return { status: res.status, url: res.url, type: res.type, ct: res.headers.get('content-type') || '', text: await res.text() };
    }
  }
  throw new Error('perintah nggak dikenal');
}

chrome.runtime.onMessageExternal.addListener((m, sender, balas) => {
  if (!ASAL_OK.test(sender.origin || '')) { balas({ ok: false, err: 'web ini nggak diizinkan' }); return false; }
  // service worker dimatiin Chrome kalau 30 dtk diem — selama nunggu BO, panggil API ringan biar tetap hidup
  const hidup = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20e3);
  proses(m || {}).then(data => balas({ ok: true, data }), e => balas({ ok: false, err: String(e && e.message || e), auth: !!(e && e.auth) })).finally(() => clearInterval(hidup));
  return true;
});
chrome.runtime.onStartup.addListener(() => { siapkanAturan().catch(() => {}); });
chrome.runtime.onInstalled.addListener(() => { siapkanAturan().catch(() => {}); });
