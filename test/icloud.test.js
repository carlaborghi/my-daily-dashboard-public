import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eventsFromIcs, textPart, makeSnippet, toMail, mailUser, icloudConfig, birthdayFromVCard, birthdaysFromVCards, birthdaysFromReport } from '../lib/icloud.js';
import { zonedInstant } from '../lib/time.js';

// Semana del lunes 7 al domingo 13 de diciembre de 2026 en Buenos Aires
const timeMin = new Date('2026-12-07T03:00:00Z');
const timeMax = new Date('2026-12-14T03:00:00Z');
const ics = (body) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:test\r\n${body}\r\nEND:VCALENDAR`;

test('hora de reloj en una zona horaria', () => {
  assert.equal(zonedInstant({ year: 2026, month: 12, day: 8, hour: 9, minute: 30 }).toISOString(), '2026-12-08T12:30:00.000Z');
  assert.equal(zonedInstant({ year: 2026, month: 7, day: 1, hour: 9 }, 'Europe/Madrid').toISOString(), '2026-07-01T07:00:00.000Z');
});

test('expande un evento que se repite y respeta el cambio de una repetición', () => {
  const evs = eventsFromIcs(readFileSync(new URL('./fixtures/icloud-recurring.ics', import.meta.url), 'utf8'), { calendar: 'Casa', timeMin, timeMax });
  assert.deepEqual(
    evs.map((e) => [e.title, e.start]),
    [
      ['Yoga', '2026-12-07T22:00:00.000Z'],
      ['Yoga (más tarde)', '2026-12-09T23:00:00.000Z'],
    ],
  );
  assert.equal(evs[0].source, 'icloud');
  assert.equal(evs[0].calendar, 'Casa');
  assert.equal(evs[0].location, 'Palermo');
  assert.notEqual(evs[0].id, evs[1].id);
});

test('eventos de día completo, en UTC, sin zona, cancelados y rechazados', () => {
  const data = ics([
    'BEGIN:VEVENT\r\nUID:feriado\r\nDTSTART;VALUE=DATE:20261208\r\nDTEND;VALUE=DATE:20261209\r\nSUMMARY:Feriado\r\nEND:VEVENT',
    'BEGIN:VEVENT\r\nUID:utc\r\nDTSTART:20261210T150000Z\r\nDTEND:20261210T160000Z\r\nSUMMARY:Llamada\r\nDESCRIPTION:Entrá a https://zoom.us/j/123 a horario\r\nEND:VEVENT',
    'BEGIN:VEVENT\r\nUID:flotante\r\nDTSTART:20261211T090000\r\nDTEND:20261211T100000\r\nSUMMARY:Sin zona\r\nEND:VEVENT',
    'BEGIN:VEVENT\r\nUID:cancelado\r\nDTSTART:20261210T150000Z\r\nDTEND:20261210T160000Z\r\nSTATUS:CANCELLED\r\nSUMMARY:No va\r\nEND:VEVENT',
    'BEGIN:VEVENT\r\nUID:rechazado\r\nDTSTART:20261210T150000Z\r\nDTEND:20261210T160000Z\r\nSUMMARY:Rechazado\r\nATTENDEE;PARTSTAT=DECLINED:mailto:Yo@icloud.com\r\nEND:VEVENT',
    'BEGIN:VEVENT\r\nUID:fuera\r\nDTSTART:20261220T150000Z\r\nDTEND:20261220T160000Z\r\nSUMMARY:Otra semana\r\nEND:VEVENT',
  ].join('\r\n'));
  const evs = eventsFromIcs(data, { timeMin, timeMax, email: 'yo@icloud.com' });
  const by = Object.fromEntries(evs.map((e) => [e.id, e]));
  assert.deepEqual(Object.keys(by).sort(), ['icloud:feriado', 'icloud:flotante', 'icloud:utc']);
  assert.equal(by['icloud:feriado'].allDay, true);
  assert.equal(by['icloud:feriado'].start, '2026-12-08');
  assert.equal(by['icloud:feriado'].end, '2026-12-09');
  assert.equal(by['icloud:utc'].video, 'https://zoom.us/j/123');
  assert.equal(by['icloud:flotante'].start, '2026-12-11T12:00:00.000Z');
});

test('usuario del mail de iCloud', () => {
  assert.equal(mailUser('ana.perez@outlook.com'), 'ana.perez');
  assert.equal(mailUser('ana@icloud.com'), 'ana');
  assert.equal(mailUser('ana@gmail.com', ' anita '), 'anita');
});

test('elige la parte de texto del mail', () => {
  const tree = { type: 'multipart/mixed', childNodes: [
    { type: 'multipart/alternative', childNodes: [{ part: '1.1', type: 'text/plain' }, { part: '1.2', type: 'text/html' }] },
    { part: '2', type: 'text/plain', disposition: 'attachment' },
  ] };
  assert.deepEqual(textPart(tree), { part: '1.1', html: false });
  assert.deepEqual(textPart({ type: 'text/html' }), { part: '1', html: true });
  assert.equal(textPart({ type: 'image/png' }), null);
});

test('arma el fragmento sin HTML ni citas', () => {
  assert.equal(makeSnippet('<style>p{}</style><p>Hola&nbsp;Carla,</p><p>vence el 10/12</p>', { html: true }), 'Hola Carla, vence el 10/12');
  assert.equal(makeSnippet('Dale!\n> lo que escribiste antes\nSaludos'), 'Dale! Saludos');
  assert.equal(makeSnippet('a'.repeat(300)).length, 200);
});

test('convierte un mail de IMAP al formato del dashboard', () => {
  const m = toMail({
    uid: 7,
    internalDate: new Date('2026-12-08T10:00:00Z'),
    envelope: { subject: 'Novedades', messageId: '<abc@x.com>', from: [{ name: 'Tienda', address: 'News@Tienda.com' }] },
    headers: Buffer.from('List-Unsubscribe: <mailto:baja@tienda.com>\r\n'),
  }, 'Hola');
  assert.equal(m.id, 'icloud:<abc@x.com>');
  assert.equal(m.account, 'icloud');
  assert.equal(m.fromEmail, 'news@tienda.com');
  assert.equal(m.newsletter, true);
  assert.equal(m.snippet, 'Hola');
  assert.equal(m.date, '2026-12-08T10:00:00.000Z');
});

const vcard = (lines) => ['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD'].join('\r\n');

test('birthdayFromVCard: lee nombre y fecha, con y sin año', () => {
  assert.deepEqual(birthdayFromVCard(vcard(['UID:a1', 'FN:Ana Pérez', 'BDAY;value=date:1985-12-09'])), { uid: 'a1', name: 'Ana Pérez', year: 1985, month: 12, day: 9 });
  assert.equal(birthdayFromVCard(vcard(['UID:b1', 'FN:Beto', 'BDAY;X-APPLE-OMIT-YEAR=1604:1604-12-10'])).year, null);
  assert.equal(birthdayFromVCard(vcard(['UID:c1', 'FN:Caro', 'BDAY:--1211'])).day, 11);
  // iCloud también usa 1604 sin la marca X-APPLE-OMIT-YEAR: no hay que calcular edad
  assert.equal(birthdayFromVCard(vcard(['UID:f1', 'FN:Fede', 'BDAY;value=date:1604-12-10'])).year, null);
  assert.equal(birthdaysFromVCards([vcard(['UID:f1', 'FN:Fede', 'BDAY;value=date:1604-12-10'])], { timeMin: new Date('2026-12-10T03:00:00Z'), timeMax: new Date('2026-12-11T03:00:00Z') })[0].title, 'Cumple de Fede');
  assert.equal(birthdayFromVCard(vcard(['UID:d1', 'FN:Sin fecha'])), null);
  // Líneas plegadas y caracteres escapados
  assert.equal(birthdayFromVCard(vcard(['UID:e1', 'FN:Pérez\\, Ju', ' an', 'BDAY:19900101'])).name, 'Pérez, Juan');
});

test('birthdaysFromVCards: arma eventos de todo el día en el rango', () => {
  const cards = [
    vcard(['UID:a1', 'FN:Ana', 'BDAY;value=date:1985-12-09']),
    vcard(['UID:b1', 'FN:Beto', 'BDAY;X-APPLE-OMIT-YEAR=1604:1604-12-13']),
    vcard(['UID:c1', 'FN:Caro', 'BDAY:1990-12-20']),
  ];
  // Semana del lunes 7 al domingo 13 de diciembre de 2026 en Buenos Aires
  const timeMin = zonedInstant({ year: 2026, month: 12, day: 7 });
  const timeMax = zonedInstant({ year: 2026, month: 12, day: 14 });
  const evs = birthdaysFromVCards(cards, { timeMin, timeMax });
  assert.deepEqual(evs.map((e) => [e.start, e.end, e.title, e.calendar, e.allDay]), [
    ['2026-12-09', '2026-12-10', 'Cumple de Ana (41)', 'Cumpleaños', true],
    ['2026-12-13', '2026-12-14', 'Cumple de Beto', 'Cumpleaños', true],
  ]);
});

test('birthdaysFromVCards: el 29 de febrero cae el 28 en años no bisiestos', () => {
  const cards = [vcard(['UID:f1', 'FN:Fede', 'BDAY:2000-02-29'])];
  const evs = birthdaysFromVCards(cards, { timeMin: zonedInstant({ year: 2027, month: 2, day: 27 }), timeMax: zonedInstant({ year: 2027, month: 3, day: 2 }) });
  assert.deepEqual(evs.map((e) => e.start), ['2027-02-28']);
});

test('birthdaysFromReport: de la respuesta de iCloud solo quedan nombre y fecha', () => {
  const xml = `<?xml version="1.0"?><multistatus xmlns="DAV:"><response><propstat><prop><address-data xmlns="urn:ietf:params:xml:ns:carddav">BEGIN:VCARD&#13;
VERSION:3.0&#13;
UID:a1&#13;
FN:Ana &amp; Co&#13;
TEL;type=CELL:+54 11 5555-0000&#13;
EMAIL:ana@ejemplo.com&#13;
NOTE:dato privado&#13;
BDAY;value=date:1985-12-09&#13;
END:VCARD</address-data></prop></propstat></response></multistatus>`;
  const people = birthdaysFromReport(xml);
  assert.deepEqual(people, [{ uid: 'a1', name: 'Ana & Co', year: 1985, month: 12, day: 9 }]);
  assert.doesNotMatch(JSON.stringify(people), /5555|ejemplo|privado/);
});

test('icloudConfig: arma el acceso desde la conexión guardada', () => {
  assert.equal(icloudConfig(null), null);
  assert.equal(icloudConfig({ email: 'ana@outlook.com', refreshToken: '' }), null);
  assert.deepEqual(icloudConfig({ email: 'ana@outlook.com', refreshToken: 'abcd-efgh' }), { email: 'ana@outlook.com', password: 'abcd-efgh', mailUser: 'ana' });
});
