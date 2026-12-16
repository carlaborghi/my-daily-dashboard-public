// Semanas anteriores y futuras: validación de la semana, armado, y mails por fecha de Gmail e iCloud (sin servicios reales).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseWeek, buildWeek, collectWeek, MAX_WEEKS_BACK, MAX_WEEKS_AHEAD } from '../lib/digest.js';
import { listMailsBetween, recipientNames } from '../lib/google.js';
import { pickBetween, toWeekMail } from '../lib/icloud.js';
import { mapLimit, rateLimit } from '../lib/async.js';
import { applyLabels } from '../lib/view.js';
import { startOfLocalDay } from '../lib/time.js';

const monday = '2026-12-07';
const from = startOfLocalDay('2026-12-07');
const to = startOfLocalDay('2026-12-14');
const mail = (id, date) => ({ id, account: 'gmail', people: ['Ana'], subject: id, date, link: 'https://mail.google.com/' });

test('acepta lunes de semanas anteriores y futuras, hasta el máximo, y no la actual', () => {
  const today = '2026-12-16';
  assert.deepEqual(parseWeek('2026-12-07', today), { monday: '2026-12-07', future: false });
  assert.deepEqual(parseWeek('2026-09-21', today), { monday: '2026-09-21', future: false }); // 12 semanas atrás
  assert.deepEqual(parseWeek('2026-12-21', today), { monday: '2026-12-21', future: true });
  assert.deepEqual(parseWeek('2027-03-08', today), { monday: '2027-03-08', future: true }); // 12 semanas adelante
  for (const bad of ['2026-12-14', '2026-12-08', '2026-12-22', '2026-09-14', '2027-03-15', '2026-13-45', '', null, '2026-12-07; drop']) assert.equal(parseWeek(bad, today), null, String(bad));
});

test('la pantalla y el servidor usan los mismos máximos de semanas', () => {
  const front = readFileSync('public/assets/js/pages/semana.js', 'utf8');
  assert.equal(Number(front.match(/MAX_WEEKS_BACK = (\d+)/)[1]), MAX_WEEKS_BACK);
  assert.equal(Number(front.match(/MAX_WEEKS_AHEAD = (\d+)/)[1]), MAX_WEEKS_AHEAD);
});

test('semana futura: pide solo los calendarios y marca las superposiciones', async () => {
  const ev = (id, start, end) => ({ id, source: 'google', title: id, start, end, allDay: false });
  const client = {
    listEvents: async () => [ev('a', '2026-12-22T12:00:00Z', '2026-12-22T13:00:00Z'), ev('b', '2026-12-22T12:30:00Z', '2026-12-22T14:00:00Z')],
    listMailsBetween: async () => { throw new Error('no se tiene que pedir'); },
  };
  const w = await collectWeek({ monday: '2026-12-21', future: true, accounts: [{ calendarKey: 'c1', mailKey: 'm1', client }, { calendarKey: 'c2', mailKey: 'm2', client: null, error: 'caída' }] });
  assert.deepEqual(w.week.days[1].events.map((e) => e.conflicts), [['b'], ['a']]);
  assert.deepEqual([w.sent, w.received], [[], []]);
  assert.deepEqual(Object.entries(w.sources).map(([k, s]) => [k, s.ok]).sort(), [['c1', true], ['c2', false]]);
});

test('los mails quedan en su día y hora de Buenos Aires, del más nuevo al más viejo', () => {
  const w = buildWeek({ monday, sent: [mail('lunes', '2026-12-07T03:00:00.000Z'), mail('domingo', '2026-12-14T02:59:00.000Z')] });
  assert.deepEqual(w.sent.map((m) => [m.id, m.day, m.time]), [['domingo', '2026-12-13', '23:59'], ['lunes', '2026-12-07', '00:00']]);
  assert.equal(w.week.days.length, 7);
});

test('junta cuentas, sin eventos repetidos, y una cuenta caída no frena a las demás', async () => {
  const ev = { id: 'e', source: 'google', title: 'Reunión', start: '2026-12-08T12:00:00Z', end: '2026-12-08T13:00:00Z', allDay: false };
  let range;
  const client = { listEvents: async (a, b) => { range = [a, b]; return [ev]; }, listMailsBetween: async () => ({ sent: [mail('s', '2026-12-08T12:00:00.000Z')], received: [], limited: true }) };
  const w = await collectWeek({
    monday,
    accounts: [
      { calendarKey: 'c1', mailKey: 'm1', client },
      { calendarKey: 'c2', mailKey: 'm2', client: { ...client, listMailsBetween: async () => { throw new Error('caído'); } } },
      { calendarKey: 'c3', mailKey: 'm3', client: null, error: 'Google rechazó la conexión' },
    ],
  });
  assert.deepEqual(range, [from, to]);
  assert.equal(w.week.days[1].events.length, 1);
  assert.equal(w.sent.length, 1);
  assert.equal(w.limited, true);
  assert.deepEqual(Object.entries(w.sources).filter(([, s]) => s.ok).map(([k]) => k).sort(), ['c1', 'c2', 'm1']);
});

test('enviados y recibidos llevan la etiqueta de su cuenta', () => {
  const d = applyLabels({ week: { days: [] }, sent: [{ ...mail('s'), accountEmail: 'ana@x.com' }], received: [] }, [{ provider: 'google', email: 'ana@x.com', label: 'Trabajo', color: 'blue' }]);
  assert.deepEqual(d.sent[0].label, { name: 'Trabajo', color: 'blue' });
});

test('nombres de los destinatarios', () => {
  assert.deepEqual(recipientNames('"Paz, Ana" <ana@x.com>, Luis <luis@x.com>, solo@x.com, <sin@x.com>'), ['Paz, Ana', 'Luis', 'solo@x.com', 'sin@x.com']);
  assert.deepEqual(recipientNames(''), []);
});

test('Gmail: pide enviados y recibidos por fecha, sin newsletters ni fragmentos', async () => {
  const msgs = {
    s1: { to: 'Luis <luis@x.com>', at: from.getTime() },
    r1: { from: 'Ana <ana@x.com>', at: to.getTime() - 1 },
    r2: { from: 'News <news@x.com>', at: from.getTime() + 1, list: '<mailto:baja@x.com>' },
    r3: { from: 'Tarde <t@x.com>', at: to.getTime() },
  };
  const queries = [];
  const fetchImpl = async (url) => {
    const u = new URL(url);
    const q = u.searchParams.get('q');
    if (q) {
      queries.push(q);
      return Response.json(q.startsWith('in:sent') ? { messages: [{ id: 's1' }] } : { messages: [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }], nextPageToken: 'x' });
    }
    const id = u.pathname.split('/').pop();
    const m = msgs[id];
    const headers = [['From', m.from], ['To', m.to], ['Subject', id], ['List-Unsubscribe', m.list]].filter(([, v]) => v).map(([name, value]) => ({ name, value }));
    return Response.json({ id, threadId: `t-${id}`, internalDate: String(m.at), snippet: 'privado', payload: { headers } });
  };
  const r = await listMailsBetween('tok', from, to, { email: 'yo@x.com', fetchImpl });
  assert.deepEqual(r.sent.map((m) => [m.id, m.people]), [['s1', ['Luis']]]);
  assert.deepEqual(r.received.map((m) => m.id), ['r1']);
  assert.equal(r.limited, true);
  assert.equal(r.sent[0].link, 'https://mail.google.com/mail/u/yo%40x.com/#all/t-s1');
  assert.ok(!JSON.stringify(r).includes('privado'));
  assert.ok(queries.every((q) => q.includes(`before:${to.getTime() / 1000}`)));
});

test('iCloud: respeta los bordes de la semana y el tope, con los más nuevos', () => {
  const at = (uid, ms) => ({ uid, internalDate: new Date(ms) });
  const msgs = [at(1, from.getTime() - 1), at(2, from.getTime()), at(3, to.getTime() - 1), at(4, to.getTime())];
  assert.deepEqual(pickBetween(msgs, from, to, 10), { uids: [3, 2], limited: false });
  assert.deepEqual(pickBetween(msgs, from, to, 1), { uids: [3], limited: true });
});

test('iCloud: en enviados muestra para quién; en recibidos, de quién', () => {
  const msg = { uid: 1, internalDate: from, envelope: { subject: 'Hola', messageId: '<a@x>', from: [{ name: 'Yo', address: 'yo@icloud.com' }], to: [{ name: 'Luis', address: 'luis@x.com' }, { address: 'ana@x.com' }] } };
  assert.deepEqual(toWeekMail(msg, true).people, ['Luis', 'ana@x.com']);
  assert.deepEqual(toWeekMail(msg, false).people, ['Yo']);
  assert.ok(!('snippet' in toWeekMail(msg, true)));
});

test('freno de uso: corta al pasar el máximo, por usuario, y se libera con el tiempo', () => {
  const can = rateLimit(2, 1000);
  assert.deepEqual([can(1, 0), can(1, 1), can(1, 2), can(2, 2), can(1, 1001)], [true, true, false, true, true]);
});

test('si una lectura falla, no se piden las que faltan', async () => {
  let calls = 0;
  await assert.rejects(mapLimit([1, 2, 3, 4, 5, 6], 2, async () => { calls++; await null; throw new Error('caído'); }), /caído/);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls, 2);
});
