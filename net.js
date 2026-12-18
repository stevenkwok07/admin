// WD CHECKER — akses BO lewat ekstensi (login profile Chrome / cookie tempel) + baca data WD, Game Statement,
// Turn Over, rekening member. Dipakai app.js. Cuma ngirim ke BO lewat ekstensi.
'use strict';
const BATAS = 2000000;                      // WD >= ini = baris biru + dicek member detail-nya
const WL_TTL_MS = 60 * 1000;                // cache Game Statement 1 menit per member
const GATEWAYS = [
  {k:'BCA',a:['bca']},{k:'BNI',a:['bni']},{k:'MANDIRI',a:['mandiri']},{k:'BSI',a:['bsi','syariah indonesia']},{k:'BRI',a:['bri']},
  {k:'SEABANK',a:['seabank','sea bank']},{k:'SUPERBANK',a:['superbank','super bank']},{k:'BANK NEO',a:['bank neo','neo commerce','neo']},
  {k:'BANK JAGO',a:['bank jago','jago']},{k:'CIMB NIAGA',a:['cimb niaga','niaga']},
  {k:'OVO',a:['ovo']},{k:'DANA',a:['dana']},{k:'LINKAJA',a:['linkaja','link aja']},{k:'GOPAY',a:['gopay','go pay']}
];
// ===== HELPER =====
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const jam = d => pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
const formatRibuan = v => String(v).replace(/[^0-9]/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const angka = s => { const n = parseFloat(String(s).replace(/,/g, '')); return isNaN(n) ? null : n; };
const htmlDoc = t => new DOMParser().parseFromString(t, 'text/html');
async function salin(t){
  try{ await navigator.clipboard.writeText(t); }
  catch(e){ const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
}

// ==========================================================
// 🌐 DAFTAR WEB — disimpan di ekstensi Jembatan (cookie tempel juga di sana, nggak pernah balik ke web)
// ==========================================================
const jenisSitus = host => /(^|\.)ug[a-z0-9]*-admin/i.test(host) ? 'ug' : 'giga';
let SITES = [];
function setSites(webs){
  SITES = (webs || []).filter(w => w && w.bo).map(w => ({id:String(w.id), origin:w.bo, nama:String(w.nama || new URL(w.bo).hostname).toUpperCase().slice(0, 20),
    off:!!w.off, mode:w.mode === 'cookie' ? 'cookie' : 'profile', adaCookie:!!w.adaCookie, lokal:false, jenis:jenisSitus(new URL(w.bo).hostname)}));
}
const siteDari = id => SITES.find(x => x.id === id) || null;
const ST = new Map();   // site.id -> {st:'load'|'ok'|'login'|'err', pesan, n, t}
const WARNA_WEB = ['#a78bfa','#60a5fa','#34d399','#fbbf24','#f472b6','#22d3ee','#fb923c','#a3e635','#f87171','#c084fc','#2dd4bf','#facc15','#38bdf8','#e879f9','#4ade80'];
const warnaWeb = id => WARNA_WEB[Math.max(0, SITES.findIndex(x => x.id === id)) % WARNA_WEB.length];
const chipWeb = id => { const s = siteDari(id); return `<span class="bd web" style="color:${warnaWeb(id)};border-color:${warnaWeb(id)}55">${esc(s ? s.nama : id)}</span>`; };

// ---------- ekstensi Jembatan ----------
const EXT_ID = 'mpopnpmfckpbocgfbmahnknnphnedkdp';
const VERSI_EXT_MIN = '3.1.1';
const VERSI_EXT_SALDO = '3.2.0';            // tab Saldo butuh ekstensi ini (tab lain tetap jalan di versi lama)
const HDR_POST = {'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','X-Requested-With':'XMLHttpRequest'};
function kirim1(pesan){
  return new Promise((res, rej) => {
    const rt = window.chrome && window.chrome.runtime;
    if(!rt || !rt.sendMessage) return rej(Object.assign(new Error('ekstensi WD Checker belum terpasang (atau bukan Chrome)'), {noExt:true}));
    try{
      rt.sendMessage(EXT_ID, pesan, b => {
        const le = rt.lastError;
        if(le){
          const msg = String(le.message || '');
          if(/message channel closed/i.test(msg)) return rej(Object.assign(new Error('koneksi ke ekstensi putus (BO lagi lambat) — coba lagi'), {putus:true}));
          return rej(Object.assign(new Error('ekstensi WD Checker belum terpasang / mati di profile ini'), {noExt:true}));
        }
        if(!b) return rej(new Error('ekstensi nggak jawab'));
        if(!b.ok){ if(b.auth && typeof window.onAuthHabis === 'function') window.onAuthHabis(); return rej(Object.assign(new Error(b.err || 'ekstensi error'), {auth: !!b.auth})); }
        res(b.data);
      });
    }catch(e){ rej(Object.assign(new Error('ekstensi WD Checker belum terpasang'), {noExt:true})); }
  });
}
// pesan putus di tengah (service worker ekstensi di-restart Chrome) -> coba ulang 2x.
// pesan.sekali = JANGAN diulang (add / cut / confirm saldo: BO bisa aja udah proses, diulang = dobel)
async function kirimExt(pesan){
  for(let i = 0; ; i++){
    try{ return await kirim1(pesan); }
    catch(e){ if(!e.putus || pesan.sekali || i >= 2) throw e; await sleep(1500); }
  }
}
const lebihBaru = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for(let i = 0; i < 3; i++) if((x[i]||0) !== (y[i]||0)) return (x[i]||0) > (y[i]||0); return false; };
async function req(site, path, o = {}){
  const u = new URL(path, site.origin + '/');
  if(u.origin !== site.origin) throw new Error('alamat di luar web ' + site.nama);
  const d = await kirimExt({op:'bo', web:site.id, path:u.pathname + u.search, method:o.method || 'GET', body:o.body || '', xhr: !!(o.headers && o.headers['X-Requested-With'])});
  const fin = d.url || u.href;
  return {ok: d.status >= 200 && d.status < 300, status: d.status, url: fin, redirected: /\/(login|signin)\b/i.test(fin), text: async () => d.text || ''};
}
function cekRes(res){
  if(res.redirected) throw new Error('sesi BO habis');
  if(res.status === 401) throw new Error('sesi BO habis');
  if(!res.ok) throw new Error('HTTP ' + res.status);
}
const halLogin = doc => !!doc.querySelector('input[type=password]') && !doc.querySelector('#searchtransaction, #member_search_form, .navbar-brand, nav');
const INSTANT = s => s.jenis === 'ug' ? '/instanttransaction' : '/transactions/instant_transaction';
const INSTANT_AJAX = s => s.jenis === 'ug' ? '/new_instanttransaction/ajax' : '/transactions/new_instant_transaction/ajax';
const TOK = new Map();
async function tok(site, baru){
  if(!baru && TOK.has(site.id)) return TOK.get(site.id);
  const r = await req(site, INSTANT(site));
  cekRes(r);
  const doc = htmlDoc(await r.text());
  const t = (doc.querySelector('meta[name="csrf-token"]') || {}).content;
  if(!t || halLogin(doc)) throw new Error('sesi BO habis');
  TOK.set(site.id, t);
  return t;
}
// POST form + _token. Token kadaluarsa (419) -> ambil token baru, coba sekali lagi.
async function kirim(site, path, fields, headers){
  let r;
  for(let i = 0; i < 2; i++){
    const body = new URLSearchParams(Object.assign({_token: await tok(site, i > 0)}, fields)).toString();
    r = await req(site, path, {method:'POST', headers: headers || HDR_POST, body});
    if(r.status !== 419) return r;
  }
  return r;
}

// ===== BACA TABEL INSTANT TRANSACTION =====
const ANCHORS = new Map(); // key -> {href}
function cariTabel(doc){
  const t = [...doc.querySelectorAll('table')];
  const isi = t.filter(x => x.querySelector('tbody .rejectSingle, tbody .confirm-link, tbody input.multi_check'));
  if(isi.length) return isi.sort((a,b) => b.querySelectorAll('tbody tr').length - a.querySelectorAll('tbody tr').length)[0];
  const trx = t.filter(x => [...x.querySelectorAll('thead th')].some(th => /transaction id/i.test(th.textContent)));
  return trx.sort((a,b) => b.querySelectorAll('tbody tr').length - a.querySelectorAll('tbody tr').length)[0] || null;
}
function kolom(table){
  const ths = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim().toLowerCase());
  const f = (re, def) => { const i = ths.findIndex(t => re.test(t)); return i >= 0 ? i : def; };
  return { date:f(/transaction date/,1), trx:f(/transaction id/,2), acc:f(/^account name/,3), user:f(/username/,4), method:f(/fund method/,6), bank:f(/bank details/,7), status:f(/^status/,8), debit:f(/^debit/,10) };
}
const norm = t => ' ' + String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
function matchGw(teks){
  const n = norm(teks);
  const o = GATEWAYS.find(o => o.a.some(a => n.includes(' ' + a + ' ')));
  return o ? o.k : null;
}
const teksSel = el => el ? (el.innerText || el.textContent || '') : '';
function getNominal(tr, td){
  const cell = tr.querySelector('td.td_debit') || td; if(!cell) return null;
  const div = cell.querySelector('div');
  const n = parseFloat(teksSel(div || cell).trim().replace(/,/g, ''));
  return isNaN(n) ? null : Math.floor(n);
}
function isDouble(tr){
  if(/double\s*confirm/i.test(tr.textContent)) return true;
  return !!tr.querySelector('[class*="double" i],[onclick*="double" i],[data-url*="double" i],[href*="double" i],[data-double="1"]');
}
const adaReject = tr => [...tr.querySelectorAll('a,button')].some(x => /\/reject/i.test(x.getAttribute('data-url') || x.getAttribute('href') || ''));
function rekDari(td){
  if(!td) return {no:'', nama:''};
  const el = td.querySelector('.text-primary');
  const no = el ? el.textContent.replace(/\s+/g, '').trim() : ((td.textContent.match(/\d[\d\s-]{5,}\d/) || [''])[0].replace(/[\s-]/g, ''));
  const c = td.cloneNode(true); if(c.querySelector('.text-primary')) c.querySelector('.text-primary').remove();
  const nama = c.textContent.replace(/\s+/g, ' ').trim();
  return {no, nama: nama.replace(no, '').trim()};
}
// Username dari sel kolom Username (sel bisa berisi badge "First Time" + ikon copy)
function userDariSel(td){
  if(!td) return '';
  const a = [...td.querySelectorAll('a')].find(x => (x.textContent || '').trim());
  const t = ((a ? a.textContent : teksSel(td)) || '').trim().replace(/\s+/g, ' ');
  return t.replace(/^(first\s*time|new\s*member|new|vip)\s+/i, '').trim();
}
// Baris pending dari satu tabel Instant Transaction (punya web `site`)
function scan(site, t){
  if(!t) return [];
  const k = kolom(t), out = [];
  t.querySelectorAll('tbody tr').forEach((tr, i) => {
    const tds = tr.children; if(tds.length < 6) return;
    const dbl = isDouble(tr);
    const cb = tr.querySelector('input.multi_check[name="multi[]"]');
    const confirmBtn = tr.querySelector('a.confirm-link, button.confirm-link');
    if(!(cb || confirmBtn || adaReject(tr) || dbl)) return;   // pending = ada tombol aksi
    const cell = n => tds[n] ? teksSel(tds[n]).trim().replace(/\s+/g, ' ') : '';
    const trx = cell(k.trx);
    const key = site.id + '|' + ((cb && cb.value) || trx || ('row' + i));
    const metodeTxt = cell(k.method);
    let rek = rekDari(tds[k.acc]);
    if(!rek.no) rek = rekDari(tds[k.bank]);
    const userTd = tds[k.user];
    const a = (userTd && userTd.querySelector('a[href*="member_details"]')) || tr.querySelector('a[href*="member_details" i]');
    if(a){
      const h = a.getAttribute('href') || '';
      ANCHORS.set(key, { href: (h && h !== '#' && !/^javascript:/i.test(h)) ? new URL(h, site.origin + '/').href : '' });
    }
    out.push({
      key, site: site.id, trx, waktu: cell(k.date), user: userDariSel(userTd), metodeTxt, gw: matchGw(metodeTxt),
      nominal: getNominal(tr, tds[k.debit]), dbl,
      statusTxt: cell(k.status).replace(/need\s*double\s*confirm/i, '').trim(), rek: rek.no, rekNama: rek.nama
    });
  });
  return out;
}
// WD pending satu web (lewat AJAX Instant Transaction, sama kayak tabel di BO)
async function ambilWD(site){
  let r;
  for(let i = 0; i < 2; i++){
    r = await req(site, INSTANT_AJAX(site) + '?view_name=all&record_type=&search_name=&period=&min_amount=' + BATAS + '&max_amount=&_token=' + encodeURIComponent(await tok(site, i > 0)), {headers:{'X-Requested-With':'XMLHttpRequest'}});
    if(r.status !== 419) break;
  }
  cekRes(r);
  const doc = htmlDoc(await r.text());
  if(halLogin(doc)) throw new Error('sesi BO habis');
  const tb = cariTabel(doc);
  if(!tb) throw new Error('tabel Instant Transaction nggak kebaca');
  [...ANCHORS.keys()].filter(k => k.startsWith(site.id + '|')).forEach(k => ANCHORS.delete(k));
  return scan(site, tb).filter(x => x.nominal != null && x.nominal >= BATAS);   // cuma WD (kolom Debit) >= 2 juta, BO udah nyaring lewat min_amount
}
// ===== WIN/LOSE + CEK SPORT (WD >= 2 juta, atau yang Detail-nya dibuka) =====
// Tanggal pakai WIB (UTC+7): range = kemarin WIB - hari ini WIB. type 0 = All Games.
const WL = new Map();   // site|playerId -> {st, tipe, total, to, adaSport, sport, harian, t}
const wdBesar = r => r.nominal != null && r.nominal >= BATAS;
const playerIdDari = key => {
  const m = ANCHORS.get(key);
  const x = ((m && m.href) || '').match(/member_details\/([A-Za-z0-9]+)/);
  return x ? x[1] : '';
};
const kunci = (siteId, pid) => siteId + '|' + pid;
const siteRow = key => siteDari(String(key).split('|').slice(0, -1).join('|'));
function tglWIB(mundurHari = 0){
  const d = new Date(Date.now() + 7 * 3600e3 - mundurHari * 864e5);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}
const rangeWL = () => tglWIB(1) + ' - ' + tglWIB(0);
function fmtWL(n){
  if(n == null) return '-';
  const v = Math.round(n);
  return (v > 0 ? '+' : v < 0 ? '-' : '') + (formatRibuan(Math.abs(v)) || '0');
}
const selTeks = cells => [...cells].map(x => x.textContent.trim().replace(/\s+/g, ' '));
const teksRisk = (id, jenis) => 'Hi team di bantu cek risky level : \nID : ' + id + '\n' + (jenis && jenis.length ? jenis : ['SPORT']).join('\n');

// endpoint Game Statement beda-beda per BO. Dicoba berurutan, yang jalan diingat per web.
const ST_PATHS = ['/getGameStatement_new_v2/', '/getStatement/'];
const stPath = new Map();
async function postStatement(site, pid){
  let status = 0;
  const p0 = stPath.get(site.id);
  for(const p of (p0 ? [p0] : ST_PATHS)){
    const res = await kirim(site, p + encodeURIComponent(pid), {daterange: rangeWL(), type: '0', player_id: pid});
    if(res.status === 404 || res.status === 405){ status = res.status; continue; }
    cekRes(res);
    stPath.set(site.id, p);
    return res;
  }
  stPath.delete(site.id);
  throw new Error('endpoint Game Statement nggak ketemu di web ini (HTTP ' + status + ')');
}
// Halaman Member details (dipakai buat Agent ID & Account Name) — diminta sekali, dipakai bareng
const DETDOC = new Map();
function detailsDoc(site, pid){
  const k = kunci(site.id, pid), c = DETDOC.get(k);
  if(c && Date.now() - c.t < WL_TTL_MS) return c.p;
  const p = req(site, '/member_details/details/' + encodeURIComponent(pid), {headers:{'X-Requested-With':'XMLHttpRequest'}}).then(async r => r.ok ? htmlDoc(await r.text()) : null).catch(() => null);
  DETDOC.set(k, {p, t: Date.now()});
  return p;
}
// Member / Agent ID (mis. B88xxxxxxxx) dari Member details
const AGENT = new Map();
async function ambilAgent(site, pid){
  const k = kunci(site.id, pid);
  if(AGENT.has(k)) return AGENT.get(k);
  let ag = '';
  try{
    const doc = await detailsDoc(site, pid);
    if(doc){
      const el = [...doc.querySelectorAll('input[name="player_id"]')].find(e => /[A-Za-z]/.test(e.value) && e.value.trim() !== String(pid));
      if(el) ag = el.value.trim();
    }
  }catch(e){}
  if(ag) AGENT.set(k, ag);
  return ag;
}

// Turn Over (halaman /player_report): konteks halaman (dropdown, variabel script) disimpan biar nggak dibaca ulang
const TOCTX = new Map();
async function toKonteks(site, link){
  const u = new URL(link, site.origin + '/');
  const k = site.id + '|' + u.href;
  if(TOCTX.has(k)) return TOCTX.get(k);
  const r = await req(site, u.href);
  cekRes(r);
  const doc = htmlDoc(await r.text());
  if(halLogin(doc)) throw new Error('sesi BO habis');
  const sc = [...doc.scripts].filter(x => !x.src).map(x => x.textContent).join('\n');
  const v = n => { const m = sc.match(new RegExp('\\b' + n + '\\s*=\\s*["\'`]([^"\'`]*)["\'`]')); return m ? m[1] : (u.searchParams.get(n) || u.searchParams.get(n.replace(/^_/, '')) || ''); };
  const opsi = sel => sel ? [...sel.options].map(o => ({v:o.value, t:o.textContent.trim().replace(/\s+/g, ' ')})) : [];
  const provSel = doc.querySelector('select[name="game_selection"]') || doc.querySelector('select[name="provider_option"]') || doc.querySelector('select[name="provider"]');
  const ctx = {
    u, sc, v, baru: /new_v2/i.test(u.pathname) || /_player_agent_id/.test(sc), provSel: provSel ? provSel.name : '',
    prov: opsi(provSel).filter(o => o.t), sop: opsi(doc.querySelector('select[name="search_option"]')),
    wls: opsi(doc.querySelector('select[name="win_lose_status"]')), sort: opsi(doc.querySelector('select[name="sort_by"]')),
    judul: ((doc.querySelector('h1,h2,h3,h4,h5,h6') || {}).textContent || '').trim()
  };
  if(!ctx.sop.length) ctx.sop = [{v:'ticket_id', t:'Ticket Id'}];
  TOCTX.set(k, ctx);
  return ctx;
}
// Turn Over halaman 1 tanpa filter disimpan sebentar -> popup Detail langsung keisi
const TOCACHE = new Map();   // site|url -> {data, t}
const toDefault = f => !f.rows && !f.provider && !f.val && !f.sort && (f.page || 1) == 1 && (!f.sop || f.sop === 'ticket_id') && (!f.wls || f.wls === '0');
const toKey = (site, link) => site.id + '|' + new URL(link, site.origin + '/').href;
// Satu permintaan Turn Over. f = {provider, sop, val, wls, sort, page, rows = tiket per halaman (kosong = 50)}
async function toMinta(site, link, f = {}){
  const c = await toKonteks(site, link), u = c.u, v = c.v, P = n => u.searchParams.get(n) || '';
  const fields = c.baru ? {
    filter_date_start: v('_filter_date_start'), filter_date_end: v('_filter_date_end'), player_agent_id: v('_player_agent_id'), category: v('_category'),
    provider: v('_provider'), ticket_value: f.val || '', currency: v('_currency'), turnover: v('_turnover'), player_game_id: v('_player_game_id'), market: v('_market'),
    _connection: v('_connection'), _page: String(f.page || 1), rows: String(f.rows || ''), search_option: f.sop || 'ticket_id', win_lose_status: f.wls || '0', sort_by: f.sort || '',
    provider_option: f.provider || '', order_by: 'created_at', order_dir: 'desc', server_search: ''
  } : {
    date: P('date'), date_end: P('date_end'), game: P('game'), value: f.val || '', currency: P('currency'), turnover: v('turnover') || '0', request_time: v('request_time'),
    provider: f.provider != null && f.provider !== '' ? f.provider : (f.semua ? '' : P('provider')), rows: String(f.rows || ''), search_option: f.sop || 'ticket_id',
    win_lose_status: f.wls || '0', page: String(f.page || 1), sort_by: f.sort || ''
  };
  const r = await kirim(site, u.pathname, fields);
  cekRes(r);
  const doc = htmlDoc(await r.text());
  if(halLogin(doc)) throw new Error('sesi BO habis');
  if(toDefault(f)) TOCACHE.set(toKey(site, link), {data: bacaTO(doc), t: Date.now()});
  return {doc, ctx: c};
}
// Isi sel jadi baris-baris teks (kayak yang kelihatan di BO)
function selBaris(td){
  const out = []; let cur = '';
  const blok = /^(DIV|P|LI|TR|TABLE|UL|H\d)$/;
  const jalan = n => {
    if(n.nodeType === 3){ cur += n.nodeValue; return; }
    if(n.nodeType !== 1) return;
    if(n.tagName === 'BR'){ out.push(cur); cur = ''; return; }
    if(/^(SCRIPT|STYLE|SELECT|BUTTON|INPUT)$/.test(n.tagName)) return;
    const b = blok.test(n.tagName) || /\bd-block\b/.test(n.className || '');
    if(b && cur.trim()){ out.push(cur); cur = ''; }
    n.childNodes.forEach(jalan);
    if(b && cur.trim()){ out.push(cur); cur = ''; }
  };
  td.childNodes.forEach(jalan);
  out.push(cur);
  return out.map(x => x.replace(/\s+/g, ' ').trim()).filter(x => x && !/^bet details$/i.test(x));
}
// Baca hasil Turn Over: tabel ringkasan + tabel tiket (semua kolom, sama kayak BO)
function bacaTO(doc){
  let sumH = null, sumV = null, tikH = null;
  const tik = [];
  doc.querySelectorAll('tr').forEach(tr => {
    const cells = [...tr.querySelectorAll(':scope > th, :scope > td')], c = selTeks(cells);
    if(!c.length) return;
    if(/game provider/i.test(c[0])){ sumH = c; return; }
    if(sumH && !sumV && !tikH){ sumV = c; return; }
    if(c[0] === '#' && c.some(x => /information/i.test(x))){ tikH = c; return; }
    if(tikH && /^\d+$/.test(c[0])) tik.push(cells.map(selBaris));
  });
  const iW = sumH ? sumH.findIndex(t => /total wager/i.test(t)) : -1;
  return {sumH, sumV, tikH, tik, total: iW >= 0 && sumV ? angka(sumV[iW]) : null};
}

// Provider yang dimainin + win/lose per provider (dropdown provider di halaman Turn Over)
const PROV_MAKS = 8;   // maksimal provider yang dirinci per baris statement
async function ambilProvider(site, link){
  const c = await toKonteks(site, link);
  const opts = c.prov.filter(o => o.v && !/^all\b/i.test(o.t)).map(o => ({v:o.v, t:o.t.toUpperCase()}));
  const names = opts.map(o => o.t);
  if(c.provSel !== 'game_selection' || !opts.length || opts.length > PROV_MAKS) return {names, rinci:null};
  if(opts.length === 1) return {names, rinci:[{nama:opts[0].t, wl:null, to:null}]};   // cuma 1 provider = sama dengan total barisnya
  const minta = async o => {
    const {doc} = await toMinta(site, link, o.v ? {provider:o.v} : {semua:true});
    const h = bacaTO(doc);
    if(!h.sumH || !h.sumV) return null;
    const ix = re => h.sumH.map(x => x.toLowerCase()).findIndex(t => re.test(t));
    const wl = angka(h.sumV[ix(/^total winlose/)] ?? h.sumV[h.sumV.length - 1]), to = angka(h.sumV[ix(/total turnover/)]);
    return wl == null ? null : {nama:o.t, wl, to:to || 0};
  };
  // semua provider + "semua provider" diminta barengan, jumlahnya dicocokin (member yang masih main = kira-kira)
  let hasil = null;
  for(let coba = 0; coba < 2; coba++){
    const h = await Promise.all([minta({v:'', t:'SEMUA'}), ...opts.map(minta)]);
    if(h.some(x => !x)) return {names, rinci:null};
    const semua = h[0], rinci = h.slice(1);
    const sWL = rinci.reduce((t, x) => t + x.wl, 0), sTO = rinci.reduce((t, x) => t + x.to, 0);
    const pas = Math.abs(sWL - semua.wl) <= 1 && Math.abs(sTO - semua.to) <= 1;
    const dekat = Math.abs(sTO - semua.to) <= Math.max(1, Math.abs(semua.to) * 0.05);
    hasil = {names, rinci: (pas || dekat) ? rinci : null, kira: !pas};
    if(pas) break;
  }
  return hasil;
}
async function ambilWL(site, pid){
  const res = await postStatement(site, pid);
  const doc = htmlDoc(await res.text());
  if(halLogin(doc)) throw new Error('sesi BO habis');
  const tipe = {}, links = {}, harian = [];
  let total = null, to = null, sportUrl = '';
  doc.querySelectorAll('tr').forEach(tr => {
    const tds = tr.querySelectorAll('td'), c = selTeks(tds);
    const semua = selTeks(tr.querySelectorAll('th,td'));
    if(semua.length >= 3 && /^total$/i.test(semua[0])) { total = angka(semua[semua.length - 1]); to = angka(semua[semua.length - 3]); return; }
    if(c.length < 6) return;   // kolom: # | Date | Betting Type | Turn Over | Win/Lose | Total Win/Lose
    const v = angka(c[4]); if(v == null) return;
    const nama = c[2].replace(/\s*games?$/i, '').toUpperCase() || '?';
    tipe[nama] = (tipe[nama] || 0) + v;
    const a = tds[3] && tds[3].querySelector('a[onclick]');
    const m = a && a.getAttribute('onclick').match(/window\.open\(\s*(['"`])(.+?)\1/);
    harian.push({tgl: c[1], tipe: nama, to: angka(c[3]), wl: v, url: m ? m[2] : ''});
    if(m){
      (links[nama] = links[nama] || []).push({url:m[2], wl:v, to:angka(c[3])});
      if(/sport/i.test(c[2]) && !sportUrl) sportUrl = m[2];
    }
  });
  const prov = {}, provWL = {};
  // semua halaman Turn Over (maks 8) diminta barengan
  const semuaLink = Object.values(links).flat().slice(0, 8);
  const hasilProv = new Map(await Promise.all(semuaLink.map(async l => [l, await ambilProvider(site, l.url).then(h => ({h}), e => ({e}))])));
  for(const [nama, arr] of Object.entries(links)){
    const ps = new Set(), per = new Map();
    let lengkap = true, kira = false;
    for(const l of arr){
      if(!hasilProv.has(l)){ lengkap = false; break; }
      try{
        const hp = hasilProv.get(l); if(hp.e) throw hp.e;
        const h = hp.h;
        h.names.forEach(x => ps.add(x));
        if(!h.rinci){ lengkap = false; continue; }
        const rc = h.rinci.map(x => x.wl == null ? {nama:x.nama, wl:l.wl, to:l.to} : x);
        if(h.kira) kira = true;
        rc.forEach(x => { const o = per.get(x.nama) || {wl:0, to:0}; o.wl += x.wl; o.to += (x.to || 0); per.set(x.nama, o); });
      }catch(e){ if(/sesi BO habis/.test(e.message)) throw e; lengkap = false; }
    }
    prov[nama] = [...ps];
    if(lengkap && per.size) provWL[nama] = [...per.entries()].map(([n, o]) => ({nama:n, wl:o.wl, to:o.to, kira})).sort((a, b) => Math.abs(b.wl) - Math.abs(a.wl));
  }
  const adaSport = Object.keys(tipe).some(k => /SPORT/.test(k));
  let sport = null;
  if(adaSport){
    if(sportUrl){
      try{ sport = await ambilSport(site, sportUrl); }catch(e){ sport = {err: e.message, jenis: [], agent: '', list: [], status: {}}; }
    } else sport = {err: 'link turnover sport nggak ketemu', jenis: [], agent: '', list: [], status: {}};
    if(!sport.agent) sport.agent = await ambilAgent(site, pid);
  }
  return {tipe, prov, provWL, harian, total: total == null ? 0 : total, to: to == null ? 0 : to, adaSport, sport};
}
// Detail tiket sport (isi popup Turn Over). Cuma baca data.
async function ambilSport(site, link){
  const {doc, ctx} = await toMinta(site, link, {provider: new URL(link, site.origin + '/').searchParams.get('provider') || ''});
  const h = bacaTO(doc);
  const ix = (re, def) => { if(!h.tikH) return def; const k = h.tikH.map(x => x.toLowerCase()).findIndex(t => re.test(t)); return k >= 0 ? k : def; };
  const list = h.tik.map(cs => {
    const info = cs[ix(/information/, 1)].join(' ');
    return {
      jenis: info.replace(/\s*Ticket\s*:.*$/i, '').trim(),
      tiket: (info.match(/ticket\s*:\s*(\S+)/i) || [])[1] || '-',
      jam: (info.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/) || [''])[0],
      stake: angka((cs[ix(/^stake/, 3)] || [])[0]),
      status: ((cs[ix(/^status/, 6)] || [])[0] || '-').toUpperCase(),
      menang: angka(((cs[ix(/member win/, 7)] || [])[0] || '').split(' ')[0])
    };
  });
  const iS = (re, def) => { if(!h.sumH) return def; const k = h.sumH.map(x => x.toLowerCase()).findIndex(t => re.test(t)); return k >= 0 ? k : def; };
  const status = {};
  list.forEach(x => { status[x.status] = (status[x.status] || 0) + 1; });
  return {
    agent: ctx.v('_player_agent_id'),
    jenis: [...new Set(list.map(x => x.jenis).filter(Boolean))],
    tiket: h.sumV ? angka(h.sumV[iS(/total wager/, 1)]) : list.length,
    to: h.sumV ? angka(h.sumV[iS(/total turnover/, 2)]) : null,
    wl: h.sumV ? angka(h.sumV[iS(/^total winlose/, h.sumV.length - 1)]) : null,
    status, list
  };
}

let wlJalan = false, wlLagi = false;
const OPEN = new Set();   // key baris WD yang panel Detail-nya lagi kebuka
const perluWL = r => wdBesar(r) || OPEN.has(r.key);
async function cekWL(){
  if(wlJalan){ wlLagi = true; return; }
  wlJalan = true;
  let berubah = false;
  try{
    const dicek = new Set(), habis = new Set(), antre = [];
    // yang Detail-nya lagi dibuka didahuluin
    for(const r of [...ROWS.filter(x => OPEN.has(x.key)), ...ROWS.filter(perluWL)]){
      const site = siteDari(r.site), pid = playerIdDari(r.key);
      if(!site || !pid) continue;
      const k = kunci(site.id, pid);
      if(dicek.has(k)) continue;
      dicek.add(k);
      const d = WL.get(k);
      if(d && Date.now() - d.t < WL_TTL_MS) continue;
      if(!d){ WL.set(k, {st:'load', t:0}); berubah = true; }
      antre.push({site, pid, k});
    }
    if(berubah) render();
    // 4 member barengan; tiap member sekalian disiapin info member, rekening & Turn Over halaman 1
    const kerja = async () => {
      for(let x; (x = antre.shift());){
        if(habis.has(x.site.id)) continue;
        muatDetail(x.site, x.pid).catch(() => {});
        try{
          const d = Object.assign({st:'ok', t:Date.now()}, await ambilWL(x.site, x.pid));
          WL.set(x.k, d);
          const u = (d.harian || []).find(h => h.url);
          if(u && !TOCACHE.has(toKey(x.site, u.url))) toMinta(x.site, u.url, {semua:true}).catch(() => {});
        }catch(e){
          WL.set(x.k, {st:'err', pesan:e.message, t:Date.now()});
          if(/sesi BO habis/.test(e.message)){ habis.add(x.site.id); ST.set(x.site.id, {st:'login', pesan:e.message, t:Date.now()}); }
        }
        berubah = true;
        render();
      }
    };
    await Promise.all([kerja(), kerja(), kerja(), kerja()]);
  } finally {
    wlJalan = false;
    if(berubah) render();
    if(wlLagi){ wlLagi = false; setTimeout(cekWL, 0); }
  }
}

// ===== REKENING MEMBER (semua web) — port fungsi request CS Tools, per web =====
const DET = new Map();   // site|playerId -> {st, nama, agent, banks, opsi, err, t}
const RK_MAX = 5;        // batas rekening per method (bank / e-wallet), sama kayak CS Tools
const rkDigits = s => String(s || '').replace(/\D/g, '');
const rkNorm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const rkValue = (site, b) => site.jenis === 'ug' ? (b.bankId || b.bankName) : b.bankName;
const ewalletList = opts => (opts || []).some(o => /^(OVO|GOPAY|DANA|LINKAJA|JENIUS|QRIS|SHOPEE\s*-?\s*PAY|SHOPEE)$/i.test(String(o.name).trim()));
function rkParse(html){
  const doc = htmlDoc(html), banks = [];
  doc.querySelectorAll('[id^="acc_status_"]').forEach(el => {
    if(el.id.includes('_edit_')) return;
    const fundId = el.id.replace('acc_status_', '');
    const badge = el.querySelector('.badge') || el.querySelector('span');
    const g = p => ((doc.getElementById(p + fundId) || {}).textContent || '').trim();
    let method = '5';
    const mi = doc.getElementById('method_' + fundId);
    if(mi) method = mi.value;
    else { const del = doc.querySelector(`a[onclick*="deleteBank('${fundId}'"]`); if(del && del.dataset.method) method = del.dataset.method; }
    banks.push({fundId, bankName:g('acc_code_'), bankId:g('acc_bank_id_'), accNo:g('acc_no_'), accName:g('acc_name_'), method,
      active: (badge ? badge.textContent : el.textContent).trim().toLowerCase() === 'active'});
  });
  return {banks, login: halLogin(doc) && !banks.length};
}
async function rkBanks(site, pid){
  const cara = [site.jenis === 'ug' ? 'get' : 'post', site.jenis === 'ug' ? 'post' : 'get'];
  for(const c of cara){
    const r = c === 'get'
      ? await req(site, '/member_details/bank_listing/' + encodeURIComponent(pid), {headers:{'X-Requested-With':'XMLHttpRequest'}})
      : await kirim(site, '/member_details/bank_listing', {player_id: pid}, {'Content-Type':'application/x-www-form-urlencoded'});
    if(r.status === 404 || r.status === 405) continue;
    cekRes(r);
    const h = rkParse(await r.text());
    if(h.login) throw new Error('sesi BO habis');
    return h.banks;
  }
  throw new Error('Bank Listing nggak ketemu di web ini');
}
const jsonDari = async r => { try{ return JSON.parse(await r.text()); }catch(e){ return undefined; } };
async function rkEdit(site, b, pid, status){
  const value = rkValue(site, b), accName = (b.accName || '').toUpperCase();
  const f = {bank_name:value, method:b.method, bank_acc_no:b.accNo, bank_acc_name:accName, bank_acc_status:status, old_acc_no:b.accNo, old_bank_name: site.jenis === 'ug' ? (b.bankId || b.bankName) : b.bankName};
  if(site.jenis !== 'ug'){
    Object.assign(f, {acc_no:b.accNo, player_id:pid});
    try{
      const c = await kirim(site, '/check_edit_acc', {method:b.method, acc_no:b.accNo, old_acc_no:b.accNo, bank_name:value, old_bank_name:b.bankName, player_id:pid}, {'Content-Type':'application/x-www-form-urlencoded'});
      if(c.ok && (await jsonDari(c)) === false) return {ok:false, message:'Ditolak BO: rekening ini nggak lolos cek'};
    }catch(e){}
  }
  const r = await kirim(site, '/member_details/edit_bank/' + b.fundId, f, {'Content-Type':'application/x-www-form-urlencoded'});
  if(!r.ok) return {ok:false, message:'HTTP ' + r.status};
  const j = await jsonDari(r);
  if(j === false) return {ok:false, message:'Ditolak server'};
  if(j && typeof j === 'object' && j.status === 0) return {ok:false, message:j.message || 'Gagal ubah rekening'};
  return {ok:true};
}
async function rkHapus(site, b, pid){
  const r = site.jenis === 'ug'
    ? await kirim(site, '/member_details/delete_bank/' + b.fundId, {}, {'Content-Type':'application/x-www-form-urlencoded'})
    : await kirim(site, '/member_details/delete_bank', {fund_id:b.fundId, player_id:pid}, {'Content-Type':'application/x-www-form-urlencoded'});
  if(!r.ok) return false;
  const j = await jsonDari(r);
  return !(j === false || (j && typeof j === 'object' && (j.status === 0 || j.error)));
}
async function rkTambah(site, {pid, method, value, accNo, accName}){
  const r = await kirim(site, site.jenis === 'ug' ? '/add_bank_listing' : '/add_new_bank', {method, bank_name:value, acc_no:accNo, acc_name:accName, player_id:pid}, {'Content-Type':'application/x-www-form-urlencoded'});
  return {ok:r.ok, status:r.status, payload: await jsonDari(r)};
}
const RK_OPSI = new Map();   // site|kind -> [{name, value}]
async function rkOpsi(site, kind, pid, accName){
  const k = site.id + '|' + kind;
  if(RK_OPSI.has(k)) return RK_OPSI.get(k);
  try{
    const r = site.jenis === 'ug'
      ? await req(site, `/add_bank_listing/${encodeURIComponent(pid)}?name=${encodeURIComponent(accName || '')}${kind === 'ewallet' ? '&method=7' : ''}`)
      : await kirim(site, '/add_bank_listing', {player_id:pid, method: kind === 'ewallet' ? '7' : '5'}, {'Content-Type':'application/x-www-form-urlencoded'});
    if(!r.ok) return null;
    const sel = htmlDoc(await r.text()).querySelector('#bank_name, select[name="bank_name"]');
    const opts = sel ? [...sel.options].filter(o => o.value).map(o => ({name:o.textContent.trim(), value:o.value})) : [];
    if(!opts.length || (kind === 'ewallet') !== ewalletList(opts)) return null;
    RK_OPSI.set(k, opts);
    return opts;
  }catch(e){ return null; }
}
async function muatDetail(site, pid, paksa){
  const k = kunci(site.id, pid), lama = DET.get(k);
  if(!paksa && lama && (lama.st === 'load' || Date.now() - lama.t < WL_TTL_MS)) return;
  DET.set(k, Object.assign({}, lama || {}, {st: lama && lama.st === 'ok' ? 'ok' : 'load', t:0}));
  let nama = '', banks = null, opsi = null, err = '';
  // semua diminta barengan
  const [rNama, rBanks, rB, rE, agent] = await Promise.all([
    detailsDoc(site, pid),
    rkBanks(site, pid).catch(e => { err = e.message; return null; }),
    rkOpsi(site, 'bank', pid, '').catch(() => null), rkOpsi(site, 'ewallet', pid, '').catch(() => null),
    ambilAgent(site, pid)
  ]);
  if(rNama){ const x = rNama.querySelector('#account_name, #first_name, input[name="account_name"]'); nama = ((x && x.value) || '').trim().toUpperCase(); }
  banks = rBanks;
  if(!nama && banks) nama = ((banks.find(x => x.accName) || {}).accName || '').toUpperCase();
  opsi = {bank: rB || [], ewallet: rE || []};
  DET.set(k, {st:'ok', nama, agent, banks, opsi, err, t:Date.now()});
  render();
}

// ===== ACCOUNT LISTING (cari member per web) =====
const RK_FORM = new Map();
async function rkFormListing(site){
  if(RK_FORM.has(site.id)) return RK_FORM.get(site.id);
  const r = await req(site, '/account_listing');
  cekRes(r);
  const doc = htmlDoc(await r.text());
  const f = doc.getElementById('member_search_form') || doc.querySelector('form[action*="account_listing"]');
  if(!f) throw new Error(halLogin(doc) ? 'sesi BO habis' : 'form Account Listing nggak ketemu');
  const pairs = [];
  [...f.elements].forEach(el => {
    if(!el.name || el.disabled) return;
    const t = (el.type || '').toLowerCase();
    if(t === 'submit' || t === 'button' || t === 'file') return;
    if((t === 'checkbox' || t === 'radio') && !el.checked) return;
    if(el.tagName === 'SELECT'){
      const sel = [...el.options].filter(o => o.selected);
      if(el.multiple){ sel.forEach(o => pairs.push([el.name, o.value])); return; }
      pairs.push([el.name, (sel[0] || el.options[0] || {}).value || '']); return;
    }
    pairs.push([el.name, el.value || '']);
  });
  const act = new URL(f.getAttribute('action') || '/account_listing', site.origin + '/');
  const v = {path: act.origin === site.origin ? act.pathname : '/account_listing', pairs, tok:(doc.querySelector('meta[name="csrf-token"]') || {}).content || ''};
  RK_FORM.set(site.id, v);
  return v;
}
function rkParseListing(doc){
  const out = [], seen = new Set(), hdr = new Map();
  doc.querySelectorAll('a[href*="member_details/"]').forEach(a => {
    const m = (a.getAttribute('href') || '').match(/member_details\/([^'"?#\/\s)]+)/); if(!m) return;
    const id = decodeURIComponent(m[1]), username = (a.textContent || '').trim();
    const tr = a.closest('tr'), tbl = tr && tr.closest('table');
    if(!username || !tr || !tbl || seen.has(id)) return;
    seen.add(id);
    if(!hdr.has(tbl)) hdr.set(tbl, [...tbl.querySelectorAll('thead th')].map(th => th.textContent.trim().toLowerCase().replace(/\s+/g, ' ')));
    const h = hdr.get(tbl);
    const td = re => { const i = h.findIndex(t => re.test(t)); return i >= 0 ? tr.children[i] : null; };
    const teks = re => {
      const c = td(re); if(!c) return '';
      const sp = c.querySelector('[id$="_display"]'); if(sp) return sp.textContent.trim().replace(/\s+/g, ' ');
      const k = c.cloneNode(true); k.querySelectorAll('select,option,input,script,button').forEach(x => x.remove());
      return k.textContent.trim().replace(/\s+/g, ' ');
    };
    const daftar = re => { const c = td(re); if(!c) return []; const li = [...c.querySelectorAll('li')].map(x => x.textContent.trim()).filter(Boolean); return li.length ? li : (teks(re) ? [teks(re)] : []); };
    out.push({id, username, agent: teks(/^(agent|member|player) id$/), acc: teks(/^account name$/), bank: daftar(/^bank name$/), ew: daftar(/^e-?wallet name$/), sts: teks(/^status$/), sus: teks(/^suspend$/)});
  });
  return out;
}
// mode: 'user' (username) / 'bank' (nomor rekening bank / e-wallet)
async function rkListing(site, q, mode){ return rkParseListing(await rkListingDoc(site, q, mode)); }
async function rkListingDoc(site, q, mode){
  const fld = mode === 'bank' ? 'user_account_number' : 'user_name';
  for(let coba = 0; coba < 2; coba++){
    const f = await rkFormListing(site);
    const body = new URLSearchParams();
    f.pairs.forEach(([k, v]) => {
      if(k === '_token') v = f.tok || v;
      else if(k === 'form_select' || k === 'form_option') v = fld;
      else if(k === fld) v = q;
      else if(k === 'all') v = '0';
      else if(k === 'rows') v = '100';
      else if(/^(user_name|user_account_number|user_mobile|user_email|agent_id|user_bank_name)$/.test(k)) v = '';
      body.append(k, v);
    });
    if(!f.pairs.some(([k]) => k === fld)) body.append(fld, q);
    const r = await req(site, f.path, {method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:body.toString()});
    if(r.status === 419){ RK_FORM.delete(site.id); continue; }
    cekRes(r);
    const doc = htmlDoc(await r.text());
    if(halLogin(doc)) throw new Error('sesi BO habis');
    return doc;
  }
  throw new Error('search Account Listing gagal, coba lagi');
}
// Ganti nama (Account Name) = request yang sama dengan tombol Edit -> Save di tabel Account Listing BO.
// Isian lain diambil dari baris member itu (nggak diubah). Dicek ulang sesudahnya.
async function rkGantiNama(site, pid, nama, user){
  const norm = t => String(t || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if(!user) throw new Error('username member nggak kebaca, klik Cari lagi');
  const doc = await rkListingDoc(site, user, 'user');
  if(!doc.getElementById('uname_' + pid)) throw new Error('member nggak ketemu di Account Listing');
  const disp = doc.getElementById('firstname_' + pid + '_display');
  if(disp && norm(disp.textContent) === norm(nama)) return {same:true, confirmed:true, panelErr:''};
  const v = id => { const e = doc.getElementById(id); if(!e) return ''; if(e.tagName === 'SELECT'){ const o = [...e.options].find(x => x.selected) || e.options[0]; return o ? o.value : ''; } return e.value || ''; };
  const fa = doc.querySelector('._2fa_' + CSS.escape(pid)), _2fa = fa ? (fa.value || '') : '';
  // UG: POST /_account_listing/<id> (jawaban status 's' / 'f') · GIGA: POST /update_account_listing (jawaban status 200)
  const ug = site.jenis === 'ug';
  const f = ug
    ? {ref_id:v('refid_' + pid), firstname:nama, lastname:v('lastname_' + pid), lock:v('lock_' + pid), suspend:v('suspend_' + pid), status:v('status_' + pid),
       password:'', selected_social_handle:v('social_handles_' + pid), selected_social_handle_val:v('social_input_' + pid), pin:'', subscription:v('subscription_' + pid), _2fa, reason:''}
    : {player_id:pid, firstname:nama, ref_id:v('ref_id_' + pid), lastname:v('lastname_' + pid), lock:v('lock_' + pid), suspend:v('suspend_' + pid), status:v('status_' + pid),
       password:'', selected_social_handle_val:v('social_input_' + pid), pin:'', is_email_subscription:v('is_email_subscription_' + pid), _2fa, reason:''};
  const r = await kirim(site, ug ? '/_account_listing/' + encodeURIComponent(pid) : '/update_account_listing', f);
  cekRes(r);
  let d = null; try{ d = JSON.parse(await r.text()); }catch(e){}
  if(d && (d.status === 'f' || d.status === false || d.status === 0 || (typeof d.status === 'number' && d.status !== 200)))
    return {same:false, confirmed:false, panelErr:String(d.message || d.msg || 'ditolak').slice(0, 80)};
  if(d && d.form_validation) return {same:false, confirmed:false, panelErr:Object.values(d.errors || {}).flat().join(', ').slice(0, 80) || 'isian ditolak'};
  const cek = await rkListingDoc(site, user, 'user').catch(() => null);
  const d2 = cek && cek.getElementById('firstname_' + pid + '_display');
  return {same:false, confirmed: !!d2 && norm(d2.textContent) === norm(nama), panelErr:''};
}
