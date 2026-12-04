// Shared helpers for the life-area screens (bills, property, vehicles, education, claims, Zakat).
import * as M from './money.js';
import * as L from './ledger.js';
import * as V from './store.js';

export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function addMonths(iso, n) {
  const d = new Date(`${iso}T12:00:00`), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return ymd(d);
}
export const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const COUNTRY_OPTS = [['AE', 'UAE'], ['IN', 'India'], ['OT', 'Other']];
export const CUR_OPTS = M.CURRENCY_CODES.map((c) => [c, c]);
export const today = () => M.todayISO();
export const daysTo = (iso) => L.daysBetween(today(), iso);
export const when = (iso) => {
  if (!iso) return '';
  const n = daysTo(iso);
  if (n === 0) return 'Today'; if (n === 1) return 'Tomorrow'; if (n === -1) return 'Yesterday';
  const d = new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: n > 300 || n < -300 ? 'numeric' : undefined });
  return n < 0 ? `${d} · ${-n} days overdue` : n <= 45 ? `${d} · in ${n} days` : d;
};
export const tone = (iso) => { const n = daysTo(iso); return n < 0 ? 'bad' : n <= 7 ? 'warn' : ''; };
export const sum = (a) => a.reduce((s, x) => s + x, 0);

// Lists you can add to: every choice list in a form gets "+ Add your own…", except ones MyFin's sums depend on
// (accounts, currencies, countries, how often, status, links). Your additions are kept in the vault's settings.
const FIXED = /^(acct|account|bank|depAcct|proceeds|from|to|link|attach|status|cycle|rentEvery|every|country|cur|gcur|currency|kind|type2)$/;
const optKey = (f) => `${f.k}:${f.label}`;
export const customOpts = (f) => { try { return (V.settings().customOpts || {})[optKey(f)] || []; } catch { return []; } };
export async function addCustomOpt(f, name) {
  const all = { ...(V.settings().customOpts || {}) }, list = all[optKey(f)] || [];
  if (!list.includes(name)) { all[optKey(f)] = [...list, name]; await V.setSetting('customOpts', all); }
}
const addable = (f) => f.t === 'sel' && !f.fixed && !FIXED.test(f.k);

/** Builds the form-in-a-sheet used by every life area. */
export function makeKit({ openSheet, closeSheet, esc }) {
  function form({ title, lead, fields, values = {}, onSave, onDelete, saveText = 'Save', after }) {
    const curOf = (root, f) => root.querySelector(`#f-${f.cur || 'cur'}`)?.value || values[f.cur || 'cur'] || values.currency || 'AED';
    const row = (f) => {
      const id = `f-${f.k}`, v = values[f.k];
      if (f.t === 'chk') return `<label class="check"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}> <span>${esc(f.label)}</span></label>`;
      const hint = f.hint ? `<span class="hint">${esc(f.hint)}</span>` : '';
      let inp;
      if (f.t === 'sel') {
        const opts = [...f.opts, ...(addable(f) ? customOpts(f).filter((c) => !f.opts.some(([o]) => o === c)).map((c) => [c, c]) : [])];
        if (v != null && v !== '' && !opts.some(([o]) => String(o) === String(v))) opts.push([v, String(v)]);   // a value saved earlier that is no longer listed
        inp = `<select id="${id}">${opts.map(([o, l]) => `<option value="${esc(o)}" ${String(o) === String(v ?? f.def ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}${addable(f) ? '<option value="__add">+ Add your own…</option>' : ''}</select>${addable(f) ? `<input id="${id}-new" class="add-own" autocomplete="off" placeholder="Type a new ${esc(f.label.toLowerCase())}" hidden>` : ''}`;
      }
      else if (f.t === 'money') inp = `<input id="${id}" inputmode="decimal" autocomplete="off" value="${v != null ? esc(M.toInput(v, values[f.cur || 'cur'] || values.currency || 'AED')) : ''}">`;
      else if (f.t === 'num') inp = `<input id="${id}" inputmode="decimal" autocomplete="off" value="${v ?? f.def ?? ''}">`;
      else if (f.t === 'date') inp = `<input id="${id}" type="date" value="${esc(v ?? f.def ?? '')}">`;
      else inp = `<input id="${id}" autocomplete="off" value="${esc(v ?? f.def ?? '')}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ''}>`;
      return `<div class="field"><label for="${id}">${esc(f.label)}</label>${inp}${hint}</div>`;
    };
    openSheet(`<h2>${esc(title)}</h2>${lead ? `<p class="lead">${esc(lead)}</p>` : ''}${fields.map(row).join('')}<p class="err" id="ferr"></p>
      <div class="btn-row"><button class="btn primary wide" id="fok">${esc(saveText)}</button>${onDelete ? '<button class="btn danger wide" id="fdel">Delete</button>' : ''}<button class="btn wide" id="fx">Cancel</button></div>`, (b) => {
      b.querySelector('#fx').addEventListener('click', closeSheet);
      for (const f of fields.filter(addable)) {
        const sel = b.querySelector(`#f-${f.k}`), add = b.querySelector(`#f-${f.k}-new`);
        sel?.addEventListener('change', () => { add.hidden = sel.value !== '__add'; if (!add.hidden) add.focus(); });
      }
      after?.(b);
      b.querySelector('#fdel')?.addEventListener('click', async () => { try { await onDelete(); closeSheet(); } catch (e) { b.querySelector('#ferr').textContent = e.message; } });
      b.querySelector('#fok').addEventListener('click', async () => {
        const out = {}, err = (m) => { b.querySelector('#ferr').textContent = m; };
        for (const f of fields) {
          const el = b.querySelector(`#f-${f.k}`); if (!el) continue;
          let v;
          if (f.t === 'chk') v = el.checked;
          else if (f.t === 'money') { const raw = el.value.trim(); if (!raw) v = null; else { v = M.toMinor(raw, curOf(b, f)); if (Number.isNaN(v)) return err(`Check “${f.label}”.`); } }
          else if (f.t === 'num') { const raw = el.value.trim(); v = raw === '' ? null : Number(raw.replace(/,/g, '')); if (v != null && !Number.isFinite(v)) return err(`Check “${f.label}”.`); }
          else v = el.value.trim();
          if (v === '__add') { v = b.querySelector(`#f-${f.k}-new`).value.trim(); if (!v) return err(`Type the new ${f.label.toLowerCase()}, or pick one from the list.`); try { await addCustomOpt(f, v); } catch {} }
          if (f.req && (v === '' || v == null)) return err(`Fill in “${f.label}”.`);
          out[f.k] = v;
        }
        b.querySelector('#fok').disabled = true;
        try { await onSave(out); closeSheet(); } catch (e) { err(e.message); b.querySelector('#fok').disabled = false; }
      });
    });
  }
  return { form };
}
