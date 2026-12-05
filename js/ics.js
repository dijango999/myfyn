// Builds an iCalendar (.ics) file of MyFin's due dates, so reminders work when the app is closed: the phone's own
// Calendar app raises them. Pure functions, no DOM, so they can be tested in Node. RFC 5545.

const pad = (n) => String(n).padStart(2, '0');
const day = (iso) => iso.replace(/-/g, '');
const nextDay = (iso) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
export const stampUTC = (d = new Date()) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

/** Escapes a TEXT value (RFC 5545 §3.3.11). */
export const escText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds a content line to at most 75 octets, continuation lines start with a space. Never splits a UTF-8 character. */
export function fold(line) {
  const enc = new TextEncoder(); if (enc.encode(line).length <= 75) return line;
  const out = []; let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > limit) { out.push(cur); cur = ''; bytes = 0; limit = 74; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/** Alarm trigger for an all-day event: `daysBefore` days earlier at 09:00 local time. */
export function trigger(daysBefore) {
  const n = Math.max(0, Math.floor(daysBefore || 0));
  return n === 0 ? 'PT9H' : n === 1 ? '-PT15H' : `-P${n - 1}DT15H`;
}

/** RRULE for a repeat every `months` months (0 or empty = one-off). */
export function rrule(months) {
  const m = Number(months) || 0; if (m <= 0) return '';
  return m % 12 === 0 ? `FREQ=YEARLY${m > 12 ? `;INTERVAL=${m / 12}` : ''}` : `FREQ=MONTHLY${m > 1 ? `;INTERVAL=${m}` : ''}`;
}

/**
 * items: [{ key, date:'YYYY-MM-DD', title, note?, every?: months }]
 * opts: { remind: [days before, ...], name, now: Date }
 * The UID is derived from the item key, so importing a newer file updates events instead of adding copies
 * (in calendar apps that honour UIDs).
 */
export function build(items, { remind = [1], name = 'MyFin reminders', now = new Date() } = {}) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MyFin//Reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escText(name)}`];
  const st = stampUTC(now), seen = new Set();
  for (const it of items) {
    if (!it || !/^\d{4}-\d{2}-\d{2}$/.test(it.date || '') || !it.title) continue;
    const uid = `${String(it.key || it.title).replace(/[^A-Za-z0-9._:-]/g, '-')}@myfin`;
    if (seen.has(uid)) continue; seen.add(uid);
    L.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${st}`, `DTSTART;VALUE=DATE:${day(it.date)}`, `DTEND;VALUE=DATE:${day(nextDay(it.date))}`, `SUMMARY:${escText(it.title)}`, 'TRANSP:TRANSPARENT');
    if (it.note) L.push(`DESCRIPTION:${escText(it.note)}`);
    const r = rrule(it.every); if (r) L.push(`RRULE:${r}`);
    for (const d of [...new Set([...remind, ...(it.remind > 0 && it.remind <= 120 ? [it.remind] : [])])].sort((a, b) => b - a)) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escText(it.title)}`, `TRIGGER:${trigger(d)}`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
