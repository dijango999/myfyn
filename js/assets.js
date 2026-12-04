// Phase 3 (part 2): property, vehicles, education. Every payment is a normal ledger transaction linked by t.link.
import * as L from './ledger.js';
import * as M from './money.js';
import * as AI from './ai.js';
import { addMonths, uid, COUNTRY_OPTS, CUR_OPTS, today, when, tone, sum } from './lifekit.js';

const PTYPES = [['home', 'Home I own'], ['apartment', 'Apartment I own'], ['rented', 'Home I rent'], ['letout', 'Property I rent out'], ['land', 'Land'], ['construction', 'Under construction']];
const FUELS = [['petrol', 'Petrol'], ['diesel', 'Diesel'], ['hybrid', 'Hybrid'], ['ev', 'Electric'], ['other', 'Other']];
const FEE_TYPES = [['tuition', 'Tuition'], ['transport', 'Transport'], ['books', 'Books'], ['uniform', 'Uniform'], ['activities', 'Activities'], ['exam', 'Exams'], ['other', 'Other']];
const academicYear = () => { const d = new Date(), y = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-${String((y + 1) % 100).padStart(2, '0')}`; };

export function install(K) {
  const { V, show, toast, esc, ICON, ask, form, of, get, put, del, patch, money, toRep, linked, paidOn, payAccts, acctOpts, catId, txRow, bindTx, crumb, fin, linkOpts } = K;
  const S = {}, B = {};
  const catOpts = (D) => Object.entries(D.cats).filter(([, c]) => c.kind === 'expense' && !c.hidden).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, c]) => [id, c.name]);
  const incomeCatOpts = (D) => Object.entries(D.cats).filter(([, c]) => c.kind === 'income' && !c.hidden).map(([id, c]) => [id, c.name]);

  /** Adds an expense or income linked to a record. */
  function txSheet({ title, link, kind = 'expense', defCat, merchant = '', notes = '', extra = [], after }) {
    const D = fin.load(), accts = payAccts(D); if (!accts.length) { toast('Add an account first.'); return; }
    const cats = kind === 'income' ? incomeCatOpts(D) : catOpts(D), def = (Object.entries(D.cats).find(([, c]) => c.name === defCat && c.kind === kind) || [cats[0]?.[0]])[0];
    form({
      title, saveText: 'Save', values: { date: today(), acct: accts[0][0], cat: def, merchant, notes },
      fields: [{ k: 'amount', label: "Amount (in the account's currency)", t: 'num', req: true }, { k: 'date', label: 'Date', t: 'date', req: true }, { k: 'acct', label: kind === 'income' ? 'Received into' : 'Paid from', t: 'sel', opts: acctOpts(D, accts) },
        { k: 'cat', label: 'Category', t: 'sel', opts: cats }, { k: 'merchant', label: kind === 'income' ? 'From' : 'Paid to', t: 'text' }, ...extra, { k: 'notes', label: 'Notes', t: 'text' }],
      onSave: async (o) => {
        const a = D.acc[o.acct], amt = M.toMinor(String(o.amount), a.currency); if (Number.isNaN(amt) || amt <= 0) throw new Error(`Enter the amount in ${a.currency}.`);
        const id = await fin.saveTx({ type: kind, date: o.date, account: o.acct, amount: amt, currency: a.currency, category: o.cat, merchant: o.merchant || undefined, notes: o.notes || undefined, country: a.country, link });
        await after?.(o, id, amt, a);
      },
    });
  }
  const histCard = (D, id, filter = () => true, n = 30) => { const h = linked(D, id).filter(filter).slice(0, n); return `<div class="card list">${h.length ? h.map((t) => txRow(D, t)).join('') : '<p class="small">Nothing recorded yet.</p>'}</div>`; };
  const spent = (D, id, since) => sum(linked(D, id).filter((t) => t.type === 'expense' && (!since || t.date >= since)).map((t) => toRep(D, t.amount, t.currency) || 0));
  const monthsAgo = (n) => addMonths(today(), -n);

  // ================================================================== property
  function propSheet(id) {
    const D = fin.load(), cur = id ? get(id) : null, v = cur || { kind: 'property', ptype: 'home', country: 'AE', cur: D.rep, share: 100 };
    const deps = Object.entries(D.acc).filter(([, a]) => a.type === 'deposit').map(([i, a]) => [i, a.name]);
    form({ title: id ? 'Edit property' : 'New property', values: v,
      fields: [{ k: 'name', label: 'Name', t: 'text', req: true, ph: 'e.g. Marina apartment, Kochi land' }, { k: 'ptype', label: 'Type', t: 'sel', opts: PTYPES }, { k: 'country', label: 'Country', t: 'sel', opts: COUNTRY_OPTS }, { k: 'cur', label: 'Currency', t: 'sel', opts: CUR_OPTS },
        { k: 'share', label: 'Your ownership (%)', t: 'num' }, { k: 'price', label: 'Purchase price', t: 'money' }, { k: 'pdate', label: 'Purchase date', t: 'date' }, { k: 'value', label: 'Estimated value now (your own estimate)', t: 'money', hint: 'Entered by you. MyFin does not look up property values.' }, { k: 'vdate', label: 'Estimate as of', t: 'date' },
        { k: 'rent', label: 'Rent per period (paid or received)', t: 'money' }, { k: 'rentEvery', label: 'Rent period', t: 'sel', opts: [[1, 'Monthly'], [3, 'Quarterly'], [12, 'Yearly']] },
        { k: 'depAcct', label: 'Refundable deposit account', t: 'sel', opts: [['', 'None'], ...deps], hint: 'Add the deposit as a “Refundable deposit” account first, then pick it here. It counts as money owed to you.' },
        { k: 'budget', label: 'Construction budget', t: 'money' }, { k: 'contractor', label: 'Contractor / agent', t: 'text' }, { k: 'docs', label: 'Contract, cheque and document notes', t: 'text', hint: 'Notes only. Attaching files comes later.' }],
      onDelete: id ? async () => { if (!await ask({ title: 'Delete this property?', text: 'Linked payments stay in your transactions.', ok: 'Delete', danger: true })) throw new Error('Not deleted.'); await del(id); show('props'); } : null,
      onSave: async (o) => { if (o.rentEvery != null) o.rentEvery = Number(o.rentEvery); await put(id || uid('p'), { ...(cur || {}), ...v, ...o, kind: 'property' }); show(id ? 'prop' : 'props', id ? { id } : {}); } });
  }
  S.props = async () => {
    await fin.ready(); const D = fin.load(), list = of('property'), owned = list.filter((p) => ['home', 'apartment', 'land', 'construction', 'letout'].includes(p.ptype));
    const total = sum(owned.map((p) => toRep(D, Math.round((p.value || 0) * (p.share ?? 100) / 100), p.cur) || 0));
    return `${crumb('More')}<h1>Property</h1><p class="lead">Homes, rentals, land and construction. Values are your own estimates, shown separately and not added to net worth.</p>
    <div class="tiles"><div class="tile"><small>Estimated value (your share)</small><b>${money(total, D.rep, { short: true })}</b></div><div class="tile"><small>Properties</small><b>${list.length}</b></div></div>
    <div class="btn-row"><button class="btn primary wide" id="add">${ICON.plus} Add property</button></div>
    <div class="card list">${list.map((p) => `<button class="row" data-p="${esc(p.id)}"><span class="ic">⌂</span><span><b>${esc(p.name)}</b><span class="s">${esc(PTYPES.find(([k]) => k === p.ptype)?.[1] || '')} · ${p.country === 'IN' ? 'India' : p.country === 'AE' ? 'UAE' : 'Other'}</span></span><span class="end">${p.value ? money(p.value, p.cur) : ''}</span></button>`).join('') || '<p class="small">No properties yet.</p>'}</div>`;
  };
  B.props = (root) => { root.querySelector('[data-back]').addEventListener('click', () => show('more')); root.querySelector('#add').addEventListener('click', () => propSheet()); root.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => show('prop', { id: b.dataset.p }))); };
  S.prop = async ({ id }) => {
    await fin.ready(); const D = fin.load(), p = get(id); if (!p) return '<p class="pad">That property no longer exists.</p>';
    const tx = linked(D, id), exp = tx.filter((t) => t.type === 'expense'), inc = tx.filter((t) => t.type === 'income');
    const byCat = {}; exp.forEach((t) => { const n = D.cats[t.category]?.name || 'Other'; byCat[n] = (byCat[n] || 0) + (toRep(D, t.amount, t.currency) || 0); });
    const spentRep = sum(Object.values(byCat)), budRep = p.budget ? toRep(D, p.budget, p.cur) : 0, incRep = sum(inc.map((t) => toRep(D, t.amount, t.currency) || 0));
    const bills = of('bill').filter((b) => b.link === id), dep = p.depAcct ? D.acc[p.depAcct] : null;
    const gain = p.price && p.value ? p.value - p.price : null;
    return `${crumb('Property')}<h1>${esc(p.name)}</h1><p class="lead">${esc([PTYPES.find(([k]) => k === p.ptype)?.[1], p.country === 'IN' ? 'India' : p.country === 'AE' ? 'UAE' : '', p.share && p.share !== 100 ? `${p.share}% yours` : ''].filter(Boolean).join(' · '))}</p>
    <div class="hero"><small>Estimated value${p.vdate ? ` · ${esc(p.vdate)}` : ''}</small><span class="big amt">${p.value ? M.fmtHTML(p.value, p.cur) : '—'}</span>${gain != null ? `<span class="pill">${gain >= 0 ? 'Up' : 'Down'} ${esc(M.fmt(Math.abs(gain), p.cur))} on purchase</span>` : ''}</div>
    <div class="acts3"><button class="btn primary" id="exp">Add expense</button><button class="btn" id="rent">${p.ptype === 'rented' ? 'Pay rent' : 'Rent received'}</button><button class="btn" id="edit">Edit</button></div>
    <div class="card">${p.price ? `<div class="kv"><span>Purchase price</span><b>${money(p.price, p.cur)}${p.pdate ? ` · ${esc(p.pdate)}` : ''}</b></div>` : ''}${p.rent ? `<div class="kv"><span>Rent</span><b>${money(p.rent, p.cur)} / ${p.rentEvery === 12 ? 'year' : p.rentEvery === 3 ? 'quarter' : 'month'}</b></div>` : ''}
      ${dep ? `<div class="kv"><span>Refundable deposit</span><b>${money(Math.max(0, D.bal[p.depAcct] || 0), dep.currency)}</b></div><p class="small">Counted as money owed to you in net worth.</p>` : ''}
      <div class="kv"><span>Spent on it (recorded)</span><b>${money(spentRep, D.rep)}</b></div>${incRep ? `<div class="kv"><span>Rent received (recorded)</span><b>${money(incRep, D.rep)}</b></div>` : ''}
      ${p.contractor ? `<div class="kv"><span>Contractor / agent</span><b>${esc(p.contractor)}</b></div>` : ''}${p.docs ? `<p class="small">${esc(p.docs)}</p>` : ''}</div>
    ${p.budget ? `<h2>Construction budget</h2><div class="card"><div class="bud"><div class="r"><b>${money(spentRep, D.rep)} of ${money(budRep, D.rep)}</b><span class="${spentRep > budRep ? 'bad' : 'small'}">${budRep ? Math.round(spentRep / budRep * 100) : 0}%</span></div><span class="track"><i style="width:${Math.min(100, budRep ? spentRep / budRep * 100 : 0)}%"></i></span></div>${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([n, v]) => `<div class="kv"><span>${esc(n)}</span><b>${money(v, D.rep)}</b></div>`).join('')}</div>` : ''}
    ${bills.length ? `<h2>Bills for this property</h2><div class="card list">${bills.map((b) => `<button class="row" data-due="bill" data-id="${esc(b.id)}"><span class="ic ${b.due ? tone(b.due) : ''}">${ICON.history}</span><span><b>${esc(b.nick || b.provider)}</b><span class="s">${esc(when(b.due))}</span></span><span class="end">${b.amount ? money(b.amount, b.cur) : ''}</span></button>`).join('')}</div>` : ''}
    <h2>Payments</h2>${histCard(D, id)}`;
  };
  B.prop = (root, { id }) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('props')); bindTx(root);
    root.querySelectorAll('[data-due]').forEach((b) => b.addEventListener('click', () => show('bill', { id: b.dataset.id })));
    const p = get(id);
    root.querySelector('#edit').addEventListener('click', () => propSheet(id));
    root.querySelector('#exp').addEventListener('click', () => txSheet({ title: 'Property expense', link: id, defCat: p.ptype === 'construction' ? 'Construction' : 'Property', after: () => { toast('Saved'); show('prop', { id }); } }));
    root.querySelector('#rent').addEventListener('click', () => p.ptype === 'rented'
      ? txSheet({ title: 'Pay rent', link: id, defCat: 'Rent', merchant: p.contractor || '', after: () => { toast('Saved'); show('prop', { id }); } })
      : txSheet({ title: 'Rent received', kind: 'income', link: id, defCat: 'Rent received', after: () => { toast('Saved'); show('prop', { id }); } }));
  };

  // ================================================================== vehicles
  function vehSheet(id) {
    const D = fin.load(), cur = id ? get(id) : null, v = cur || { kind: 'vehicle', country: 'AE', cur: D.rep, fuel: 'petrol', status: 'active' };
    const loans = Object.entries(D.acc).filter(([, a]) => a.type === 'loan').map(([i, a]) => [i, a.name]);
    form({ title: id ? 'Edit vehicle' : 'New vehicle', values: v,
      fields: [{ k: 'name', label: 'Name', t: 'text', req: true, ph: 'e.g. Family SUV' }, { k: 'make', label: 'Manufacturer', t: 'text' }, { k: 'model', label: 'Model', t: 'text' }, { k: 'year', label: 'Year', t: 'num' }, { k: 'country', label: 'Country', t: 'sel', opts: COUNTRY_OPTS }, { k: 'cur', label: 'Currency', t: 'sel', opts: CUR_OPTS }, { k: 'fuel', label: 'Fuel', t: 'sel', opts: FUELS },
        { k: 'reg', label: 'Registration number', t: 'text' }, { k: 'vin', label: 'VIN / chassis', t: 'text' }, { k: 'pdate', label: 'Purchase date', t: 'date' }, { k: 'price', label: 'Purchase price', t: 'money' }, { k: 'odo', label: 'Odometer now (km)', t: 'num' },
        { k: 'insuranceExp', label: 'Insurance expires', t: 'date' }, { k: 'regExp', label: 'Registration expires', t: 'date' }, { k: 'warrantyExp', label: 'Warranty ends', t: 'date' }, { k: 'serviceDate', label: 'Next service date', t: 'date' }, { k: 'serviceKm', label: 'Next service at (km)', t: 'num' },
        { k: 'loan', label: 'Loan account', t: 'sel', opts: [['', 'None'], ...loans] }, { k: 'contract', label: 'Service contract / notes', t: 'text' }],
      onDelete: id ? async () => { if (!await ask({ title: 'Delete this vehicle?', text: 'Linked payments stay in your transactions. To keep the history, mark it sold instead.', ok: 'Delete', danger: true })) throw new Error('Not deleted.'); await del(id); show('vehicles'); } : null,
      after: (b) => vehScan(b),
      onSave: async (o) => { await put(id || uid('v'), { ...(cur || {}), ...v, ...o, kind: 'vehicle' }); show(id ? 'vehicle' : 'vehicles', id ? { id } : {}); } });
  }
  /** "Scan registration card" at the top of the vehicle form: Gemini reads the card and fills the fields. */
  function vehScan(b) {
    b.querySelector('h2').insertAdjacentHTML('afterend', `<div class="card scan" id="vscan"><b>Scan the registration card</b><p class="small">Photograph the front and back (or choose photos or a PDF). MyFin fills in the details for you to check.</p>
      <div class="btn-row"><label class="btn wide">Take photo<input type="file" accept="image/*" capture="environment" id="vcam" hidden></label><label class="btn wide">Photos or PDF<input type="file" accept="image/*,application/pdf" multiple id="vup" hidden></label></div><p class="small" id="vmsg" role="status"></p></div>`);
    const msg = (m, bad) => { const el = b.querySelector('#vmsg'); el.textContent = m; el.classList.toggle('err', !!bad); };
    const shots = [];
    const run = async (files) => {
      try {
        const key = await AI.apiKey(V); if (!key) return msg('Add your Gemini key first: save it in OneDrive › Apps › MyFyn as "MyFin Gemini API Key".', true);
        for (const f of files) shots.push(await AI.fileToPart(f));
        msg(`Reading ${shots.length === 1 ? 'the card' : `${shots.length} photos`}…`);
        const r = await AI.readVehicle(key, shots.slice(-4)), set = (k, val) => { const el = b.querySelector(`#f-${k}`); if (el && val != null && val !== '') { el.value = String(val); el.classList.add('filled'); } };
        ['name', 'make', 'model', 'year', 'reg', 'vin', 'regExp', 'insuranceExp', 'fuel', 'country'].forEach((k) => set(k, r[k]));
        if (r.regDate && !b.querySelector('#f-pdate').value) set('pdate', r.regDate);
        const got = ['make', 'model', 'year', 'reg', 'vin', 'regExp', 'insuranceExp'].filter((k) => r[k] != null).length;
        msg(got ? `Filled ${got} details from the card. Check them${shots.length === 1 ? ', and add a photo of the other side if something is missing' : ''}.` : 'Could not read details from that photo. Try a sharper photo in good light.', !got);
      } catch (e) { msg(e.message, true); }
    };
    ['#vcam', '#vup'].forEach((s) => b.querySelector(s).addEventListener('change', (e) => { const fs = [...(e.target.files || [])]; e.target.value = ''; if (fs.length) run(fs); }));
  }
  S.vehicles = async () => {
    await fin.ready(); const D = fin.load(), all = of('vehicle'), act = all.filter((v) => v.status !== 'sold'), sold = all.filter((v) => v.status === 'sold');
    const row = (v) => { const next = [['insuranceExp', 'insurance'], ['regExp', 'registration'], ['warrantyExp', 'warranty'], ['serviceDate', 'service']].filter(([k]) => v[k]).sort((a, b) => (v[a[0]] < v[b[0]] ? -1 : 1))[0]; return `<button class="row" data-v="${esc(v.id)}"><span class="ic ${next && v.status !== 'sold' ? tone(v[next[0]]) : ''}">🚗</span><span><b>${esc(v.name)}</b><span class="s">${esc([v.make, v.model, v.year].filter(Boolean).join(' '))}${v.reg ? ` · ${esc(v.reg)}` : ''}${next && v.status !== 'sold' ? ` · ${next[1]} ${esc(when(v[next[0]]))}` : ''}${v.status === 'sold' ? ' · sold' : ''}</span></span><span class="end">${ICON.chev}</span></button>`; };
    return `${crumb('More')}<h1>Vehicles</h1><p class="lead">Cars and motorcycles in both countries: renewals, fuel, running costs.</p>
    <div class="btn-row"><button class="btn primary wide" id="add">${ICON.plus} Add vehicle</button></div>
    <div class="card list">${act.map(row).join('') || '<p class="small">No vehicles yet.</p>'}</div>${sold.length ? `<h2>Sold</h2><div class="card list">${sold.map(row).join('')}</div>` : ''}`;
  };
  B.vehicles = (root) => { root.querySelector('[data-back]').addEventListener('click', () => show('more')); root.querySelector('#add').addEventListener('click', () => vehSheet()); root.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => show('vehicle', { id: b.dataset.v }))); };
  function economy(D, v) {
    const logs = of('fuel').filter((f) => f.veh === v.id && f.odo != null).sort((a, b) => a.odo - b.odo), fulls = logs.filter((f) => f.full);
    if (fulls.length < 2) return null;
    const first = fulls[0], last = fulls[fulls.length - 1], km = last.odo - first.odo; if (km <= 0) return null;
    const span = logs.filter((f) => f.odo > first.odo && f.odo <= last.odo), litres = sum(span.map((f) => f.litres || 0)); if (litres <= 0) return null;
    const fuelCost = sum(span.map((f) => toRep(D, f.cost || 0, f.cur) || 0));
    const all = sum(linked(D, v.id).filter((t) => t.type === 'expense' && t.date > first.date && t.date <= last.date).map((t) => toRep(D, t.amount, t.currency) || 0));
    return { km, litres, kmpl: km / litres, l100: litres * 100 / km, fuelPerKm: fuelCost / km, runPerKm: Math.max(all, fuelCost) / km };
  }
  S.vehicle = async ({ id }) => {
    await fin.ready(); const D = fin.load(), v = get(id); if (!v) return '<p class="pad">That vehicle no longer exists.</p>';
    const eco = economy(D, v), y = spent(D, id, monthsAgo(12)), total = spent(D, id), fuels = of('fuel').filter((f) => f.veh === id).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 8);
    const dates = [['insuranceExp', 'Insurance'], ['regExp', 'Registration'], ['warrantyExp', 'Warranty ends'], ['serviceDate', 'Service']].filter(([k]) => v[k]);
    const loan = v.loan ? D.acc[v.loan] : null, rate = (x) => M.fmt(Math.round(x), D.rep);
    return `${crumb('Vehicles')}<h1>${esc(v.name)}</h1><p class="lead">${esc([v.make, v.model, v.year, v.reg, v.country === 'IN' ? 'India' : v.country === 'AE' ? 'UAE' : ''].filter(Boolean).join(' · '))}${v.status === 'sold' ? ' · sold' : ''}</p>
    <div class="hero"><small>Running cost, last 12 months</small><span class="big amt">${M.fmtHTML(y, D.rep)}</span><span class="pill">${esc(M.fmt(Math.round(y / 12), D.rep))} per month${v.odo ? ` · ${esc(Number(v.odo).toLocaleString())} km` : ''}</span></div>
    ${v.status === 'sold' ? `<div class="card"><div class="kv"><span>Sold on</span><b>${esc(v.soldDate || '')}</b></div>${v.proceeds ? `<div class="kv"><span>Sale proceeds</span><b>${money(v.proceeds, v.cur)}</b></div>` : ''}</div>` : `<div class="acts3"><button class="btn primary" id="fuel">Add fuel</button><button class="btn" id="exp">Add expense</button><button class="btn" id="edit">Edit</button></div>`}
    ${dates.length && v.status !== 'sold' ? `<h2>Renewals</h2><div class="card list">${dates.map(([k, l]) => `<div class="row"><span class="ic ${tone(v[k])}">${ICON.history}</span><span><b>${l}</b><span class="s">${esc(when(v[k]))}</span></span></div>`).join('')}${v.serviceKm ? `<div class="row"><span class="ic">${ICON.history}</span><span><b>Service at</b><span class="s">${esc(Number(v.serviceKm).toLocaleString())} km</span></span></div>` : ''}</div>` : ''}
    <h2>Costs</h2><div class="card"><div class="kv"><span>All recorded running costs</span><b>${money(total, D.rep)}</b></div>${v.price ? `<div class="kv"><span>Purchase price</span><b>${money(v.price, v.cur)}</b></div><div class="kv"><span>Recorded ownership spend</span><b>${money(total + (toRep(D, v.price, v.cur) || 0), D.rep)}</b></div>` : ''}${loan ? `<div class="kv"><span>Loan left</span><b>${money(Math.max(0, -(D.bal[v.loan] || 0)), loan.currency)}</b></div>` : ''}</div>
    <h2>Fuel economy</h2><div class="card">${eco ? `<div class="kv"><span>Distance / fuel used</span><b>${eco.km.toLocaleString()} km · ${eco.litres.toFixed(1)} L</b></div><div class="kv"><span>km per litre</span><b>${eco.kmpl.toFixed(1)}</b></div><div class="kv"><span>Litres per 100 km</span><b>${eco.l100.toFixed(1)}</b></div><div class="kv"><span>Fuel cost per km</span><b>${rate(eco.fuelPerKm)}</b></div><div class="kv"><span>All running costs per km</span><b>${rate(eco.runPerKm)}</b></div>` : '<p class="small">Needs at least two fill-ups where you tick “full tank”, with the odometer.</p>'}</div>
    ${fuels.length ? `<h2>Fuel log</h2><div class="card list">${fuels.map((f) => `<div class="row"><span class="ic">⛽</span><span><b>${esc(f.date)} · ${f.litres ? `${f.litres} L` : ''}</b><span class="s">${f.odo ? `${esc(Number(f.odo).toLocaleString())} km` : ''}${f.full ? ' · full tank' : ''}</span></span><span class="end">${money(f.cost || 0, f.cur)}</span></div>`).join('')}</div>` : ''}
    <h2>Payments</h2>${histCard(D, id)}
    ${v.status !== 'sold' ? '<div class="btn-row"><button class="btn wide" id="sold">Mark as sold</button></div>' : ''}`;
  };
  B.vehicle = (root, { id }) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('vehicles')); bindTx(root);
    root.querySelector('#edit')?.addEventListener('click', () => vehSheet(id));
    const v = get(id), D = fin.load();
    root.querySelector('#exp')?.addEventListener('click', () => txSheet({ title: 'Vehicle expense', link: id, defCat: 'Vehicle maintenance', after: () => { toast('Saved'); show('vehicle', { id }); } }));
    root.querySelector('#fuel')?.addEventListener('click', () => txSheet({ title: 'Add fuel', link: id, defCat: 'Fuel', merchant: 'Fuel',
      extra: [{ k: 'litres', label: 'Litres', t: 'num', req: true }, { k: 'odo', label: 'Odometer (km)', t: 'num', req: true }, { k: 'full', t: 'chk', label: 'Filled the tank completely' }],
      after: async (o, txId, amt, a) => {
        await put(uid('f'), { kind: 'fuel', veh: id, date: o.date, odo: o.odo, litres: o.litres, cost: amt, cur: a.currency, full: !!o.full, txId });
        if (o.odo > (v.odo || 0)) await patch(id, { odo: o.odo });
        toast('Fuel saved'); show('vehicle', { id });
      } }));
    root.querySelector('#sold')?.addEventListener('click', () => {
      const accts = payAccts(D);
      form({ title: 'Mark as sold', lead: 'It moves to “Sold” with its history kept. Settle any loan with a normal loan payment.', values: { soldDate: today(), cur: v.cur, acct: '' },
        fields: [{ k: 'soldDate', label: 'Sold on', t: 'date', req: true }, { k: 'proceeds', label: 'Sale proceeds', t: 'money' }, { k: 'acct', label: 'Proceeds received into (optional)', t: 'sel', opts: [['', 'Do not record a deposit'], ...acctOpts(D, accts)], hint: 'Recorded as income under “Asset sale”.' }],
        onSave: async (o) => {
          if (o.acct && o.proceeds) { const a = D.acc[o.acct]; if (a.currency !== v.cur) throw new Error(`The account is in ${a.currency}; choose an account in ${v.cur} or record the deposit yourself.`); await fin.saveTx({ type: 'income', date: o.soldDate, account: o.acct, amount: o.proceeds, currency: a.currency, category: await catId('Asset sale', 'income'), merchant: `Sale of ${v.name}`, country: a.country, link: id }); }
          await patch(id, { status: 'sold', soldDate: o.soldDate, proceeds: o.proceeds || null }); toast('Marked as sold'); show('vehicle', { id });
        } });
    });
  };

  // ================================================================== education
  const feeLeft = (D, f) => Math.max(0, (f.amount || 0) - (f.discount || 0) - paidOn(D, f.id, f.cur));
  function childSheet(id) {
    const cur = id ? get(id) : null, v = cur || { kind: 'child', country: 'AE' };
    form({ title: id ? 'Edit child' : 'Add child', values: v,
      fields: [{ k: 'name', label: 'Name', t: 'text', req: true }, { k: 'school', label: 'School', t: 'text' }, { k: 'grade', label: 'Grade / class', t: 'text' }, { k: 'country', label: 'School country', t: 'sel', opts: COUNTRY_OPTS }],
      onDelete: id ? async () => { if (of('fee').some((f) => f.child === id)) throw new Error('Delete this child\'s fees first, or keep the record for history.'); await del(id); show('edu'); } : null,
      onSave: async (o) => { await put(id || uid('k'), { ...(cur || {}), ...v, ...o, kind: 'child' }); show(id ? 'child' : 'edu', id ? { id } : {}); } });
  }
  function feeSheet(childId, id) {
    const D = fin.load(), cur = id ? get(id) : null, c = get(childId), v = cur || { kind: 'fee', child: childId, year: academicYear(), ftype: 'tuition', cur: D.rep, due: today(), every: 0 };
    form({ title: id ? 'Edit fee' : `New fee · ${c.name}`, values: v,
      fields: [{ k: 'ftype', label: 'Type', t: 'sel', opts: FEE_TYPES }, { k: 'year', label: 'Academic year', t: 'text', ph: '2026-27' }, { k: 'term', label: 'Term (optional)', t: 'text', ph: 'Term 1' }, { k: 'cur', label: 'Currency', t: 'sel', opts: CUR_OPTS }, { k: 'amount', label: 'Amount', t: 'money', req: true }, { k: 'discount', label: 'Discount (optional)', t: 'money' }, { k: 'due', label: 'Payment due', t: 'date' },
        { k: 'every', label: 'Repeats', t: 'sel', opts: [[0, 'Does not repeat'], [1, 'Every month'], [3, 'Every 3 months'], [12, 'Every year']], hint: 'When paid in full, the next one is created for you.' }, { k: 'notes', label: 'Notes', t: 'text' }],
      onDelete: id ? async () => { if (linked(D, id).length) throw new Error('Payments are recorded against this fee, so it can\'t be deleted.'); await del(id); show('child', { id: childId }); } : null,
      onSave: async (o) => { o.every = Number(o.every || 0); await put(id || uid('e'), { ...(cur || {}), ...v, ...o, kind: 'fee', child: childId }); show('child', { id: childId }); } });
  }
  function feePaySheet(childId) {
    const D = fin.load(), open = of('fee').filter((f) => f.child === childId && feeLeft(D, f) > 0), accts = payAccts(D);
    if (!open.length) { toast('No fees are outstanding.'); return; } if (!accts.length) { toast('Add an account first.'); return; }
    form({ title: 'Record fee payment', saveText: 'Record', values: { fee: open[0].id, date: today(), acct: accts[0][0], amount: M.toInput(feeLeft(D, open[0]), open[0].cur) },
      fields: [{ k: 'fee', label: 'Which fee', t: 'sel', opts: open.map((f) => [f.id, `${f.ftype}${f.term ? ` · ${f.term}` : ''} · ${f.year} · ${M.fmt(feeLeft(D, f), f.cur)} left`]) }, { k: 'amount', label: "Amount (in the account's currency)", t: 'num', req: true, hint: 'A part payment is fine.' }, { k: 'date', label: 'Paid on', t: 'date', req: true }, { k: 'acct', label: 'Paid from', t: 'sel', opts: acctOpts(D, accts) }, { k: 'receipt', label: 'Receipt number (optional)', t: 'text' }],
      onSave: async (o) => {
        const f = get(o.fee), a = D.acc[o.acct], amt = M.toMinor(String(o.amount), a.currency), c = get(childId); if (Number.isNaN(amt) || amt <= 0) throw new Error(`Enter the amount in ${a.currency}.`);
        await fin.saveTx({ type: 'expense', date: o.date, account: o.acct, amount: amt, currency: a.currency, category: await catId('Education'), merchant: c.school || 'School', notes: `${c.name} · ${f.ftype}${f.term ? ` ${f.term}` : ''}`, reference: o.receipt || undefined, country: a.country, link: o.fee });
        const left = Math.max(0, (f.amount || 0) - (f.discount || 0) - paidOn(fin.load(), o.fee, f.cur));
        if (left === 0 && f.every && f.due && !of('fee').some((x) => x.child === childId && x.ftype === f.ftype && x.due === addMonths(f.due, f.every))) await put(uid('e'), { ...f, id: undefined, due: addMonths(f.due, f.every), term: '', year: f.year });
        toast('Payment recorded'); show('child', { id: childId });
      } });
  }
  S.edu = async () => {
    await fin.ready(); const D = fin.load(), kids = of('child'), fees = of('fee');
    const out = (id) => sum(fees.filter((f) => f.child === id).map((f) => toRep(D, feeLeft(D, f), f.cur) || 0));
    return `${crumb('More')}<h1>Education</h1><p class="lead">Children, schools and fees. Payments are normal expenses, linked to the fee.</p>
    <div class="tiles"><div class="tile"><small>Outstanding</small><b>${money(sum(kids.map((k) => out(k.id))), D.rep, { short: true })}</b></div><div class="tile"><small>Children</small><b>${kids.length}</b></div></div>
    <div class="btn-row"><button class="btn primary wide" id="add">${ICON.plus} Add child</button></div>
    <div class="card list">${kids.map((k) => `<button class="row" data-k="${esc(k.id)}"><span class="ic">🎓</span><span><b>${esc(k.name)}</b><span class="s">${esc([k.school, k.grade].filter(Boolean).join(' · '))}</span></span><span class="end">${out(k.id) ? money(out(k.id), D.rep) : '<span class="small">settled</span>'}</span></button>`).join('') || '<p class="small">No children yet.</p>'}</div>`;
  };
  B.edu = (root) => { root.querySelector('[data-back]').addEventListener('click', () => show('more')); root.querySelector('#add').addEventListener('click', () => childSheet()); root.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => show('child', { id: b.dataset.k }))); };
  S.child = async ({ id }) => {
    await fin.ready(); const D = fin.load(), c = get(id); if (!c) return '<p class="pad">That record no longer exists.</p>';
    const fees = of('fee').filter((f) => f.child === id).sort((a, b) => ((b.year || '') < (a.year || '') ? -1 : (b.year || '') > (a.year || '') ? 1 : (a.due || '') < (b.due || '') ? -1 : 1));
    const out = sum(fees.map((f) => toRep(D, feeLeft(D, f), f.cur) || 0)), years = [...new Set(fees.map((f) => f.year))];
    const status = (f) => { const l = feeLeft(D, f); return l === 0 ? ['ok', 'Paid'] : l < (f.amount || 0) - (f.discount || 0) ? ['warn', `${M.fmt(l, f.cur)} left`] : [f.due ? tone(f.due) : '', f.due ? when(f.due) : 'Unpaid']; };
    return `${crumb('Education')}<h1>${esc(c.name)}</h1><p class="lead">${esc([c.school, c.grade].filter(Boolean).join(' · '))}</p>
    <div class="hero"><small>Outstanding</small><span class="big amt">${M.fmtHTML(out, D.rep)}</span></div>
    <div class="acts3"><button class="btn primary" id="pay">Record payment</button><button class="btn" id="addfee">Add fee</button><button class="btn" id="edit">Edit</button></div>
    ${years.map((y) => { const fs = fees.filter((f) => f.year === y), net = sum(fs.map((f) => toRep(D, (f.amount || 0) - (f.discount || 0), f.cur) || 0)), paid = sum(fs.map((f) => toRep(D, paidOn(D, f.id, f.cur), f.cur) || 0));
      return `<h2 class="gh"><span>${esc(y || 'No year')}</span><span class="small">${esc(M.fmt(net, D.rep))} · paid ${esc(M.fmt(paid, D.rep))}</span></h2><div class="card list">${fs.map((f) => { const [t, s] = status(f); return `<button class="row" data-f="${esc(f.id)}"><span class="ic ${t}">${ICON.history}</span><span><b>${esc(FEE_TYPES.find(([k]) => k === f.ftype)?.[1] || f.ftype)}${f.term ? ` · ${esc(f.term)}` : ''}</b><span class="s">${esc(s)}${f.discount ? ` · discount ${esc(M.fmt(f.discount, f.cur))}` : ''}</span></span><span class="end">${money((f.amount || 0) - (f.discount || 0), f.cur)}</span></button>`; }).join('')}</div>`; }).join('') || '<div class="card"><p class="small">No fees yet. Add tuition, transport, books and other fees to see what is due.</p></div>'}`;
  };
  B.child = (root, { id }) => {
    root.querySelector('[data-back]').addEventListener('click', () => show('edu'));
    root.querySelector('#edit').addEventListener('click', () => childSheet(id)); root.querySelector('#addfee').addEventListener('click', () => feeSheet(id));
    root.querySelector('#pay').addEventListener('click', () => feePaySheet(id));
    root.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => feeSheet(id, b.dataset.f)));
  };

  return { screens: { ...S, ...Object.fromEntries([]) }, binds: B, S };
}
