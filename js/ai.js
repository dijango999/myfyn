// Ask Gemini: a chat panel (button at the bottom right) that answers questions about your money with Google's Gemini.
// It uses your own Gemini API key, read from a file in OneDrive › Apps › MyFyn whose name mentions "Gemini" (or
// pasted once; kept in the encrypted vault). Nothing is sent until you ask a question. With "Include my numbers" on,
// each question goes with a summary: account balances, this and last month's spending by category, bills, budgets
// and the latest transactions. The conversation stays in memory and is gone when MyFin locks or reloads.
import * as D from './drive.js';
import * as L from './ledger.js';
import * as M from './money.js';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const KEY_RE = /AIza[\w-]{35}/;
const FALLBACK_MODEL = 'gemini-2.5-flash';

/** Gemini key from a OneDrive file whose name mentions "gemini". Returns { key, file } or null. */
export async function keyFromDrive() {
  const files = await D.list('');
  for (const f of files.filter((x) => /gemini/i.test(x.name) && x.size < 200000)) {
    const r = await D.readText(f.name).catch(() => null), m = r?.text.match(KEY_RE);
    if (m) return { key: m[0], file: f.name };
  }
  return null;
}

/** Newest general "flash" model this key can use (falls back to a known name). */
let modelCache = null;
export async function pickModel(key) {
  if (modelCache) return modelCache;
  try {
    const r = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
    if (r.ok) {
      const ok = ((await r.json()).models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map((m) => m.name.replace(/^models\//, '')).filter((n) => /^gemini-[\d.]+-flash$/.test(n) || /^gemini-flash-latest$/.test(n));
      const ver = (n) => parseFloat((n.match(/gemini-([\d.]+)/) || [])[1] || '0');
      ok.sort((a, b) => ver(b) - ver(a));
      modelCache = ok.find((n) => n !== 'gemini-flash-latest') || ok[0] || FALLBACK_MODEL;
      return modelCache;
    }
  } catch {}
  return FALLBACK_MODEL;
}

async function generate(key, body) {
  const model = await pickModel(key);
  let r;
  try { r = await fetch(`${API}/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }); }
  catch { throw new Error('No internet connection.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error?.message || `Gemini said ${r.status}.`;
    if (r.status === 400 && /api key/i.test(msg)) throw new Error('Gemini did not accept the API key. Check the key in your OneDrive file.');
    if (r.status === 429) throw new Error('Gemini is busy or the free limit is used up for now. Try again in a minute.');
    throw new Error(msg);
  }
  const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
  if (!text) throw new Error(j.candidates?.[0]?.finishReason === 'SAFETY' ? 'Gemini would not answer that.' : 'Gemini sent an empty answer. Try again.');
  return text;
}

/** One answer for a conversation [{role:'user'|'model', text}]. */
export async function ask(key, history, system) {
  return generate(key, { systemInstruction: { parts: [{ text: system }] }, contents: history.map((m) => ({ role: m.role, parts: [{ text: m.text }] })), generationConfig: { temperature: 0.4, maxOutputTokens: 1500 } });
}

/** The Gemini key: saved in the vault, or read from the OneDrive file (and then saved). */
export async function apiKey(V) {
  let k = V.settings().geminiKey || null;
  if (!k) { const f = await keyFromDrive().catch(() => null); if (f) { await V.setSetting('geminiKey', f.key); await V.setSetting('geminiKeyFile', f.file); k = f.key; } }
  return k;
}

/**
 * Reads a bill or receipt: a photo/scan ({ data: base64, mime }) or pasted text ({ text }).
 * cats = expense category names. Returns { merchant, amount (number), currency, date (YYYY-MM-DD), category, notes }.
 */
export async function readBill(key, src, cats = []) {
  const ask = `Read this bill, receipt or invoice and return JSON with exactly these keys:
merchant (shop or company name), amount (the final total actually paid or due, a number without currency, never a subtotal or VAT line),
currency (ISO code like AED, INR, USD; "Dhs" or "د.إ" = AED, "Rs" or "₹" = INR), date (YYYY-MM-DD, the purchase or bill date),
category (one of: ${cats.join(', ') || 'Other'}), notes (max 8 words, e.g. what was bought or the billing period).
Use null for anything you cannot see. Today is ${M.todayISO()}.`;
  const part = src.text ? { text: `BILL TEXT:\n${String(src.text).slice(0, 20000)}` } : { inline_data: { mime_type: src.mime, data: src.data } };
  const out = await generate(key, { contents: [{ role: 'user', parts: [part, { text: ask }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 600 } });
  let j; try { j = JSON.parse(out.replace(/^```(?:json)?|```$/g, '').trim()); } catch { throw new Error('Gemini could not read that bill. Try a clearer photo.'); }
  if (Array.isArray(j)) j = j[0] || {};
  const amount = typeof j.amount === 'number' ? j.amount : parseFloat(String(j.amount ?? '').replace(/[^\d.]/g, ''));
  return { merchant: j.merchant || '', amount: Number.isFinite(amount) && amount > 0 ? amount : null, currency: /^[A-Z]{3}$/.test(j.currency || '') ? j.currency : null, date: /^\d{4}-\d{2}-\d{2}$/.test(j.date || '') ? j.date : null, category: j.category || '', notes: j.notes || '' };
}

/** Statement text (account numbers already hidden) → CSV "Date,Description,Debit,Credit,Balance" with ISO dates. */
export async function readStatement(key, text) {
  const ask = `This is the text of a bank or credit card statement. List every transaction as CSV with exactly this header:
Date,Description,Debit,Credit,Balance
Date as YYYY-MM-DD. Debit = money out (or spent on the card), Credit = money in (or a card payment/refund), both positive numbers without
currency or thousands separators; leave the other one empty. Balance only if the statement shows a running balance. Skip opening/closing
balance and total lines. Quote descriptions that contain commas. Output only the CSV.`;
  const out = await generate(key, { contents: [{ role: 'user', parts: [{ text: `STATEMENT TEXT:\n${String(text).slice(0, 60000)}` }, { text: ask }] }], generationConfig: { temperature: 0, maxOutputTokens: 8000 } });
  const csv = out.replace(/^```(?:csv)?\s*|```\s*$/g, '').trim();
  if (!/^Date,Description,Debit,Credit,Balance/i.test(csv)) throw new Error('Gemini could not read that statement.');
  return csv;
}

/**
 * Reads a vehicle registration card (UAE Mulkiya, Indian RC or similar): one or more photos/PDFs (front and back).
 * Returns { make, model, year, reg, vin, regExp, insuranceExp, fuel, country, name } with null for what is not on the card.
 */
export async function readVehicle(key, parts) {
  const ask = `These are photos of a vehicle registration card (for example a UAE Mulkiya, front and back, or an Indian RC).
Return JSON with exactly these keys:
make (manufacturer, e.g. Toyota), model (e.g. Land Cruiser), year (model year, a number),
reg (the plate / registration number as written, including emirate or state and code, e.g. "Dubai A 12345" or "KL 07 AB 1234"),
vin (chassis number), regExp (registration expiry, YYYY-MM-DD), insuranceExp (insurance expiry, YYYY-MM-DD),
fuel (one of petrol, diesel, hybrid, ev, other), country (AE or IN or other ISO code of the issuing country),
regDate (first registration date, YYYY-MM-DD).
Dates on UAE cards are day/month/year. Use null for anything you cannot see. Today is ${M.todayISO()}.`;
  const list = parts.map((p) => ({ inline_data: { mime_type: p.mime, data: p.data } }));
  const out = await generate(key, { contents: [{ role: 'user', parts: [...list, { text: ask }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 600 } });
  let j; try { j = JSON.parse(out.replace(/^```(?:json)?|```$/g, '').trim()); } catch { throw new Error('Gemini could not read that card. Try a clearer photo.'); }
  if (Array.isArray(j)) j = j[0] || {};
  const d = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(x || '') ? x : null), t = (x) => (x == null ? null : String(x).trim() || null);
  const year = parseInt(j.year, 10);
  const r = { make: t(j.make), model: t(j.model), year: year > 1950 && year < 2100 ? year : null, reg: t(j.reg), vin: t(j.vin), regExp: d(j.regExp), insuranceExp: d(j.insuranceExp),
    fuel: ['petrol', 'diesel', 'hybrid', 'ev', 'other'].includes(j.fuel) ? j.fuel : null, country: /^[A-Z]{2}$/.test(j.country || '') ? j.country : null, regDate: d(j.regDate) };
  r.name = [r.make, r.model].filter(Boolean).join(' ') || null;
  return r;
}

/** A File (photo, scan, PDF) as { data, mime }. Large photos are shrunk to 1600 px JPEG first. */
export async function fileToPart(file) {
  if (file.size > 15e6) throw new Error('That file is over 15 MB. Use a smaller scan or photo.');
  const b64 = (buf) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  if (file.type.startsWith('image/') && file.size > 700e3 && typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
      if (blob) return { data: b64(await blob.arrayBuffer()), mime: 'image/jpeg' };
    } catch {}
  }
  const mime = file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'image/jpeg');
  if (!/^image\/|^application\/pdf$/.test(mime)) throw new Error('Use a photo (JPEG, PNG, HEIC) or a PDF.');
  return { data: b64(await file.arrayBuffer()), mime };
}

/** A plain-text summary of the vault for Gemini (amounts in their own currency; reporting totals in D.rep). */
export function summary(V, Dd, catName) {
  const f = (v, c) => M.fmt(v, c), today = M.todayISO(), month = today.slice(0, 7);
  const prev = (() => { const d = new Date(`${month}-01T12:00:00`); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
  const out = [`Today: ${today}. Main currency: ${Dd.rep}. Second currency: ${Dd.sec}.`, '', 'ACCOUNTS (current balance):'];
  for (const [id, a] of Object.entries(Dd.acc)) if (!a.archived) out.push(`- ${a.name} (${a.type}, ${a.country || ''}, ${a.currency}): ${f(Dd.bal[id] || 0, a.currency)}`);
  for (const [label, key] of [['THIS MONTH', month], ['LAST MONTH', prev]]) {
    const s = L.summarise(Dd.tx, { reporting: Dd.rep, latest: Dd.rates, catName: catName(Dd), filter: (t) => M.monthKey(t.date) === key });
    out.push('', `${label} (${key}, in ${Dd.rep}): income ${f(s.income, Dd.rep)}, spending ${f(s.expense, Dd.rep)}`);
    for (const [c, v] of Object.entries(s.byCat).sort((a, b) => b[1] - a[1]).slice(0, 15)) out.push(`- ${c}: ${f(v, Dd.rep)}`);
  }
  const life = Object.values(V.records('life') || {});
  const bills = life.filter((b) => b.kind === 'bill' && b.status !== 'cancelled');
  if (bills.length) { out.push('', 'BILLS & SUBSCRIPTIONS:'); for (const b of bills) out.push(`- ${b.nick || b.provider}: ${b.amount ? f(b.amount, b.cur) : 'amount unknown'}${b.cycle ? `, every ${b.cycle} month(s)` : ''}${b.due ? `, next due ${b.due}` : ''}${b.autopay ? ', autopay' : ''}`); }
  const z = life.filter((x) => x.kind === 'zakat').sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (z) out.push('', `LAST ZAKAT: ${z.date} (${z.hijri || ''}), total ${f(z.total || 0, z.rep || Dd.rep)}`);
  const bud = Object.values(V.records('budgets') || {});
  if (bud.length) { out.push('', 'MONTHLY BUDGETS:'); for (const b of bud) out.push(`- ${b.category ? catName(Dd)(b.category) : 'All spending'}: ${f(b.amount, b.currency)}`); }
  const fam = V.records('family')?.cfg;
  if (fam) out.push('', `FAMILY: ${fam.name} runs the India household from the account "${Dd.acc[fam.acct]?.name || ''}"; their spending is tagged by member (Kids, Parents…).`);
  const tx = [...Dd.tx].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 80);
  if (tx.length) {
    out.push('', `LATEST ${tx.length} TRANSACTIONS (date | type | what | category | amount | account${tx.some((t) => t.member) ? ' | for' : ''}):`);
    for (const t of tx) out.push(`- ${t.date} | ${t.type} | ${t.merchant || ''} | ${catName(Dd)(t.category) || ''} | ${f(t.amount, t.currency)} | ${Dd.acc[t.account]?.name || ''}${t.member ? ` | ${t.member}` : ''}`);
  }
  return out.join('\n');
}

const SYSTEM = `You are the assistant inside MyFin, a private family finance app used by a family living in the UAE with a household in Kerala, India.
Answer briefly and plainly, in the language of the question. Use the figures provided when they are given and say when something is not in them; never invent numbers.
Show amounts with their currency (AED, INR…). Do simple arithmetic carefully. You can explain Zakat basics, budgeting and bills, but do not give personalised investment advice; for that, suggest a licensed adviser.
Use short paragraphs or bullet points with "- ". No tables.`;

/** Small safe markdown: **bold**, "- " bullets, paragraphs. */
function md(text, esc) {
  return text.split(/\n{2,}/).map((block) => {
    const lines = block.split('\n');
    const fmt = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<i>$2</i>');
    if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) return `<ul>${lines.map((l) => `<li>${fmt(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''))}</li>`).join('')}</ul>`;
    return `<p>${lines.map(fmt).join('<br>')}</p>`;
  }).join('');
}

export function install({ V, fin, esc, ICON }) {
  const $ = (s) => document.querySelector(s);
  document.body.insertAdjacentHTML('beforeend', `<button class="ai-fab" id="aiFab" hidden aria-label="Ask Gemini"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2c-5.1 0-9.2 3.5-9.2 7.9 0 2.4 1.2 4.5 3.1 6l-.8 3.4 3.9-2c.97.3 1.97.45 3 .45 5.1 0 9.2-3.5 9.2-7.9S17.1 3.2 12 3.2z"/><circle cx="8" cy="11.1" r="1.25" class="d"/><circle cx="12" cy="11.1" r="1.25" class="d"/><circle cx="16" cy="11.1" r="1.25" class="d"/></svg></button>
    <section class="ai-panel" id="aiPanel" hidden role="dialog" aria-label="Ask Gemini"><header><b>Ask Gemini</b><button class="icon-btn" id="aiClose" aria-label="Close">✕</button></header><div class="ai-body" id="aiBody"></div><form class="ai-form" id="aiForm"><textarea id="aiQ" rows="1" placeholder="Ask about your money…" autocomplete="off"></textarea><button class="btn primary" id="aiSend" aria-label="Send">${ICON.chev || '›'}</button></form></section>`);
  const chat = []; let key = null, keyFile = '', busy = false;

  const st = () => V.settings() || {};
  async function loadKey() {
    key = st().geminiKey || null; keyFile = st().geminiKeyFile || '';
    try { const f = await keyFromDrive(); if (f) { key = f.key; keyFile = f.file; if (f.key !== st().geminiKey || f.file !== st().geminiKeyFile) { await V.setSetting('geminiKey', f.key); await V.setSetting('geminiKeyFile', f.file); } } } catch {}
    return key;
  }
  const share = () => st().aiShare !== false;

  function render() {
    const b = $('#aiBody');
    if (!key) {
      b.innerHTML = `<div class="ai-msg sys"><p><b>Connect Gemini once</b></p><ol class="howto"><li>Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> with your Google account and tap <b>Create API key</b>.</li><li>Save the key in a text file named <b>MyFin Gemini API Key</b> in OneDrive › Apps › MyFyn (next to your Google Client ID file).</li><li>Come back here and tap <b>Check again</b>.</li></ol>
        <div class="field"><label for="aiKey">Or paste the key here</label><input id="aiKey" autocomplete="off" spellcheck="false" placeholder="AIza…"></div>
        <div class="btn-row"><button class="btn primary wide" id="aiRetry">Check again</button></div><p class="err" id="aiErr"></p></div>`;
      $('#aiRetry').addEventListener('click', async () => {
        const typed = $('#aiKey').value.trim();
        if (typed) { if (!KEY_RE.test(typed)) { $('#aiErr').textContent = 'That does not look like a Gemini API key (it starts with AIza).'; return; } await V.setSetting('geminiKey', typed.match(KEY_RE)[0]); await V.setSetting('geminiKeyFile', ''); }
        $('#aiErr').textContent = 'Looking…'; await loadKey(); if (!key) $('#aiErr').textContent = 'No key found yet. Check the file name and that it is in Apps › MyFyn.'; else render();
      });
      $('#aiForm').hidden = true; return;
    }
    $('#aiForm').hidden = false;
    const intro = `<div class="ai-msg sys"><p>Ask anything about your money, for example <i>"How much did we spend on groceries this month?"</i>, <i>"What bills are due before the 20th?"</i> or <i>"How much has the India household spent on the kids?"</i></p>
      <label class="ai-share"><input type="checkbox" id="aiShare" ${share() ? 'checked' : ''}> Include my numbers</label>
      <p class="small">${share() ? 'Each question goes to Google Gemini with a summary of your balances, spending, bills, budgets and the latest 80 transactions.' : 'Only your question goes to Google Gemini; it cannot see your accounts.'} With a free API key Google may use what you send to improve its products. Key: ${keyFile ? `from <b>${esc(keyFile)}</b>` : 'saved in MyFin'}.</p></div>`;
    b.innerHTML = intro + chat.map((m) => `<div class="ai-msg ${m.role === 'user' ? 'me' : m.err ? 'err' : 'bot'}">${m.role === 'user' ? `<p>${esc(m.text)}</p>` : m.err ? `<p>${esc(m.text)}</p>` : md(m.text, esc)}</div>`).join('') + (busy ? '<div class="ai-msg bot"><p class="ai-dots"><span></span><span></span><span></span></p></div>' : '');
    $('#aiShare').addEventListener('change', async (e) => { await V.setSetting('aiShare', e.target.checked); render(); });
    b.scrollTop = b.scrollHeight;
  }

  async function open() {
    $('#aiPanel').hidden = false; $('#aiFab').classList.add('on');
    if (!key) { $('#aiBody').innerHTML = '<div class="ai-msg sys"><p>Looking for your Gemini key…</p></div>'; await loadKey(); }
    render(); if (key) $('#aiQ').focus();
  }
  const close = () => { $('#aiPanel').hidden = true; $('#aiFab').classList.remove('on'); };
  $('#aiFab').addEventListener('click', () => ($('#aiPanel').hidden ? open() : close()));
  $('#aiClose').addEventListener('click', close);
  const q = $('#aiQ');
  q.addEventListener('input', () => { q.style.height = 'auto'; q.style.height = `${Math.min(q.scrollHeight, 120)}px`; });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#aiForm').requestSubmit(); } });
  $('#aiForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const text = q.value.trim(); if (!text || busy) return;
    q.value = ''; q.style.height = 'auto'; chat.push({ role: 'user', text }); busy = true; render();
    try {
      let system = SYSTEM;
      if (share()) { await fin.ready(); const Dd = fin.load(); system += `\n\nTHE FAMILY'S CURRENT FIGURES:\n${summary(V, Dd, fin.catName)}`; }
      const answer = await ask(key, chat.filter((m) => !m.err).slice(-12), system);
      chat.push({ role: 'model', text: answer });
    } catch (err) { chat.push({ role: 'model', text: err.message, err: true }); }
    busy = false; render();
  });

  return {
    setVisible(on) { $('#aiFab').hidden = !on; if (!on) { close(); chat.length = 0; key = null; modelCache = null; $('#aiBody').innerHTML = ''; $('#aiQ').value = ''; } },
  };
}
