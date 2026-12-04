// node tests/ics.test.mjs
import * as I from '../js/ics.js';
let pass = 0, fail = 0;
const ok = (name, c, x = '') => { if (c) pass++; else { fail++; console.log('FAIL', name, x); } };

ok('escape text', I.escText('a,b;c\\d\ne') === 'a\\,b\\;c\\\\d\\ne', I.escText('a,b;c\\d\ne'));
ok('short line not folded', I.fold('SUMMARY:x') === 'SUMMARY:x');
const long = 'SUMMARY:' + 'é'.repeat(60);
const f = I.fold(long);
ok('folded lines are at most 75 octets', f.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75), f);
ok('folding keeps the text', f.replace(/\r\n /g, '') === long);
ok('trigger day before at 9am', I.trigger(1) === '-PT15H');
ok('trigger 3 days before', I.trigger(3) === '-P2DT15H');
ok('trigger on the day', I.trigger(0) === 'PT9H');
ok('monthly rule', I.rrule(1) === 'FREQ=MONTHLY');
ok('quarterly rule', I.rrule(3) === 'FREQ=MONTHLY;INTERVAL=3');
ok('yearly rule', I.rrule(12) === 'FREQ=YEARLY');
ok('one-off has no rule', I.rrule(0) === '');

const now = new Date(Date.UTC(2026, 11, 4, 8, 0, 0));
const out = I.build([
  { key: 'bill:b1', date: '2026-12-20', title: 'DEWA bill, due', every: 1 },
  { key: 'bill:b1', date: '2026-12-20', title: 'duplicate key ignored' },
  { key: 'veh:v1:ins', date: '2027-01-31', title: 'Car insurance renews', note: 'Policy 123' },
  { key: 'bad', date: '31/01/2027', title: 'bad date skipped' },
], { remind: [1, 7], now });
ok('CRLF line endings', out.includes('\r\n') && !/[^\r]\n/.test(out));
ok('two events', (out.match(/BEGIN:VEVENT/g) || []).length === 2, out);
ok('all-day start and end', out.includes('DTSTART;VALUE=DATE:20261220') && out.includes('DTEND;VALUE=DATE:20261221'));
ok('month end rolls over', out.includes('DTEND;VALUE=DATE:20270201'));
ok('stable UID', out.includes('UID:bill:b1@myfin'));
ok('repeat rule on the bill', out.includes('RRULE:FREQ=MONTHLY'));
ok('two alarms per event', (out.match(/BEGIN:VALARM/g) || []).length === 4);
ok('commas escaped in summary', out.includes('SUMMARY:DEWA bill\\, due'));
ok('stamp is UTC', out.includes('DTSTAMP:20261204T080000Z'));
ok('calendar wrapper', out.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0') && out.endsWith('END:VCALENDAR\r\n'));
console.log(`${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
