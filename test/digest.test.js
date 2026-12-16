import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDigest, collectDigest, prevWeekStatsFrom } from '../lib/digest.js';
import { applyState, parseNewsPrefs } from '../lib/view.js';
import { startOfLocalDay, mondayOf, longDate } from '../lib/time.js';

const now = new Date('2026-12-08T12:30:00Z'); // martes 09:30 en Buenos Aires
const ev = (id, start, end, title = id) => ({ id, title, start, end, allDay: false, source: 'google', calendar: 'Trabajo' });

test('fechas locales de Buenos Aires', () => {
  assert.equal(startOfLocalDay('2026-12-08').toISOString(), '2026-12-08T03:00:00.000Z');
  assert.equal(mondayOf('2026-12-13'), '2026-12-07');
  assert.equal(longDate('2026-12-08'), 'martes 8 de diciembre');
});

test('arma el día, la semana y detecta superposiciones', () => {
  const d = buildDigest({
    now,
    events: [
      ev('a', '2026-12-08T18:30:00Z', '2026-12-08T19:30:00Z', 'Entrevista'),
      ev('b', '2026-12-08T19:00:00Z', '2026-12-08T19:45:00Z', 'Dentista'),
      ev('c', '2026-12-10T12:00:00Z', '2026-12-10T13:00:00Z'),
      { id: 'd', title: 'Feriado', start: '2026-12-08', end: '2026-12-09', allDay: true, source: 'google', calendar: 'Feriados' },
    ],
    prevWeekEvents: [ev('p', '2026-12-01T12:00:00Z', '2026-12-01T14:00:00Z')],
  });
  assert.equal(d.day, '2026-12-08');
  assert.equal(d.today.events.length, 3);
  const entrevista = d.today.events.find((e) => e.id === 'a');
  assert.equal(entrevista.startTime, '15:30');
  assert.deepEqual(entrevista.conflicts, ['Dentista']);
  assert.equal(d.week.days.length, 7);
  assert.equal(d.week.stats.events, 4);
  assert.equal(d.week.stats.conflicts, 1);
  assert.equal(d.week.stats.hours, 2.8);
  assert.deepEqual(d.week.stats.prev, { events: 1, hours: 2 });
});

test('si una fuente falla, las demás siguen', async () => {
  const google = {
    listEvents: async () => { throw new Error('caído'); },
    listMails: async () => [{ id: 'm', fromName: 'Ana', fromEmail: 'ana@x.com', subject: 'Hola', snippet: '', labels: [] }],
  };
  const accounts = [{ calendarKey: 'google_calendar', mailKey: 'gmail', client: google }];
  const d = await collectDigest({ accounts, newsFetchers: { anthropic_news: async () => [{ title: 'N', category: 'Producto', date: '2026-12-07' }], claude_code: async () => { throw new Error('caído'); } }, rules: [], now });
  assert.equal(d.sources.google_calendar.ok, false);
  assert.equal(d.sources.gmail.ok, true);
  assert.equal(d.mails[0].group, 'important');
  assert.equal(d.news.length, 1);
  assert.equal(d.sources.anthropic_news.ok, true);
  assert.equal(d.sources.claude_code.ok, false); // una fuente caída no frena las otras
});

test('sin Google conectado avisa en las fuentes', async () => {
  const accounts = [{ calendarKey: 'google_calendar', mailKey: 'gmail', client: null, error: 'Google no está conectado' }];
  const d = await collectDigest({ accounts, newsFetchers: {}, rules: [], now });
  assert.equal(d.sources.gmail.error, 'Google no está conectado');
});

test('junta eventos y mails de varias cuentas', async () => {
  const google = {
    listEvents: async () => [ev('g', '2026-12-08T18:30:00Z', '2026-12-08T19:30:00Z', 'Entrevista')],
    listMails: async () => [{ id: 'g1', account: 'gmail', fromName: 'Ana', fromEmail: 'ana@x.com', subject: 'Hola', snippet: '', labels: [], date: '2026-12-08T10:00:00Z' }],
  };
  const icloud = {
    listEvents: async () => [{ ...ev('i', '2026-12-08T19:00:00Z', '2026-12-08T20:00:00Z', 'Dentista'), source: 'icloud', calendar: 'Casa' }],
    listMails: async () => [{ id: 'i1', account: 'icloud', fromName: 'Leo', fromEmail: 'leo@icloud.com', subject: 'Che', snippet: '', labels: [], date: '2026-12-08T11:00:00Z' }],
  };
  const accounts = [
    { calendarKey: 'google_calendar', mailKey: 'gmail', client: google },
    { calendarKey: 'icloud_calendar', mailKey: 'icloud_mail', client: icloud },
  ];
  const d = await collectDigest({ accounts, newsFetchers: {}, rules: [], now });
  assert.deepEqual(d.today.events.map((e) => e.id), ['g', 'i']);
  assert.deepEqual(d.today.events[0].conflicts, ['Dentista']);
  assert.deepEqual(d.mails.map((m) => m.id), ['i1', 'g1']);
  assert.equal(d.sources.icloud_calendar.ok, true);
  assert.equal(d.sources.icloud_mail.ok, true);
});

test('oculta mails hechos y pospuestos, y filtra novedades por antigüedad', () => {
  const digest = { day: '2026-12-08', mails: [{ id: '1' }, { id: '2' }, { id: '3' }], dues: [{ mailId: '1' }], news: [{ date: '2026-12-07' }, { date: '2026-12-03' }, { date: '2026-11-25' }] };
  const v = applyState(digest, {
    today: '2026-12-08',
    news: { enabled: true, maxDays: 5 },
    mailState: [{ mail_id: '1', state: 'done' }, { mail_id: '2', state: 'snoozed', until: '2026-12-09' }, { mail_id: '3', state: 'snoozed', until: '2026-12-08' }],
  });
  assert.deepEqual(v.mails.map((m) => m.id), ['3']);
  assert.equal(v.dues.length, 0);
  assert.deepEqual(v.news.map((n) => n.date), ['2026-12-07', '2026-12-03']);
  assert.deepEqual(v.newsPrefs, { enabled: true, maxDays: 5 });
  assert.equal(v.stale, false);
});

test('sin preferencias guardadas muestra 5 días; apagadas no muestra ninguna', () => {
  const digest = { day: '2026-12-08', news: [{ date: '2026-12-07' }, { date: '2026-12-01' }] };
  assert.equal(applyState(digest, { today: '2026-12-08' }).news.length, 1);
  assert.equal(applyState(digest, { today: '2026-12-08', news: { enabled: true, maxDays: 10 } }).news.length, 2);
  const off = applyState(digest, { today: '2026-12-08', news: { enabled: false, maxDays: 10 } });
  assert.equal(off.news.length, 0);
  assert.equal(off.newsPrefs.enabled, false);
});

test('valida las preferencias de novedades', () => {
  assert.deepEqual(parseNewsPrefs({ enabled: false, maxDays: 7 }), { prefs: { enabled: false, maxDays: 7 } });
  assert.ok(parseNewsPrefs({ enabled: true, maxDays: 4 }).error);
  assert.ok(parseNewsPrefs({ enabled: 'sí', maxDays: 5 }).error);
  assert.ok(parseNewsPrefs(null).error);
});

test('varias cuentas de Google: cada una con sus fuentes y sin eventos repetidos', async () => {
  const client = (mails) => ({
    listEvents: async () => [{ id: 'inv', source: 'google', calendar: 'Trabajo', title: 'Invitación', start: '2026-12-08T15:00:00Z', end: '2026-12-08T16:00:00Z', allDay: false }],
    listMails: async () => mails,
  });
  const accounts = [
    { calendarKey: 'google_calendar:a@gmail.com', mailKey: 'gmail:a@gmail.com', client: client([{ id: 'a1', account: 'gmail', accountEmail: 'a@gmail.com', fromName: 'A', fromEmail: 'x@x.com', subject: 'Uno', snippet: '', labels: [], date: '2026-12-08T10:00:00Z' }]) },
    { calendarKey: 'google_calendar:b@gmail.com', mailKey: 'gmail:b@gmail.com', client: client([{ id: 'b1', account: 'gmail', accountEmail: 'b@gmail.com', fromName: 'B', fromEmail: 'y@y.com', subject: 'Dos', snippet: '', labels: [], date: '2026-12-08T11:00:00Z' }]) },
    { calendarKey: 'google_calendar:c@gmail.com', mailKey: 'gmail:c@gmail.com', client: null, error: 'Google rechazó la conexión de c@gmail.com' },
  ];
  const d = await collectDigest({ accounts, newsFetchers: {}, rules: [], now });
  assert.equal(d.sources['gmail:a@gmail.com'].ok, true);
  assert.equal(d.sources['gmail:b@gmail.com'].ok, true);
  assert.equal(d.sources['gmail:c@gmail.com'].ok, false); // una cuenta caída no frena las otras
  assert.deepEqual(d.mails.map((m) => m.accountEmail), ['b@gmail.com', 'a@gmail.com']);
  assert.equal(d.today.events.length, 1); // la misma invitación en dos cuentas
});

test('la semana anterior sale del resumen guardado y no se le pide a Google', async () => {
  const saved = { day: '2026-12-06', week: { start: '2026-11-30', stats: { events: 12, hours: 9.5, conflicts: 0 } } };
  assert.deepEqual(prevWeekStatsFrom(saved, '2026-12-07'), { events: 12, hours: 9.5 });
  assert.equal(prevWeekStatsFrom({ week: { start: '2026-11-23', stats: { events: 1, hours: 1 } } }, '2026-12-07'), null); // otra semana
  assert.equal(prevWeekStatsFrom(null, '2026-12-07'), null);

  const asked = [];
  const client = { listEvents: async (from) => { asked.push(from.toISOString()); return []; }, listMails: async () => [] };
  const accounts = [{ calendarKey: 'google_calendar', mailKey: 'gmail', client }];
  const d = await collectDigest({ accounts, rules: [], now, prevWeekStats: { events: 12, hours: 9.5 } });
  assert.deepEqual(d.week.stats.prev, { events: 12, hours: 9.5 });
  assert.equal(asked.length, 1); // solo la semana actual

  // Sin resumen guardado, se le pide a Google como antes
  asked.length = 0;
  await collectDigest({ accounts, rules: [], now });
  assert.equal(asked.length, 2);
});
