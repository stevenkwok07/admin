// WD CHECKER — tampilan + alur (web GitHub Pages). Data BO lewat ekstensi (net.js).
const VERSI_WEB = '3.2.5';
const root = document.getElementById('wdc-root');
const $ = s => root.querySelector(s);
const KEY_CFG = 'wdc_web_cfg_v1';
const cfg = {interval: 10, perPage: 10, only: false, web: ''};
try{ Object.assign(cfg, JSON.parse(localStorage.getItem(KEY_CFG) || '{}') || {}); }catch(e){}
cfg.interval = Math.max(5, Math.min(300, +cfg.interval || 10));
if(![10, 25, 50].includes(+cfg.perPage)) cfg.perPage = 10;
const saveCfg = () => { try{ localStorage.setItem(KEY_CFG, JSON.stringify(cfg)); }catch(e){} };
let CFG = {webs: []};   // daftar web dari ekstensi (tanpa isi cookie)
const toastEl = document.getElementById('wdc-toast');
let toastT = null;
function toast(t){ toastEl.textContent = t; toastEl.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => toastEl.style.display = 'none', 2600); }
$('#v-web').textContent = VERSI_WEB;

// ===== TAMPILAN WIN/LOSE + DETAIL =====
const wlDari = r => { const pid = playerIdDari(r.key); return pid ? WL.get(kunci(r.site, pid)) : null; };
function htmlSport(sp){
  if(!sp) return '';
  if(sp.err) return `<div class="wl" style="color:var(--bad)" title="${esc(sp.err)}">↳ detail sport gagal dimuat</div>`;
  const st = Object.entries(sp.status).map(([k, n]) => n + ' ' + k).join(' · ') || '-';
  const tip = sp.list.map(x => `#${x.tiket}  ${x.jam}  stake ${formatRibuan(Math.round(x.stake || 0))}  ${x.status}  ${fmtWL(x.menang)}`).join('\n')
    + (sp.tiket && sp.list.length < sp.tiket ? `\n… cuma halaman 1 (${sp.list.length} dari ${sp.tiket} tiket)` : '');
  return `<div class="wl" title="${esc(tip)}" style="cursor:help">↳ ${sp.tiket ?? sp.list.length} tiket · ${esc(st)}</div>`;
}
const wTeks = n => n == null ? '-' : `<b style="color:${n < 0 ? 'var(--bad)' : 'var(--ok)'}">${fmtWL(n)}</b>`;
function htmlWL(r){
  if(!wdBesar(r)) return '';
  if(!playerIdDari(r.key)) return '<div class="wl" style="color:var(--bad)">link member nggak kebaca</div>';
  const d = wlDari(r);
  if(!d || d.st === 'load') return '<div class="wl">cek win/lose…</div>';
  if(d.st === 'err') return `<div class="wl" style="color:var(--bad)" title="${esc(d.pesan)}">win/lose gagal dimuat</div>`;
  const per = Object.entries(d.tipe || {}).map(([k, v]) =>
    `<div class="wl">${esc(k)} ${wTeks(v)}</div>`
    + (d.provWL && d.provWL[k] ? d.provWL[k].map(x => `<div class="wl" style="color:#93c5fd" title="Turnover ${esc(x.nama)}: ${formatRibuan(Math.round(x.to || 0)) || '0'}${x.kira ? ' · member masih main (kira-kira)' : ''}">↳ ${esc(x.nama)} ${x.kira ? '≈ ' : ''}${wTeks(x.wl)}</div>`).join('')
       : d.prov && d.prov[k] && d.prov[k].length ? `<div class="wl" style="color:#93c5fd">↳ ${esc(d.prov[k].join(', '))}</div>` : '')
    + (/SPORT/.test(k) ? htmlSport(d.sport) : '')
  ).join('');
  return `<div title="Game Statement ${esc(rangeWL())} (WIB)">${per || '<div class="wl">belum ada taruhan</div>'}</div>`
       + `<div class="wl">TOTAL ${wTeks(d.total)}</div>`
       + `<div class="wl" style="color:var(--mu)">TO ${formatRibuan(Math.round(d.to)) || '0'}</div>`;
}

// ---------- Turn Over (tampilan kayak halaman Turn Over BO) ----------
const TOV = new Map();   // key baris -> {i, provider, sop, val, wls, sort, page, st, data, err, per}
function toState(key){ if(!TOV.has(key)) TOV.set(key, {i:0, provider:'', sop:'ticket_id', val:'', wls:'0', sort:'', page:1, st:'', data:null, err:'', per:50}); return TOV.get(key); }
async function toLoad(key){
  const r = ROWS.find(x => x.key === key), s = toState(key), site = siteRow(key);
  const d = r && wlDari(r), hr = d && d.st === 'ok' ? (d.harian || []).filter(x => x.url) : [];
  if(!site || !hr[s.i]) return;
  const f = {provider:s.provider, semua:!s.provider, sop:s.sop, val:s.val.trim(), wls:s.wls, sort:s.sort, page:s.page};
  const c = toDefault(f) && TOCACHE.get(toKey(site, hr[s.i].url));
  if(c && Date.now() - c.t < WL_TTL_MS && !s.paksa){ s.data = c.data; if(s.data.tik.length) s.per = s.data.tik.length; s.st = 'ok'; s.err = ''; render(); toSemua(key, !URUT.tik); return; }
  if(s.paksa) s.all = null;
  s.paksa = false;
  s.st = 'load'; s.err = ''; render();
  try{
    const {doc} = await toMinta(site, hr[s.i].url, f);
    s.data = bacaTO(doc);
    if(s.page === 1 && s.data.tik.length) s.per = s.data.tik.length;
    s.st = 'ok';
  }catch(e){ s.st = 'err'; s.err = e.message; }
  render();
  if(s.st === 'ok') toSemua(key, !URUT.tik);
}
// Urutin tiket = dari SEMUA halaman (bukan cuma halaman yang kebuka). BO bisa dimintain ribuan tiket sekaligus (rows),
// jadi biasanya cukup 1 request. Kalau BO-nya ngebatesin / nolak, sisanya diambil per halaman.
// pra = disiapin duluan pas Detail dibuka, biar klik judul kolom langsung jadi (cuma kalau cukup 1 request).
const TO_ROWS = 3000, TO_MAKS_HAL = 200;
const toSig = s => JSON.stringify([s.i, s.provider, s.sop, s.val.trim(), s.wls]);
const toHal = s => s.data && s.data.total && s.per ? Math.max(1, Math.ceil(s.data.total / s.per)) : 1;
async function toSemua(key, pra){
  const s = toState(key), site = siteRow(key), r = ROWS.find(x => x.key === key), d = r && wlDari(r);
  const hr = d && d.st === 'ok' ? (d.harian || []).filter(x => x.url) : [], sig = toSig(s);
  if(!site || !hr[s.i] || toHal(s) < 2 || (pra && s.data.total > TO_ROWS) || (s.all && s.all.sig === sig)) return;
  const url = hr[s.i].url, a = s.all = {sig, st:'load', n:0, dari:1, hal:1, rows:[], gagal:0, total:s.data.total, t:0, urut:null};
  const f = {provider:s.provider, semua:!s.provider, sop:s.sop, val:s.val.trim(), wls:s.wls, sort:s.sort};
  const batal = () => s.all !== a || TOV.get(key) !== s || !OPEN.has(key);
  const ambil = async (page, rows) => { const t = bacaTO((await toMinta(site, url, {...f, page, rows})).doc); if(!t.tikH) throw new Error('tabel nggak kebaca'); return t; };
  if(URUT.tik) render();
  const hasil = [];
  let rows = TO_ROWS, isi = s.per, mulai = 1;
  try{
    const t = await ambil(1, rows);
    if(!t.tik.length) throw new Error('kosong');
    hasil[1] = t.tik; isi = t.tik.length; mulai = 2; if(t.total) a.total = t.total;
  }catch(e){ rows = ''; }   // BO nolak banyak sekaligus -> per halaman biasa
  a.hal = Math.ceil(a.total / isi); a.dari = Math.min(a.hal, TO_MAKS_HAL); a.n = mulai - 1;
  // cuma nyiapin & ternyata butuh banyak request -> berhenti, dilanjut kalau judul kolomnya diklik
  if(batal() || (a.dari >= mulai && !URUT.tik)){ if(s.all === a) s.all = null; return; }
  const antri = Array.from({length:Math.max(0, a.dari - mulai + 1)}, (_, x) => x + mulai);
  const kerja = async () => {
    for(let p; !batal() && URUT.tik && (p = antri.shift());){
      for(let x = 0; x < 2; x++){
        try{ hasil[p] = (await ambil(p, rows)).tik; break; }
        catch(e){ if(x) a.gagal++; }
      }
      a.n++;
      const el = document.querySelector('[data-toprog]'); if(el && !batal()) el.textContent = `${a.n}/${a.dari}`;
    }
  };
  await Promise.all([kerja(), kerja(), kerja(), kerja()]);
  if(batal() || antri.length){ if(s.all === a) s.all = null; return; }
  // member yang masih main bikin tiket geser ke halaman berikutnya -> tiket yang sama jangan kehitung 2x
  const ada = new Set();
  a.rows = hasil.flat().filter(x => { if(!x) return false; const k = JSON.stringify(x.slice(1)); return !ada.has(k) && ada.add(k); });
  a.t = new Date(); a.st = 'ok';
  if(URUT.tik){ s.page = 1; render(); }
}
// tiket semua halaman yang udah diurutin, atau null kalau lagi nggak diurutin / belum kekumpul
function toUrut(s){
  const a = s.all, u = URUT.tik;
  if(!u || !a || a.st !== 'ok' || a.sig !== toSig(s)) return null;
  const k = u.c + '|' + u.d;
  if(!a.urut || a.urut.k !== k) a.urut = {k, rows: a.rows.map(r => ({r, t:(r[u.c] || []).join('\n')})).map(x => ({...x, n:angkaSel(x.t)})).sort((x, y) => bandingSel(x, y) * u.d).map(x => x.r)};
  return a.urut.rows;
}
function selTO(baris, kolom){
  return baris.map((t, i) => {
    let c = '';
    if(/^(won|win)$/i.test(t)) c = 'won'; else if(/^lose$/i.test(t)) c = 'lose'; else if(/^-[\d.,]+%?$/.test(t)) c = 'neg';
    else if(i === 0 && /information/i.test(kolom || '')) c = 'prov';
    return c ? `<span class="${c}">${esc(t)}</span>` : esc(t);
  }).join('<br>');
}
function htmlTO(r, d){
  const site = siteRow(r.key), hr = (d.harian || []).filter(x => x.url);
  if(!hr.length) return '<div class="dbox full"><h4>🎟 Turn Over</h4><div class="empty">Nggak ada link Turn Over di Game Statement</div></div>';
  const s = toState(r.key);
  if(s.i >= hr.length) s.i = 0;
  if(!s.st) setTimeout(() => { if(!toState(r.key).st) toLoad(r.key); }, 0);
  const ctx = TOCTX.get(site.id + '|' + new URL(hr[s.i].url, site.origin + '/').href);
  const k = esc(r.key);
  const opt = (list, v) => list.map(o => `<option value="${esc(o.v)}"${String(o.v) === String(v) ? ' selected' : ''}>${esc(o.t)}</option>`).join('');
  const prov = ctx && ctx.prov.length ? ctx.prov : [{v:'', t:'All Games'}];
  const tabs = hr.map((x, i) => `<button data-toi="${i}" data-key="${k}" class="${i === s.i ? 'act' : ''}">${esc(x.tipe)} · ${esc(String(x.tgl).slice(5))}</button>`).join('');
  const bar = `<div class="tobar">
      <select data-to="provider" data-key="${k}" data-f="to-prov|${k}">${opt(prov, s.provider)}</select>
      <select data-to="sop" data-key="${k}" data-f="to-sop|${k}">${opt(ctx ? ctx.sop : [{v:'ticket_id', t:'Ticket Id'}], s.sop)}</select>
      ${s.sop === 'win_lose_status' && ctx && ctx.wls.length ? `<select data-to="wls" data-key="${k}" data-f="to-wls|${k}">${opt(ctx.wls, s.wls)}</select>`
        : `<input class="txt" data-to="val" data-key="${k}" data-f="to-val|${k}" placeholder="Enter Ticket ID" value="${esc(s.val)}" autocomplete="off">`}
      <select data-to="sort" data-key="${k}" data-f="to-sort|${k}">${opt(ctx && ctx.sort.length ? ctx.sort : [{v:'', t:'None Sorting'}], s.sort)}</select>
      <button class="btn go" data-tocari="${k}">Search</button>
      ${s.st === 'load' ? '<span class="bd run">⟳ memuat…</span>' : ''}</div>`;
  let isi = '';
  if(s.st === 'err') isi = `<div class="empty" style="color:var(--bad)">Gagal: ${esc(s.err)}</div>`;
  else if(!s.data) isi = '<div class="empty">Memuat…</div>';
  else {
    const t = s.data;
    const sum = t.sumH && t.sumV ? `<div style="overflow-x:auto"><table class="tosum"><thead><tr>${t.sumH.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody><tr>${t.sumV.map((v, i) => `<td${i === 0 ? ' style="font-weight:700"' : ''}>${/^-/.test(v) ? `<span class="neg">${esc(v)}</span>` : esc(v)}</td>`).join('')}</tr></tbody></table></div>` : '';
    const urut = toUrut(s), a = URUT.tik && s.all && s.all.sig === toSig(s) ? s.all : null;
    const pages = urut ? Math.max(1, Math.ceil(urut.length / s.per)) : toHal(s);
    const baris = urut ? urut.slice((s.page - 1) * s.per, s.page * s.per) : t.tik, jml = urut ? urut.length : t.total;
    const info = !a ? '' : a.st === 'load' ? `<div class="hint" style="color:var(--warn)">⟳ Ngambil semua tiket dulu <b data-toprog></b>… urutan di bawah masih halaman ini aja</div>`
      : `<div class="hint">✓ Diurutin dari <b>semua halaman</b>: ${formatRibuan(a.rows.length)} tiket · diambil ${jam(a.t)} (klik Search buat ambil ulang)</div>`
        + (a.gagal || a.hal > a.dari || a.rows.length < a.total ? `<div class="hint" style="color:var(--bad)">⚠ Belum lengkap: ${a.gagal ? a.gagal + ' halaman gagal diambil. ' : ''}${a.hal > a.dari ? `cuma ${a.dari} dari ${a.hal} halaman yang diambil. ` : ''}${formatRibuan(a.rows.length)} dari ${formatRibuan(a.total)} tiket. Klik Search buat coba lagi</div>` : '');
    const tik = t.tikH ? `<div style="overflow-x:auto"><table class="totik" data-urut-id="tik"${urut ? ' data-sudah="1"' : ''}><thead><tr>${t.tikH.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${baris.length ? baris.map(row => `<tr>${row.map((b, i) => `<td>${selTO(b, t.tikH[i])}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${t.tikH.length}" class="empty">Nggak ada tiket</td></tr>`}</tbody></table></div>` : '<div class="empty">Tabel tiket nggak kebaca</div>';
    const pg = pages > 1 ? `<div class="pg"><span class="grow"></span><span style="color:var(--mu)">Halaman ${s.page} / ${pages}${jml != null ? ' · ' + formatRibuan(jml) + ' tiket' : ''}</span>
        <button data-topage="${s.page - 1}" data-key="${k}" ${s.page <= 1 ? 'disabled' : ''}>‹</button>
        ${[...new Set([1, s.page - 1, s.page, s.page + 1, pages])].filter(p => p >= 1 && p <= pages).sort((a, b) => a - b).map(p => `<button data-topage="${p}" data-key="${k}" class="${p === s.page ? 'act' : ''}">${p}</button>`).join('')}
        <button data-topage="${s.page + 1}" data-key="${k}" ${s.page >= pages ? 'disabled' : ''}>›</button></div>` : '';
    isi = sum + info + tik + pg;
  }
  return `<div class="dbox full"><h4>🎟 Turn Over</h4>
    <div class="tohead"><b>${esc((ctx && ctx.judul.split(/\s+/)[0]) || r.user || '')}</b><span>${esc(ctx ? ctx.judul.replace(/^\S+\s*/, '').replace(/\s+/g, ' ') : hr[s.i].tgl)}</span></div>
    <div class="totabs">${tabs}</div>${bar}${isi}</div>`;
}

// ---------- rekening (aksi langsung, semua web) ----------
const AKSI = new Map();   // site|pid -> {busy, pesan, err}
const RKF = new Map();    // key baris -> isian form tambah {b, no, lama}
function htmlRekAksi(r, site, pid, m){
  const a = AKSI.get(kunci(site.id, pid)) || {}, k = esc(r.key);
  const st = a.pesan ? `<div class="hint" style="margin:0 0 6px;font-weight:700;color:${a.err ? 'var(--bad)' : a.busy ? '#67e8f9' : 'var(--ok)'}">${esc(a.pesan)}</div>` : '';
  if(m.st !== 'ok' && !m.banks) return st + '<div class="empty">Memuat…</div>';
  if(!m.banks) return st + `<div class="empty">nggak kebaca${m.err ? ': ' + esc(m.err) : ''}</div>`;
  const dis = a.busy ? ' disabled' : '';
  const rows = m.banks.length ? `<table data-urut-id="rek"><thead><tr><th>Bank</th><th>Nomor</th><th>Nama</th><th>Status</th><th></th></tr></thead><tbody>${m.banks.map(b => `<tr${rkDigits(b.accNo) === r.rek ? ' class="hl"' : ''}>
      <td>${esc(b.bankName)}</td><td>${esc(b.accNo)} <button class="cp" data-cp="${esc(b.accNo)}" title="Copy nomor">⧉</button></td><td>${esc(b.accName)}</td>
      <td><span class="bd ${b.active ? 'on' : 'off'}">${b.active ? 'Active' : 'Inactive'}</span></td>
      <td style="white-space:nowrap"><button class="ract" data-rka="toggle" data-key="${k}" data-fid="${esc(b.fundId)}"${dis}>${b.active ? '⛔ Nonaktifin' : '✅ Aktifin'}</button><button class="ract del" data-rka="del" data-key="${k}" data-fid="${esc(b.fundId)}"${dis}>🗑 Hapus</button></td></tr>`).join('')}</tbody></table>`
    : '<div class="empty">Belum ada rekening</div>';
  const f = RKF.get(r.key) || {b:'', no:'', lama:''};
  const op = m.opsi || {bank:[], ewallet:[]};
  const o = (kind, x) => { const v = `${kind}::${x.value}::${x.name}`; return `<option value="${esc(v)}"${f.b === v ? ' selected' : ''}>${esc(x.name)}</option>`; };
  const aktifLama = m.banks.filter(b => b.active);
  const form = `<div class="radd${a.busy ? ' busy' : ''}">
      <select data-rkf="b" data-key="${k}" data-f="rk-b|${k}"><option value="">-- Bank / e-wallet baru --</option><optgroup label="Bank">${op.bank.map(x => o('bank', x)).join('')}</optgroup><optgroup label="E-Wallet">${op.ewallet.map(x => o('ewallet', x)).join('')}</optgroup></select>
      <input class="txt" data-rkf="no" data-key="${k}" data-f="rk-no|${k}" placeholder="Nomor rekening baru" inputmode="numeric" autocomplete="off" value="${esc(f.no)}">
      <select data-rkf="lama" data-key="${k}" data-f="rk-lama|${k}" title="Rekening lama yang dinonaktifin sesudah yang baru masuk"><option value="">Tambah aja (yang lama dibiarin)</option>${aktifLama.map(b => `<option value="${esc(b.fundId)}"${f.lama === b.fundId ? ' selected' : ''}>Ganti: nonaktifin ${esc(b.bankName)} ${esc(b.accNo)}</option>`).join('')}</select>
      <button class="btn go" data-rkadd="${k}">➕ Jalankan</button>
    </div>`;
  return st + rows + form;
}
function htmlDetail(r){
  const site = siteRow(r.key), pid = playerIdDari(r.key);
  if(!site || !pid) return '<div class="det"><div class="empty">Link member nggak kebaca, klik Refresh dulu</div></div>';
  const d = wlDari(r), m = DET.get(kunci(site.id, pid)) || {};
  const rb = n => n == null ? '-' : (formatRibuan(Math.round(n)) || '0');
  const muat = '<div class="empty">Memuat…</div>';
  const dg = v => rkDigits(v).replace(/^0+/, '');
  let cocok = '';
  if(m.st === 'ok' || m.banks){
    if(!m.banks) cocok = `<span class="bd warn" title="${esc(m.err || '')}">Bank Listing nggak kebaca</span>`;
    else if(r.rek){
      const x = m.banks.find(y => dg(y.accNo) === dg(r.rek));
      cocok = !x ? '<span class="bd off">⚠ Rekening WD nggak ada di Bank Listing</span>'
        : x.active ? `<span class="bd on">✓ Rekening WD terdaftar & Active (${esc(x.bankName)})</span>`
        : '<span class="bd warn">⚠ Rekening WD terdaftar tapi Inactive</span>';
    }
  }
  const info = `<div class="dbox"><h4>👤 Member</h4><table class="kv">
      <tr><td>Web</td><td>${chipWeb(site.id)}</td></tr>
      <tr><td>Username</td><td><b>${esc(r.user || '-')}</b></td></tr>
      <tr><td>Agent ID</td><td>${esc(m.agent || (d && d.sport && d.sport.agent) || '-')} <span class="hint">· ID BO ${esc(pid)}</span></td></tr>
      <tr><td>Account Name</td><td>${m.st === 'ok' ? esc(m.nama || '-') : '…'}</td></tr>
      <tr><td>Transaction ID</td><td>${esc(r.trx || '-')}</td></tr>
      <tr><td>Waktu</td><td>${esc(r.waktu || '-')}</td></tr>
      <tr><td>WD</td><td><b>Rp ${r.nominal == null ? '-' : formatRibuan(r.nominal)}</b> · ${esc(r.metodeTxt || '-')}</td></tr>
      <tr><td>Rekening tujuan</td><td><b>${esc(r.rek || '-')}</b> ${esc(r.rekNama || '')}<div style="margin-top:4px">${cocok}</div></td></tr>
    </table></div>`;
  const rek = `<div class="dbox"><h4>🏦 Rekening member <button class="ract" data-csu="${esc(r.key)}" title="Buka member ini di tab Rekening Member">↗ Tab Rekening</button></h4>${htmlRekAksi(r, site, pid, m)}</div>`;
  let st = muat, prov = '', to = '';
  if(d && d.st === 'err') st = `<div class="empty" style="color:var(--bad)">Gagal: ${esc(d.pesan)}</div>`;
  else if(d && d.st === 'ok'){
    const hr = d.harian || [];
    st = hr.length ? `<table data-urut-id="gs"><thead><tr><th>Tanggal</th><th>Betting Type</th><th style="text-align:right">Turnover</th><th style="text-align:right">Win/Lose</th></tr></thead><tbody>${hr.map(x => `<tr><td>${esc(x.tgl)}</td><td>${esc(x.tipe)}</td><td class="r">${rb(x.to)}</td><td class="r">${wTeks(x.wl)}</td></tr>`).join('')}
      <tr class="tot"><td colspan="2">TOTAL</td><td class="r">${rb(d.to)}</td><td class="r">${wTeks(d.total)}</td></tr></tbody></table>` : '<div class="empty">Belum ada taruhan</div>';
    const pr = Object.entries(d.provWL || {}).flatMap(([kk, a]) => a.map(x => ({kk, ...x})));
    const sisa = Object.entries(d.prov || {}).filter(([kk, a]) => !(d.provWL || {})[kk] && a.length);
    if(pr.length || sisa.length) prov = `<div class="dbox"><h4>🎰 Per provider</h4><table data-urut-id="prov"><thead><tr><th>Betting Type</th><th>Provider</th><th style="text-align:right">Turnover</th><th style="text-align:right">Win/Lose</th></tr></thead><tbody>`
      + pr.map(x => `<tr><td>${esc(x.kk)}</td><td>${esc(x.nama)}</td><td class="r">${rb(x.to)}</td><td class="r">${x.kira ? '≈ ' : ''}${wTeks(x.wl)}</td></tr>`).join('')
      + sisa.map(([kk, a]) => `<tr><td>${esc(kk)}</td><td colspan="3">${esc(a.join(', '))} <span class="hint">(rincian nggak tersedia)</span></td></tr>`).join('')
      + '</tbody></table></div>';
    to = htmlTO(r, d);
  }
  return `<div class="det">
    <div class="dtop"><b>DETAIL ${esc(r.user || '')}</b>${chipWeb(site.id)}<span class="hint" style="margin:0">Game Statement ${esc(rangeWL())} (WIB)</span><span class="grow"></span>
      <button class="btn" data-dre="${esc(r.key)}">⟳ Cek ulang</button><button class="btn" data-dmd="${esc(r.key)}">↗ Member details</button><button class="btn" data-det="${esc(r.key)}">✕ Tutup</button></div>
    <div class="dgrid">${info}${rek}<div class="dbox"><h4>📊 Game Statement</h4>${st}</div>${prov}${to}</div></div>`;
}

let RISK_LIST = [];
function daftarRisk(){
  const seen = new Set(), out = [];
  ROWS.filter(wdBesar).forEach(r => {
    const pid = playerIdDari(r.key); if(!pid) return;
    const k = kunci(r.site, pid); if(seen.has(k)) return;
    const d = WL.get(k); if(!d || d.st !== 'ok' || !d.adaSport) return;
    seen.add(k);
    const sp = d.sport || {}, id = sp.agent || pid;
    out.push({user: r.user, site: r.site, id, err: sp.err || '', teks: teksRisk(id, sp.jenis)});
  });
  return out;
}

// ===== RENDER =====
let ROWS = [], DOBEL = [], page = 1, lastScan = null;   // DOBEL = WD "Need Double Confirm", nggak ditampilin (cuma dihitung)
const jamSaja = w => { const m = String(w).match(/\d{1,2}:\d{2}(:\d{2})?/); return m ? m[0] : w; };
const rp = v => 'Rp ' + (formatRibuan(v) || '0');
function badgeSport(r){
  const d = wdBesar(r) ? wlDari(r) : null;
  return d && d.st === 'ok' && d.adaSport ? '<span class="bd sp">SPORT</span> ' : '';
}
const ST_LABEL = {ok:'OK', load:'memuat…', login:'belum login', err:'error'};
function renderWebs(){
  const n = id => ROWS.filter(r => r.site === id).length;
  $('#c-webs').innerHTML = SITES.map(s => {
    const t = ST.get(s.id) || {};
    return `<button class="chip${cfg.web === s.id ? ' act' : ''}${s.off ? ' busy' : ''}" data-web="${esc(s.id)}" title="${esc(s.origin)}${t.pesan ? ' · ' + esc(t.pesan) : ''}"><i class="${esc(t.st || '')}"></i>${esc(s.nama)}${s.off ? ' <small>off</small>' : t.st === 'ok' ? ` <small>${n(s.id)}</small>` : t.st ? ` <small>${esc(ST_LABEL[t.st] || '')}</small>` : ''}</button>`;
  }).join('') || '<span class="hint" style="margin:0">Belum ada web — klik ＋ Tambah web</span>';
  if(cfg.web && !SITES.some(s => s.id === cfg.web && !s.off)) cfg.web = '';
  $('#c-set-info').textContent = `${SITES.filter(s => !s.off).length} web aktif · ${SITES.filter(s => (ST.get(s.id) || {}).st === 'login').length} belum login`;
  if(!$('#c-web-body').contains(document.activeElement)){
    $('#c-web-body').innerHTML = SITES.map((s, i) => {
      const t = ST.get(s.id) || {};
      return `<tr${s.id === EDIT ? ' style="outline:1px solid var(--c1)"' : ''}><td><input type="checkbox" class="pick" data-won="${i}" ${s.off ? '' : 'checked'}></td>
        <td><b>${esc(s.nama)}</b></td>
        <td style="font-size:12px;color:var(--mu)">${esc(s.origin)} <span class="bd">${s.jenis.toUpperCase()}</span></td>
        <td>${s.mode === 'cookie' ? `<span class="bd warn">🍪 cookie${s.adaCookie ? '' : ' (kosong)'}</span>` : '<span class="bd on">profile ini</span>'}</td>
        <td>${t.st ? `<span class="bd ${t.st === 'ok' ? 'on' : t.st === 'load' ? 'warn' : 'off'}" title="${esc(t.pesan || '')}">${esc(ST_LABEL[t.st])}</span>` : '-'}${t.st === 'err' ? `<div class="hint" style="margin:2px 0 0">${esc((t.pesan || '').slice(0, 80))}</div>` : ''}</td>
        <td style="white-space:nowrap"><button class="ract" data-wedit="${i}">✎ Ubah</button><button class="ract" data-wbuka="${i}">↗ ${t.st === 'login' ? 'Login' : 'Buka'}</button><button class="ract del" data-whapus="${i}">🗑</button></td></tr>`;
    }).join('') || '<tr><td colspan="6" class="empty">Belum ada web</td></tr>';
  }
}
// isi ulang tabel tanpa ngilangin kursor / isian yang lagi diketik; dropdown yang lagi kebuka -> tunda
function isiUlang(el, html){
  const act = document.activeElement;
  if(act && act.tagName === 'SELECT' && el.contains(act)){ renderNanti = true; return; }
  const fk = act && el.contains(act) && act.dataset && act.dataset.f ? {f:act.dataset.f, a:act.selectionStart, b:act.selectionEnd} : null;
  el.innerHTML = html;
  if(fk){ const x = [...el.querySelectorAll('[data-f]')].find(y => y.dataset.f === fk.f); if(x){ x.focus({preventScroll:true}); try{ if(fk.a != null) x.setSelectionRange(fk.a, fk.b); }catch(e){} } }
}
function render(){
  renderWebs();
  const semua = cfg.web ? ROWS.filter(r => r.site === cfg.web) : ROWS;
  const besar = semua.filter(wdBesar), kecil = semua.filter(r => !wdBesar(r));
  const jml = l => l.reduce((s, r) => s + (r.nominal || 0), 0);
  const nDbl = DOBEL.filter(r => !cfg.web || r.site === cfg.web).length;
  $('#c-n').textContent = '(' + semua.length + ')';
  $('#c-tot').textContent = formatRibuan(jml(semua)) || '0';
  $('#c-leg-b').innerHTML = `<i style="background:var(--c2)"></i>≥ ${rp(BATAS)}: <b>${besar.length}</b> · ${rp(jml(besar))}${nDbl ? ` <span style="color:var(--mu)">· ${nDbl} double confirm disembunyiin</span>` : ''}`;
  $('#c-last').textContent = lastScan ? jam(lastScan) : '-';

  const nilai = {waktu: r => String(r.waktu), nominal: r => r.nominal || 0, user: r => String(r.user).toLowerCase(), web: r => (siteDari(r.site) || {}).nama || '',
    wl: r => { const d = wlDari(r); return d && d.st === 'ok' ? d.total : -Infinity; }};
  const ms = cfg.msort && nilai[cfg.msort.k] ? cfg.msort : {k:'waktu', d:-1};
  const tampil = semua.slice().sort((a, b) => { const x = nilai[ms.k](a), y = nilai[ms.k](b); return (x > y ? 1 : x < y ? -1 : 0) * ms.d; });
  root.querySelectorAll('th[data-msort]').forEach(th => { th.dataset.arah = th.dataset.msort === ms.k ? (ms.d > 0 ? '▲' : '▼') : ''; });
  const per = cfg.perPage, pages = Math.max(1, Math.ceil(tampil.length / per));
  if(page > pages) page = pages;
  const slice = tampil.slice((page - 1) * per, page * per);
  isiUlang($('#c-body'), slice.length ? slice.map(r => {
      const u = ANCHORS.has(r.key) ? `<a class="ulink" data-key="${esc(r.key)}" title="Buka member details (tab baru)">${esc(r.user || '-')}</a>` : esc(r.user || '-');
      return `<tr class="${wdBesar(r) ? 'rw-blue' : 'rw-yellow'}">
        <td>${esc(jamSaja(r.waktu))}</td><td>${u}${playerIdDari(r.key) ? ` <button class="cp" data-rk="${esc(r.key)}" title="Buka di Rekening Member (CS Tools)">🏦</button>` : ''}</td>
        <td title="${esc(r.metodeTxt)}">${esc(r.gw || r.metodeTxt.slice(0, 20) || '-')}</td>
        <td class="rek">${r.rek ? `<b>${esc(r.rek)}</b> <button class="cp" data-cp="${esc(r.rek)}" title="Copy nomor rekening">⧉</button>` : '<span style="color:var(--dim)">-</span>'}${r.rekNama ? `<div class="hint" style="margin:1px 0 0">${esc(r.rekNama)}</div>` : ''}</td>
        <td class="nom">Rp ${r.nominal == null ? '-' : formatRibuan(r.nominal)}${htmlWL(r)}</td>
        <td>${r.dbl ? '<span class="bd dbl">DOUBLE CONFIRM</span> ' : ''}${badgeSport(r)}<span class="bd pend" title="${esc(r.statusTxt)}">${esc((r.statusTxt || 'Pending').slice(0, 24))}</span><button class="bdet${OPEN.has(r.key) ? ' on' : ''}" data-det="${esc(r.key)}">▸ Detail</button></td>
        <td>${chipWeb(r.site)}</td></tr>`;
    }).join('') : '<tr><td colspan="7" class="empty">Nggak ada WD pending ≥ 2 juta</td></tr>');
  // popup Detail
  const dk = [...OPEN][0], dr = dk && ROWS.find(x => x.key === dk);
  $('#det-modal').hidden = !dr;
  if(dr){ isiUlang($('#det-isi'), htmlDetail(dr)); urutTabel($('#det-isi')); }
  else if(dk){ OPEN.clear(); }
  renderRek();
  const s = Math.max(1, Math.min(page - 2, pages - 4)), e = Math.min(pages, s + 4);
  let h = `<button data-p="${page - 1}" ${page <= 1 ? 'disabled' : ''}>‹</button>`;
  for(let i = s; i <= e; i++) h += `<button data-p="${i}" class="${i === page ? 'act' : ''}">${i}</button>`;
  h += `<button data-p="${page + 1}" ${page >= pages ? 'disabled' : ''}>›</button>`;
  $('#c-pg').innerHTML = h;

  RISK_LIST = daftarRisk().filter(x => !cfg.web || x.site === cfg.web);
  const belum = [...new Set(besar.map(r => playerIdDari(r.key) && kunci(r.site, playerIdDari(r.key))).filter(Boolean))].filter(k => { const d = WL.get(k); return !d || d.st === 'load'; }).length;
  $('#c-risk-n').textContent = '(' + RISK_LIST.length + ')';
  $('#c-risk-info').textContent = belum ? `masih ngecek ${belum} member…` : 'Game Statement ' + rangeWL() + ' (WIB) · cuma WD ≥ 2 juta';
  $('#c-risk-all').style.display = RISK_LIST.length > 1 ? '' : 'none';
  $('#c-risk-body').innerHTML = RISK_LIST.length ? RISK_LIST.map((x, i) => `<tr>
      <td style="vertical-align:top"><b>${esc(x.user)}</b> ${chipWeb(x.site)}<div class="hint" style="margin:2px 0 0">${esc(x.id)}</div></td>
      <td><pre class="risk">${esc(x.teks)}</pre>${x.err ? `<div class="hint" style="color:var(--bad)">jenis sport nggak kebaca: ${esc(x.err)}</div>` : ''}</td>
      <td style="vertical-align:top"><button class="btn" data-copy="${i}">⧉ Copy</button></td></tr>`).join('')
    : `<tr><td colspan="3" class="empty">${belum ? 'Lagi ngecek Game Statement member…' : 'Nggak ada member WD ≥ 2 juta yang main sport'}</td></tr>`;
}
let renderNanti = false;
root.addEventListener('focusout', () => { if(renderNanti) setTimeout(() => { const a = document.activeElement; if(renderNanti && !(a && a.tagName === 'SELECT' && ($('#c-body').contains(a) || $('#rk-cards').contains(a) || $('#det-isi').contains(a)))){ renderNanti = false; render(); } }, 50); });

// ===== REFRESH (semua web barengan) =====
let aktif = false, timer = null, nextAt = 0, sibuk = false;
async function refresh(){
  if(sibuk) return;
  sibuk = true;
  try{
    const list = SITES.filter(s => !s.off);
    if(!list.length){ ROWS = []; DOBEL = []; render(); return; }
    list.forEach(s => { if(!ST.has(s.id)) ST.set(s.id, {st:'load'}); });
    renderWebs();
    const hasil = await Promise.all(list.map(async s => {
      try{ const rows = await ambilWD(s); ST.set(s.id, {st:'ok', n:rows.length, t:Date.now()}); return rows; }
      catch(e){ ST.set(s.id, {st: /sesi BO habis/.test(e.message) ? 'login' : 'err', pesan:e.message, t:Date.now()}); return []; }
    }));
    const smua = hasil.flat();
    DOBEL = smua.filter(r => r.dbl);
    ROWS = smua.filter(r => !r.dbl).sort((a, b) => String(b.waktu).localeCompare(String(a.waktu)));
    lastScan = new Date();
    render();
    cekWL();   // jalan di belakang, nggak ditunggu
    praMuat(); // siapin panel Rekening semua web, biar ganti web langsung kebuka
  } finally { sibuk = false; }
}
function renderRun(){
  $('#c-run').className = 'pill ' + (aktif ? 'run' : 'stop');
  $('#c-run-t').textContent = aktif ? 'Auto refresh ON' : 'Auto refresh OFF';
}
function jadwal(){
  clearTimeout(timer);
  if(!aktif) return;
  nextAt = Date.now() + cfg.interval * 1000;
  timer = setTimeout(async () => { await refresh(); jadwal(); }, cfg.interval * 1000);
}
function mulai(){ aktif = true; renderRun(); refresh().then(jadwal); }
function matikan(pesan){ aktif = false; clearTimeout(timer); timer = null; nextAt = 0; renderRun(); if(pesan) toast(pesan); }
setInterval(() => {
  const el = $('#c-next'); if(!el) return;
  if(!aktif) el.textContent = '-';
  else if(sibuk) el.textContent = 'memuat…';
  else if(nextAt) el.textContent = Math.max(0, Math.ceil((nextAt - Date.now()) / 1000)) + 's';
}, 1000);

// ===== EVENT =====
$('#c-run').addEventListener('click', () => { aktif ? matikan() : mulai(); });
$('#c-ref').addEventListener('click', async () => { if(sibuk){ toast('Lagi memuat…'); return; } await refresh(); toast('Semua web di-refresh'); });
$('#c-int').value = cfg.interval;
$('#c-int').addEventListener('change', e => {
  cfg.interval = Math.max(5, Math.min(300, parseInt(e.target.value) || 10));
  e.target.value = cfg.interval; saveCfg();
  if(aktif) jadwal();
});
$('#c-per').value = String(cfg.perPage);
$('#c-per').addEventListener('change', e => { cfg.perPage = +e.target.value; saveCfg(); page = 1; render(); });
$('#c-pg').addEventListener('click', e => { const b = e.target.closest('button[data-p]'); if(!b || b.disabled) return; page = +b.dataset.p; render(); });
// chip web: klik = filter web itu (klik lagi = semua web)
$('#c-webs').addEventListener('click', e => { const b = e.target.closest('[data-web]'); if(!b) return; cfg.web = cfg.web === b.dataset.web ? '' : b.dataset.web; saveCfg(); page = 1; render(); });
// ---------- pengaturan web (disimpan di ekstensi) ----------
let EDIT = '', fMode = 'profile';
function segSet(v){ fMode = v; document.querySelectorAll('#f-mode button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); $('#cookie-box').hidden = v !== 'cookie'; }
function isiForm(id){
  const w = (CFG.webs || []).find(x => x.id === id);
  EDIT = w ? w.id : '';
  $('#f-judul').textContent = w ? '✎ Ubah web · ' + (w.nama || w.bo) : '＋ Web baru';
  $('#f-nama').value = w ? w.nama || '' : ''; $('#f-bo').value = w ? w.bo || '' : ''; $('#f-cookie').value = '';
  segSet(w && w.mode === 'cookie' ? 'cookie' : 'profile');
  $('#cookie-info').innerHTML = w && w.adaCookie ? '🍪 Cookie tersimpan di ekstensi. Tempel lagi buat ganti. <a href="#" id="cookie-hapus">Hapus cookie</a>' : 'Belum ada cookie tersimpan.';
  $('#f-st').textContent = '';
  renderWebs();
}
const rapikanCookie = teks => { const p = []; String(teks || '').split(/\r?\n/).forEach(b => b.replace(/^cookie\s*:\s*/i, '').split(';').forEach(x => { x = x.trim(); if(/^[^=\s]+=./.test(x)) p.push(x); })); return p.join('; '); };
async function simpanCfg(webs){
  if(sldJalan()) throw new Error('saldo masih diproses, tunggu selesai dulu');
  CFG = await kirimExt({op:'simpanCfg', cfg:{webs}});
  setSites(CFG.webs); TOK.clear(); RK_FORM.clear(); PRA.clear(); SLD.panel.clear(); SLD.kunci = '';
  // web yang dihapus / dimatiin / ganti alamat: panelnya dibuang. Web lain nggak disentuh (bisa aja lagi jalan)
  [...CSP].forEach(([id, p]) => { const x = siteDari(id); if(!x || x.off || x.origin !== p.origin) csBuang(id); });
  cadangkan();
  renderWebs();
}
// ---------- cadangan daftar web ----------
// Daftar web (nama, link BO, cara login) disalin ke browser web ini juga, biar kalau ekstensi dihapus / dipasang ulang
// tinggal dipulihin. Cookie NGGAK ikut dicadangin (rahasia) -> web yang pakai cookie tempel harus ditempel ulang.
const KEY_CADANGAN = 'wdc_cadangan_web_v1';
function cadangkan(){
  try{ if((CFG.webs || []).length) localStorage.setItem(KEY_CADANGAN, JSON.stringify({t: Date.now(), webs: CFG.webs.map(w => ({id:w.id, nama:w.nama, bo:w.bo, mode:w.mode, off:!!w.off}))})); }catch(e){}
}
function cadangan(){ try{ const c = JSON.parse(localStorage.getItem(KEY_CADANGAN) || 'null'); return c && Array.isArray(c.webs) && c.webs.length ? c : null; }catch(e){ return null; } }
function tawarPulihkan(){
  const c = cadangan(), box = $('#pulih');
  if(!c || (CFG.webs || []).length){ box.hidden = true; return; }
  box.hidden = false;
  $('#pulih-info').textContent = `${c.webs.length} web (${c.webs.map(w => w.nama).join(', ')}) · dicadangin ${new Date(c.t).toLocaleString('id-ID')}`;
}
$('#pulih-go').addEventListener('click', async () => {
  const c = cadangan(); if(!c) return;
  try{
    await simpanCfg(c.webs.map(w => Object.assign({}, w, {cookie:''})));
    $('#pulih').hidden = true;
    const ck = c.webs.filter(w => w.mode === 'cookie').map(w => w.nama);
    toast(c.webs.length + ' web dipulihin' + (ck.length ? ' — tempel ulang cookie: ' + ck.join(', ') : ''));
    if(ck.length) $('#c-set').open = true;
    refresh();
  }catch(e){ toast('Gagal: ' + e.message); }
});
$('#pulih-x').addEventListener('click', () => { $('#pulih').hidden = true; });
$('#c-add-web').addEventListener('click', () => { $('#c-set').open = true; isiForm(''); setTimeout(() => $('#f-nama').focus(), 30); });
$('#f-mode').addEventListener('click', e => { const b = e.target.closest('button'); if(b) segSet(b.dataset.v); });
$('#f-baru').addEventListener('click', () => isiForm(''));
$('#f-simpan').addEventListener('click', async () => {
  const st = $('#f-st'); let origin = '';
  try{ const u = new URL(/^https?:\/\//i.test($('#f-bo').value.trim()) ? $('#f-bo').value.trim() : 'https://' + $('#f-bo').value.trim()); if(/^https?:$/.test(u.protocol) && u.hostname.includes('.')) origin = u.origin; }catch(e){}
  if(!origin){ st.innerHTML = '<span style="color:var(--bad)">⚠ Link BO nggak valid (contoh: https://ug4c.ug-admin4.com/…)</span>'; return; }
  const ck = rapikanCookie($('#f-cookie').value), lama = (CFG.webs || []).find(x => x.id === EDIT);
  if(fMode === 'cookie' && !ck && !(lama && lama.adaCookie)){ st.innerHTML = '<span style="color:var(--bad)">⚠ Tempel cookie BO dulu (atau pilih Login profile Chrome ini)</span>'; return; }
  if((CFG.webs || []).some(x => x.bo === origin && x.id !== EDIT)){ st.innerHTML = '<span style="color:var(--bad)">⚠ Web itu udah ada di daftar</span>'; return; }
  const w = {id: EDIT || Date.now().toString(36), nama: ($('#f-nama').value.trim() || new URL(origin).hostname.split('.')[0]).toUpperCase().slice(0, 20), bo: origin, mode: fMode, cookie: ck, off: lama ? !!lama.off : false};
  const webs = (CFG.webs || []).map(x => Object.assign({}, x));
  const i = webs.findIndex(x => x.id === w.id);
  if(i >= 0) webs[i] = Object.assign(webs[i], w); else webs.push(w);
  try{ await simpanCfg(webs); ST.delete(w.id); isiForm(''); toast('Web ' + w.nama + ' disimpan'); refresh(); }
  catch(e){ st.innerHTML = '<span style="color:var(--bad)">⚠ ' + esc(e.message) + '</span>'; }
});
$('#c-set').addEventListener('click', async e => {
  if(!e.target.closest('#cookie-hapus')) return;
  e.preventDefault();
  const webs = (CFG.webs || []).map(x => x.id === EDIT ? Object.assign({}, x, {hapusCookie:true, mode:'profile'}) : Object.assign({}, x));
  await simpanCfg(webs); isiForm(EDIT); toast('Cookie dihapus — balik pakai login profile ini');
});
$('#c-web-body').addEventListener('change', async e => {
  const on = e.target.closest('[data-won]'); if(!on) return;
  const s = SITES[+on.dataset.won]; if(!s) return;
  const webs = (CFG.webs || []).map(x => x.id === s.id ? Object.assign({}, x, {off: !on.checked}) : Object.assign({}, x));
  await simpanCfg(webs);
  if(!on.checked) ROWS = ROWS.filter(r => r.site !== s.id);
  render(); refresh();
});
$('#c-web-body').addEventListener('click', async e => {
  const ed = e.target.closest('[data-wedit]'), bk = e.target.closest('[data-wbuka]'), hp = e.target.closest('[data-whapus]');
  if(ed){ const s = SITES[+ed.dataset.wedit]; if(s){ isiForm(s.id); $('#f-nama').focus(); } }
  if(bk){ const s = SITES[+bk.dataset.wbuka]; if(s) window.open(s.origin + INSTANT(s), '_blank'); }
  if(hp){
    const s = SITES[+hp.dataset.whapus];
    if(s && window.confirm(`Hapus web ${s.nama} (${s.origin}) dari daftar?`)){
      await simpanCfg((CFG.webs || []).filter(x => x.id !== s.id));
      ROWS = ROWS.filter(r => r.site !== s.id); ST.delete(s.id);
      if(EDIT === s.id) isiForm('');
      render();
    }
  }
});
// sesudah login di tab lain, balik ke tab ini -> langsung refresh
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible' && !$('#app').hidden && [...ST.values()].some(t => t.st === 'login')){ TOK.clear(); RK_FORM.clear(); PRA.clear(); refresh(); } });

const klikTabel = async e => {
  const g = sel => e.target.closest(sel);
  let b;
  if((b = g('[data-rka]'))){ if(!b.disabled) rkJalan(b.dataset.key, b.dataset.rka, b.dataset.fid); return; }
  if((b = g('[data-rkadd]'))){ rkKirimForm(b.dataset.rkadd); return; }
  if((b = g('[data-csu]'))){ const r = ROWS.find(x => x.key === b.dataset.csu); if(r) rkBukaRow(r); return; }
  if((b = g('[data-toi]'))){ const s = toState(b.dataset.key); s.i = +b.dataset.toi; s.page = 1; s.provider = ''; s.data = null; toLoad(b.dataset.key); return; }
  if((b = g('[data-tocari]'))){ const s = toState(b.dataset.tocari); s.page = 1; s.paksa = true; toLoad(b.dataset.tocari); return; }
  if((b = g('[data-topage]'))){ if(b.disabled) return; const s = toState(b.dataset.key); s.page = +b.dataset.topage; if(toUrut(s)) render(); else toLoad(b.dataset.key); return; }
  if((b = g('[data-det]'))){
    const k = b.dataset.det;
    delete URUT.tik;   // member lain: mulai tanpa urutan (biar nggak langsung narik puluhan halaman)
    if(OPEN.has(k)) OPEN.clear();
    else { OPEN.clear(); OPEN.add(k); const site = siteRow(k), pid = playerIdDari(k); if(site && pid){ muatDetail(site, pid); cekWL(); } }
    render(); return;
  }
  if((b = g('[data-dre]'))){ const site = siteRow(b.dataset.dre), pid = playerIdDari(b.dataset.dre); if(site && pid){ WL.delete(kunci(site.id, pid)); TOV.delete(b.dataset.dre); muatDetail(site, pid, true); render(); cekWL(); toast('Cek ulang ' + pid + '…'); } return; }
  if((b = g('[data-dmd]'))){ const m = ANCHORS.get(b.dataset.dmd); if(m && m.href) window.open(m.href, '_blank'); return; }
  if((b = g('[data-cp]'))){ await salin(b.dataset.cp); toast('Nomor tercopy: ' + b.dataset.cp); return; }
  if((b = g('[data-urut]'))){ urutKlik(b); return; }
  if((b = g('[data-rk]'))){ const r = ROWS.find(x => x.key === b.dataset.rk); if(r) rkBukaRow(r); return; }
  const a = g('a.ulink'); if(!a) return;
  e.preventDefault();
  const m = ANCHORS.get(a.dataset.key);
  if(m && m.href){ window.open(m.href, '_blank'); return; }
  toast('Link member nggak ketemu, klik Refresh dulu');
};
$('#c-body').addEventListener('click', klikTabel);
$('#det-modal').addEventListener('click', e => { if(e.target.id === 'det-modal'){ OPEN.clear(); render(); return; } klikTabel(e); });
['#c-body','#det-isi'].forEach(sel => $(sel).addEventListener('change', e => {
  const t = e.target;
  if(t.dataset.to){ const s = toState(t.dataset.key); s[t.dataset.to] = t.value; if(t.dataset.to === 'sop'){ s.val = ''; s.wls = '0'; } if(t.dataset.to !== 'val'){ s.page = 1; t.blur(); renderNanti = false; toLoad(t.dataset.key); } return; }
  if(t.dataset.rkf){ const f = RKF.get(t.dataset.key) || {b:'', no:'', lama:''}; f[t.dataset.rkf] = t.value; RKF.set(t.dataset.key, f); }
}));
['#c-body','#det-isi'].forEach(sel => $(sel).addEventListener('input', e => {
  const t = e.target;
  if(t.dataset.to === 'val') toState(t.dataset.key).val = t.value;
  if(t.dataset.rkf === 'no'){ const f = RKF.get(t.dataset.key) || {b:'', no:'', lama:''}; f.no = t.value; RKF.set(t.dataset.key, f); }
}));
['#c-body','#det-isi'].forEach(sel => $(sel).addEventListener('keydown', e => {
  if(e.key !== 'Enter') return;
  const t = e.target;
  if(t.dataset.to === 'val'){ e.preventDefault(); const s = toState(t.dataset.key); s.page = 1; toLoad(t.dataset.key); }
  if(t.dataset.rkf === 'no'){ e.preventDefault(); rkKirimForm(t.dataset.key); }
}));
$('#c-risk-body').addEventListener('click', async e => {
  const b = e.target.closest('button[data-copy]'); if(!b) return;
  const x = RISK_LIST[+b.dataset.copy]; if(!x) return;
  await salin(x.teks);
  b.textContent = '✓ Tercopy'; setTimeout(() => { b.textContent = '⧉ Copy'; }, 1500);
});
$('#c-risk-all').addEventListener('click', async () => {
  if(!RISK_LIST.length) return;
  await salin(RISK_LIST.map(x => x.teks).join('\n\n'));
  toast(RISK_LIST.length + ' format tercopy');
});

// ==========================================================
// 🏦 REKENING MEMBER — aksi rekening (panel Detail + tab Rekening Member), web mana aja
// ==========================================================
// ---------- aksi rekening dari panel Detail (web mana aja) ----------
function aksiSet(k, o){ AKSI.set(k, Object.assign(AKSI.get(k) || {}, o)); render(); }
async function rkJalan(key, act, arg){
  const site = siteRow(key), pid = playerIdDari(key);
  if(!site || !pid) return;
  const k = kunci(site.id, pid), a = AKSI.get(k) || {};
  if(a.busy) return toast('Masih ada aksi rekening yang jalan');
  const user = (ROWS.find(r => r.key === key) || RKM.kartu.find(x => x.key === key) || {}).user || pid, siapa = `${user} (${site.nama})`;
  try{
    const banks = await rkBanks(site, pid);
    if(act === 'toggle' || act === 'del'){
      const b = banks.find(x => x.fundId === arg);
      if(!b) throw new Error('rekening itu udah nggak ada di Bank Listing');
      const lbl = `${b.bankName} ${b.accNo}`;
      if(act === 'del' && !window.confirm(`HAPUS rekening ${lbl} (${b.accName || '-'}) milik ${siapa}?\n\nDihapus permanen, nggak bisa di-undo.`)) return;
      aksiSet(k, {busy:true, err:false, pesan:(act === 'del' ? 'Menghapus ' : b.active ? 'Nonaktifin ' : 'Aktifin ') + lbl + '…'});
      if(act === 'del'){
        if(!await rkHapus(site, b, pid)) throw new Error('hapus ' + lbl + ' ditolak BO');
        if((await rkBanks(site, pid)).some(x => x.fundId === b.fundId)) throw new Error(lbl + ' masih ada di Bank Listing');
        aksiSet(k, {busy:false, pesan:'✓ ' + lbl + ' dihapus'});
      } else {
        const h = await rkEdit(site, b, pid, b.active ? '0' : '1');
        if(!h.ok) throw new Error(h.message || 'ditolak BO');
        const x = (await rkBanks(site, pid)).find(y => y.fundId === b.fundId);
        if(!x || x.active === b.active) throw new Error(lbl + ' statusnya belum berubah — cek manual');
        aksiSet(k, {busy:false, pesan:`✓ ${lbl} sekarang ${x.active ? 'Active' : 'Inactive'}`});
      }
    } else if(act === 'add'){
      const {kind, value, label, no, lama, nama} = arg;
      if(!/^\d{8,20}$/.test(no)) throw new Error('nomor harus 8-20 digit angka');
      const method = kind === 'ewallet' ? '7' : '5';
      if(banks.filter(x => x.method === method).length >= RK_MAX) throw new Error(`kuota ${kind === 'ewallet' ? 'e-wallet' : 'bank'} penuh (${RK_MAX}) — hapus yang lama dulu`);
      const sama = x => rkDigits(x.accNo) === no && (String(rkValue(site, x)) === String(value) || rkNorm(x.bankName) === rkNorm(label));
      if(banks.some(sama)) throw new Error(`${label} ${no} udah terdaftar`);
      const accName = (nama || (banks.find(x => x.accName) || {}).accName || '').toUpperCase();
      if(!accName) throw new Error('Account Name member nggak kebaca');
      const old = lama ? banks.find(x => x.fundId === lama) : null;
      aksiSet(k, {busy:true, err:false, pesan:`Menambah ${label} ${no}…`});
      const h = await rkTambah(site, {pid, method, value, accNo:no, accName});
      const sesudah = await rkBanks(site, pid);
      if(!sesudah.some(sama)){
        const p = h.payload, m = (p && typeof p === 'object' && (p.message || p.m)) || (h.ok ? '' : 'HTTP ' + h.status);
        throw new Error(`${label} ${no} belum masuk ke Bank Listing${m ? ' · BO: ' + String(m).slice(0, 120) : ''}${old ? ' (rekening lama BELUM dinonaktifin)' : ''}`);
      }
      RKF.delete(key);
      if(old && old.active){
        aksiSet(k, {pesan:`✓ ${label} ${no} masuk · nonaktifin ${old.bankName} ${old.accNo}…`});
        const o2 = sesudah.find(x => x.fundId === old.fundId);
        if(o2 && o2.active){
          const t = await rkEdit(site, o2, pid, '0');
          if(!t.ok) throw new Error(`${label} ${no} SUDAH masuk, tapi ${old.bankName} ${old.accNo} gagal dinonaktifin: ${t.message || 'ditolak BO'}`);
        }
        aksiSet(k, {busy:false, pesan:`✓ Ganti ${old.bankName} ${old.accNo} → ${label} ${no}`});
      } else aksiSet(k, {busy:false, pesan:`✓ ${label} ${no} ditambah`});
      toast('Selesai: ' + siapa + ' · ' + label + ' ' + no);
    }
  }catch(e){
    aksiSet(k, {busy:false, err:true, pesan:'✕ ' + e.message});
  }finally{
    muatDetail(site, pid, true);
  }
}
function rkKirimForm(key){
  const site = siteRow(key), pid = playerIdDari(key); if(!site || !pid) return;
  const k = kunci(site.id, pid), m = DET.get(k) || {}, f = RKF.get(key) || {};
  const [kind, value, label] = (f.b || '').split('::');
  const no = rkDigits(f.no);
  if(!kind || !value) return aksiSet(k, {err:true, pesan:'✕ Pilih bank / e-wallet dulu'});
  if(!no) return aksiSet(k, {err:true, pesan:'✕ Nomor rekening belum diisi'});
  rkJalan(key, 'add', {kind, value, label, no, lama: f.lama || '', nama: m.nama});
}


// ==========================================================
// 🏦 TAB REKENING MEMBER — panel CS Tools asli, buat web yang dipilih (chip web)
// ==========================================================
const RKM = {kartu: []};
function renderRek(){
  const box = $('#rk-webs');
  const html = SITES.filter(s => !s.off).map(s => `<button class="rkchip${s.id === CSW.id ? ' on' : ''}${SIBUK.get(s.id) ? ' sibuk' : ''}" data-rkweb="${esc(s.id)}" style="--w:${warnaWeb(s.id)}">${esc(s.nama)}</button>`).join('') || '<span class="hint" style="margin:0">Belum ada web</span>';
  if(box.innerHTML !== html) box.innerHTML = html;
}
function rkStatus(t, err){ const e = $('#rk-st'); e.textContent = t || ''; e.style.color = err ? 'var(--bad)' : '#a5d6a7'; }
const CSW = {id: '', siap: null};   // web yang panel CS Tools-nya lagi kepasang
// request yang mindahin saldo: nggak pernah diulang otomatis
const JALUR_SALDO = /\/(save_admin_\w+|confirm|confirm_withdraw)(\/|$)/;
// ---------- halaman Account Listing tiap web disiapin duluan -> ganti web langsung kebuka, nggak nunggu BO ----------
const PRA = new Map();   // site.id -> {data:{form}, t, janji, gagal}
function siapkanWeb(site, baru){
  let p = PRA.get(site.id);
  if(!p) PRA.set(site.id, p = {data:null, t:0, janji:null, gagal:0});
  if(p.janji) return p.janji;
  if(p.data && !baru) return Promise.resolve(p.data);
  p.janji = (async () => {
    const r = await req(site, '/account_listing'); cekRes(r);
    const doc = htmlDoc(await r.text()), t = (doc.querySelector('meta[name="csrf-token"]') || {}).content;
    if(!t || halLogin(doc)) throw new Error('sesi BO habis — login BO ' + site.nama + ' dulu');
    TOK.set(site.id, t);
    p.data = {form: doc.getElementById('member_search_form')}; p.t = Date.now(); p.gagal = 0;
    return p.data;
  })();
  p.janji.catch(() => { p.data = null; p.gagal = Date.now(); }).finally(() => { p.janji = null; });
  return p.janji;
}
let praJalan = false;
async function praMuat(){
  if(praJalan) return;
  praJalan = true;
  try{
    const antri = SITES.filter(s => { const p = PRA.get(s.id); return !s.off && (ST.get(s.id) || {}).st !== 'login' && !(p && (p.data || p.janji || Date.now() - p.gagal < 60e3)); });
    const kerja = async () => { for(let s; (s = antri.shift());) await siapkanWeb(s).catch(() => {}); };
    await Promise.all([kerja(), kerja(), kerja()]);
  } finally { praJalan = false; }
}
// web yang lagi ada request-nya -> chip-nya kedip
const SIBUK = new Map();
function webSibuk(id, d){ SIBUK.set(id, Math.max(0, (SIBUK.get(id) || 0) + d)); const b = [...document.querySelectorAll('[data-rkweb]')].find(x => x.dataset.rkweb === id); if(b) b.classList.toggle('sibuk', SIBUK.get(id) > 0); }
// fetch versi CS Tools: semua request ke BO web yang dipilih, lewat ekstensi
function fetchWeb(site){
  const jalan = fetchWeb1(site);
  return async (url, o) => { webSibuk(site.id, 1); try{ return await jalan(url, o); } finally { webSibuk(site.id, -1); } };
}
function fetchWeb1(site){
  return async (url, o = {}) => {
    const u = new URL(String(url), site.origin + '/');
    if(u.origin !== site.origin) throw new Error('alamat di luar web ' + site.nama);
    let body = o.body;
    if(body instanceof FormData) body = new URLSearchParams([...body.entries()].map(([k, v]) => [k, String(v)])).toString();
    else if(body instanceof URLSearchParams) body = body.toString();
    const h = o.headers || {}, xhr = !!(h['X-Requested-With'] || h['x-requested-with']), post = String(o.method || 'GET').toUpperCase() === 'POST';
    const sekali = JALUR_SALDO.test(u.pathname);
    let d;
    // _token selalu token web INI (bukan token web yang lagi kebuka). 419 = ditolak sebelum diproses -> aman diulang pakai token baru.
    for(let i = 0; i < 2; i++){
      let b = body == null ? '' : String(body);
      if(post || u.searchParams.has('_token')){
        let t;
        try{ t = await tok(site, i > 0); }catch(e){ if(i) break; throw e; }
        if(post){ const p = new URLSearchParams(b); p.set('_token', t); b = p.toString(); }
        if(u.searchParams.has('_token')) u.searchParams.set('_token', t);
      }
      d = await kirimExt({op:'bo', web:site.id, path:u.pathname + u.search, method: post ? 'POST' : 'GET', body:b, xhr, sekali, manual: o.redirect === 'manual'});
      if(!post || d.status !== 419) break;
    }
    const keLogin = /\/(login|signin)\b/i.test(d.url || '');
    const res = {ok: d.status >= 200 && d.status < 300 && !keLogin, status: d.status, type: d.type || 'basic', url: d.url || u.href, redirected: keLogin,
      headers: {get: n => /^content-type$/i.test(n) ? d.ct || null : null}, text: async () => d.text || '', json: async () => JSON.parse(d.text || 'null'), clone(){ return res; }};
    return res;
  };
}
// Panel tiap web tetap hidup pas pindah web: yang nggak kelihatan diparkir (disembunyiin, bukan dibuang),
// jadi ganti rekening yang lagi jalan tetap lanjut sampai beres.
const CSP = new Map();   // site.id -> {box, origin}
const parkir = document.createElement('div'); parkir.hidden = true; document.body.appendChild(parkir);
function csParkir(){ const b = document.getElementById('csToolsBox'); if(b){ b.id = 'csToolsBox_parkir'; parkir.appendChild(b); } }
function csBuang(id){ const p = CSP.get(id); if(p) p.box.remove(); CSP.delete(id); if(CSW.id === id) CSW.siap = null; }
async function csPasang(siteId, paksa){
  const site = siteDari(siteId) || SITES.find(s => !s.off);
  if(!site){ $('#rk-cs').innerHTML = '<div class="pnl"><div class="empty">Tambah web dulu di ⚙ Pengaturan web</div></div>'; return null; }
  if(!paksa && CSW.id === site.id && CSW.siap) return CSW.siap;
  csParkir();
  if(paksa) csBuang(site.id);
  CSW.id = site.id; renderRek();
  const isi = $('#rk-cs');
  const tampil = box => { box.id = 'csToolsBox'; isi.innerHTML = ''; isi.appendChild(box); return box; };
  CSW.siap = (async () => {
    const pra = PRA.get(site.id), hidup = CSP.get(site.id);
    let data = !paksa && pra && pra.data;
    if(hidup || data){
      rkStatus('');
      // udah disiapin -> langsung kebuka, sesi BO dicek di belakang
      if(!pra || Date.now() - pra.t > 60e3) siapkanWeb(site, true).catch(e => { if(CSW.id === site.id) rkStatus(e.message, true); });
      if(hidup) return tampil(hidup.box);
    } else {
      rkStatus('Membuka panel ' + site.nama + '…');
      isi.innerHTML = '<div class="pnl"><div class="empty">Membuka panel CS Tools ' + esc(site.nama) + '…</div></div>';
      data = await siapkanWeb(site, true);
      if(CSW.id !== site.id) return null;   // keburu pindah web lain
    }
    // form cari member web itu: cuma buat dibaca isiannya, nggak dipasang di halaman (biar nggak bisa kekirim)
    let form = null;
    if(data.form){
      form = document.importNode(data.form, true);
      form.setAttribute('action', new URL(data.form.getAttribute('action') || '/account_listing', site.origin + '/').href);
      form.querySelectorAll('script, button, input[type=submit], input[type=button], input[type=image]').forEach(x => x.remove());
    }
    let box = null;
    window.csMount({
      nama: site.nama, form,
      label: () => box && box.id !== 'csToolsBox' ? site.nama + ' · ' : '',   // notif dari web yang lagi nggak kelihatan
      location: {origin: site.origin, hostname: new URL(site.origin).hostname, pathname: '/account_listing', search: '', href: site.origin + '/account_listing'},
      fetch: fetchWeb(site),
      rename: async (pid, nama) => {
        const el = box && box.querySelector(`.rk-card[data-player-id="${CSS.escape(String(pid))}"] .rk-username`);
        webSibuk(site.id, 1);
        try{ return await rkGantiNama(site, String(pid), nama, el ? el.textContent.trim() : ''); } finally { webSibuk(site.id, -1); }
      }
    });
    box = document.getElementById('csToolsBox');
    if(!box) throw new Error('panel CS Tools nggak kebuka');
    CSP.set(site.id, {box, origin: site.origin});
    rkStatus('');
    return tampil(box);
  })();
  const siap = CSW.siap;
  siap.catch(e => { if(CSW.siap !== siap) return; rkStatus(e.message, true); isi.innerHTML = `<div class="pnl"><div class="empty" style="color:var(--bad)">${esc(e.message)}</div></div>`; CSW.siap = null; });
  return siap;
}
const fokusCari = () => { const b = document.getElementById('csToolsBox'); const x = b && (b.querySelector('.cs-paste-input') || b.querySelector('.account-search')); if(x){ x.focus(); x.select(); } };   // diblok -> tempel pesan baru langsung nimpa yang lama
// buka tab Rekening Member di web itu + langsung cari username-nya
async function csCari(siteId, q){
  bukaView('rek');
  const box = await csPasang(siteId).catch(() => null);
  if(!box || !q) return;
  const u = box.querySelector('.account-search-username'), a = box.querySelector('.account-search');
  if(u){ u.value = q; if(a) a.value = ''; } else if(a) a.value = q;
  box.querySelector('.search-btn').click();
}
function rkBukaRow(r){ csCari(r.site, r.user); }
$('#rk-webs').addEventListener('click', async e => { const b = e.target.closest('[data-rkweb]'); if(!b) return; await csPasang(b.dataset.rkweb).catch(() => {}); fokusCari(); });
$('#rk-webs').addEventListener('pointerover', e => { const b = e.target.closest('[data-rkweb]'), s = b && siteDari(b.dataset.rkweb); if(s) siapkanWeb(s).catch(() => {}); });
$('#rk-reload').addEventListener('click', async () => { await csPasang(CSW.id, true).catch(() => {}); fokusCari(); });

// ==========================================================
// 💰 TAB SALDO — add / cut saldo: modul Bulk CS Tools yang sama (cs-saldo.js), buat web yang dipilih
// ==========================================================
const SLD = {id:'', mode:'add', kunci:'', panel:new Map()};   // panel: 'site|mode' -> elemen (isian nggak hilang pas pindah web)
let VERSI_EXT = '0';
const sldJalan = () => [...SLD.panel.values()].some(p => p.querySelector('.start').disabled);
function sldPasang(){
  const isi = $('#sl-cs'), hidup = SITES.filter(s => !s.off);
  const site = hidup.find(s => s.id === SLD.id) || hidup[0];
  SLD.id = site ? site.id : '';
  $('#sl-webs').innerHTML = hidup.map(s => `<button class="rkchip${s.id === SLD.id ? ' on' : ''}" data-slweb="${esc(s.id)}" style="--w:${warnaWeb(s.id)}">${esc(s.nama)}</button>`).join('');
  $('#sl-mode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === SLD.mode));
  const kosong = t => { SLD.kunci = ''; isi.innerHTML = `<div class="pnl"><div class="empty">${t}</div></div>`; };
  if(lebihBaru(VERSI_EXT_SALDO, VERSI_EXT)) return kosong(`Tab Saldo butuh ekstensi <b>v${VERSI_EXT_SALDO}</b> (di profile ini v${esc(VERSI_EXT)}). Download ulang ZIP, timpa folder <code>ext</code>, klik ⟳ di <code>chrome://extensions</code>, lalu refresh. Jangan klik Remove.`);
  if(!site) return kosong('Tambah web dulu di ⚙ Pengaturan web');
  const k = site.id + '|' + SLD.mode;
  if(SLD.kunci === k) return;
  isi.innerHTML = '';   // lepas panel lama dulu (id panelnya sama)
  if(!SLD.panel.has(k)) SLD.panel.set(k, window.csSaldoMount({
    nama: site.nama, fetch: fetchWeb(site),
    location: {origin: site.origin, hostname: new URL(site.origin).hostname, pathname: SLD.mode === 'add' ? '/admin_deposit' : '/admin_withdrawal', search: '',
      get href(){ return site.origin; }, set href(u){ window.open(new URL(u, site.origin).href, '_blank'); }}
  }));
  isi.appendChild(SLD.panel.get(k)); SLD.kunci = k;
}
function sldGanti(ubah){
  if(sldJalan()) return toast('Saldo masih diproses, tunggu selesai dulu');
  Object.assign(SLD, ubah); sldPasang();
  const t = $('#sl-cs .ta'); if(t) t.focus();
}
$('#sl-webs').addEventListener('click', e => { const b = e.target.closest('[data-slweb]'); if(b) sldGanti({id: b.dataset.slweb}); });
$('#sl-mode').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if(b) sldGanti({mode: b.dataset.v}); });
window.addEventListener('beforeunload', e => { if(sldJalan()){ e.preventDefault(); e.returnValue = ''; } });

function bukaView(v){
  root.querySelectorAll('.tab').forEach(t => t.classList.toggle('act', t.dataset.view === v));
  $('#c-view-wd').hidden = v !== 'wd';
  $('#c-view-rek').hidden = v !== 'rek';
  $('#c-view-saldo').hidden = v !== 'saldo';
  if(v === 'saldo') sldPasang();
  if(v === 'rek'){ renderRek(); csPasang(CSW.id).then(fokusCari, () => {}); }
}
root.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => bukaView(t.dataset.view)));

// ==========================================================
// MULAI: cek ekstensi -> login -> daftar web -> auto refresh
// ==========================================================
function pill(t, cls){ const p = $('#ext-pill'); p.textContent = t; p.className = 'ver ' + (cls || ''); }
async function masukApp(){
  $('#gate').hidden = true; $('#app').hidden = false;
  CFG = await kirimExt({op:'cfg'});
  setSites(CFG.webs);
  renderWebs(); isiForm('');
  cadangkan(); tawarPulihkan();
  if(!SITES.length) $('#c-set').open = true;
  render(); renderRun();
  mulai();
}
async function mulaiWeb(){
  let v;
  try{ v = await kirimExt({op:'ping'}); }
  catch(e){ pill('ekstensi belum ada', 'bad'); $('#no-ext').hidden = false; return; }
  $('#v-ext').textContent = VERSI_EXT = v.versi;
  if(lebihBaru(VERSI_EXT_MIN, v.versi)){
    pill('ekstensi v' + v.versi + ' — update', 'bad');
    $('#no-ext').hidden = false;
    $('#no-ext-info').innerHTML = `Ekstensi di profile ini masih <b>v${esc(v.versi)}</b>, web butuh <b>v${esc(VERSI_EXT_MIN)}</b>. Download ulang ZIP, timpa folder <code>ext</code>, lalu klik ⟳ di <code>chrome://extensions</code>.`;
    return;
  }
  pill('Jembatan v' + v.versi);
  if(v.auth) return masukApp();
  $('#gate').hidden = false;
  setTimeout(() => $('#gate-form').elements.uid.focus(), 30);
}
$('#gate-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, err = $('#gate-err');
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('wdc-v1|' + f.elements.uid.value.trim().toUpperCase() + '|' + f.elements.pw.value));
  const h = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  try{ await kirimExt({op:'login', h}); }
  catch(x){ err.textContent = /salah/.test(x.message) ? 'ID atau password salah' : x.message; f.elements.pw.value = ''; return; }
  f.elements.pw.value = ''; err.textContent = '';
  masukApp().catch(x => toast(x.message));
});
$('#c-logout').addEventListener('click', async () => {
  if(sldJalan()) return toast('Saldo masih diproses, tunggu selesai dulu');
  if(!window.confirm('Logout dari WD Checker?')) return;
  matikan(); await kirimExt({op:'logout'}).catch(() => {});
  location.reload();
});
// ---------- urutin kolom tabel di popup Detail (klik judul kolom: terbesar -> terkecil -> terkecil -> terbesar) ----------
const URUT = {};   // id tabel -> {c: index kolom, d: 1 / -1}
function angkaSel(t){
  t = String(t).split('\n')[0].replace(/^[≈+\s]+/, '').replace(/^Rp\s*/i, '').replace(/%$/, '').trim();
  if(!/^-?[\d.,]+$/.test(t)) return null;
  if(/,/.test(t) && /\./.test(t)) t = t.replace(/,/g, '');
  else if(/\.\d{3}(\.|$)/.test(t)) t = t.replace(/\./g, '');
  else t = t.replace(/,/g, '');
  const n = parseFloat(t); return isNaN(n) ? null : n;
}
const bandingSel = (a, b) => a.n != null && b.n != null ? a.n - b.n : a.t.localeCompare(b.t);
function urutTabel(box){
  box.querySelectorAll('table[data-urut-id]').forEach(tb => {
    const id = tb.dataset.urutId, u = URUT[id];
    tb.querySelectorAll('thead th').forEach((th, i) => { if(!th.textContent.trim()) return; th.dataset.urut = id + '|' + i; th.style.cursor = 'pointer'; th.title = 'Klik buat urutin'; th.dataset.arah = u && u.c === i ? (u.d > 0 ? '▲' : '▼') : '↕'; });
    if(!u || tb.dataset.sudah) return;
    const body = tb.tBodies[0]; if(!body) return;
    const rows = [...body.rows].filter(r => !r.classList.contains('tot') && r.cells.length > u.c), tetap = [...body.rows].filter(r => !rows.includes(r));
    rows.sort((a, b) => {
      const ta = a.cells[u.c].innerText || a.cells[u.c].textContent, tbb = b.cells[u.c].innerText || b.cells[u.c].textContent;
      return bandingSel({t:ta, n:angkaSel(ta)}, {t:tbb, n:angkaSel(tbb)}) * u.d;
    });
    rows.concat(tetap).forEach(r => body.appendChild(r));
  });
}
function urutKlik(th){
  const [id, c] = th.dataset.urut.split('|'), u = URUT[id];
  URUT[id] = u && u.c === +c ? (u.d < 0 ? {c:+c, d:1} : null) : {c:+c, d:-1};
  if(!URUT[id]) delete URUT[id];
  const key = [...OPEN][0];
  if(id === 'tik' && key){
    const s = toState(key), semua = toHal(s) > 1;
    if(semua && s.st === 'ok'){
      if(URUT.tik){ if(s.all && s.all.st === 'ok') s.page = 1; toSemua(key); }
      else { s.page = 1; toLoad(key); return; }   // urutan dimatiin -> balik ke halaman 1 BO
    }
  }
  render();
}
// popup: Esc = tutup
document.addEventListener('keydown', e => { if(e.key === 'Escape' && OPEN.size){ OPEN.clear(); render(); } });
// kolom tabel utama
root.querySelectorAll('th[data-msort]').forEach(th => th.addEventListener('click', () => {
  const k = th.dataset.msort, m = cfg.msort || {k:'waktu', d:-1};
  cfg.msort = m.k === k ? {k, d: -m.d} : {k, d: -1};
  saveCfg(); page = 1; render();
}));
window.onAuthHabis = () => { if($('#app').hidden) return; matikan(); $('#app').hidden = true; $('#gate').hidden = false; $('#gate-err').textContent = 'Login habis, login lagi'; };
mulaiWeb();
