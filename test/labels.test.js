import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLabels, applyState, parseLabel, defaultLabel, nextColor, withDefaultLabels } from '../lib/view.js';
import { formatMorningMessage } from '../lib/telegram.js';

const accounts = [
  { provider: 'google', email: 'ana@gmail.com', label: 'Personal', color: 'violet' },
  { provider: 'google', email: 'ana@empresa.com', label: 'Trabajo', color: 'blue' },
  { provider: 'icloud', email: 'ana@icloud.com', label: null, color: null },
];
const mail = (id, extra) => ({ id, account: 'gmail', fromName: 'X', subject: id, ...extra });

test('cada mail lleva la etiqueta de su cuenta', () => {
  const d = applyLabels({
    mails: [mail('1', { accountEmail: 'ana@empresa.com' }), mail('2', { accountEmail: 'ana@gmail.com' }), mail('3', { account: 'icloud', accountEmail: 'ana@icloud.com' })],
    dues: [{ mailId: '1', account: 'gmail', accountEmail: 'ana@empresa.com' }],
  }, accounts);
  assert.deepEqual(d.mails.map((m) => m.label?.name || null), ['Trabajo', 'Personal', null]);
  assert.deepEqual(d.dues[0].label, { name: 'Trabajo', color: 'blue' });
});

test('resúmenes viejos (sin la cuenta en cada mail): usa la única cuenta que había', () => {
  const d = applyLabels({ account: 'ana@gmail.com', accounts: { google: 'ana@gmail.com', icloud: null }, mails: [mail('1')] }, accounts);
  assert.equal(d.mails[0].label.name, 'Personal');
});

test('applyState aplica las etiquetas', () => {
  const v = applyState({ day: '2026-12-11', mails: [mail('1', { accountEmail: 'ana@empresa.com' })] }, { accounts, today: '2026-12-11' });
  assert.equal(v.mails[0].label.name, 'Trabajo');
});

test('valida la etiqueta', () => {
  assert.deepEqual(parseLabel({ provider: 'google', email: ' Ana@Gmail.com ', label: '  Mi   trabajo ', color: 'blue' }).account, { provider: 'google', email: 'ana@gmail.com', label: 'Mi trabajo', color: 'blue' });
  assert.deepEqual(parseLabel({ provider: 'google', email: 'ana@gmail.com', label: '' }).account.label, null); // vacía = vuelve a la de por defecto
  assert.ok(parseLabel({ provider: 'google', email: 'ana@gmail.com', label: 'x'.repeat(21), color: 'blue' }).error);
  assert.ok(parseLabel({ provider: 'google', email: 'ana@gmail.com', label: 'Trabajo', color: 'red' }).error);
  assert.ok(parseLabel({ provider: 'outlook', email: 'ana@gmail.com', label: 'Trabajo', color: 'blue' }).error);
  assert.ok(parseLabel({ provider: 'google', label: 'Trabajo', color: 'blue' }).error);
});

test('Telegram muestra la etiqueta en los urgentes', () => {
  const text = formatMorningMessage({ day: '2026-12-11', mails: [{ id: '1', group: 'urgent', fromName: 'Martina', subject: 'OK hoy', label: { name: 'Trabajo', color: 'blue' } }] }, { include: ['urgent'] });
  assert.match(text, /• \[Trabajo\] Martina: OK hoy/);
});

test('etiqueta por defecto: Gmail, Gmail 2… (el primer nombre libre) e iCloud', () => {
  assert.equal(defaultLabel('google', []), 'Gmail');
  assert.equal(defaultLabel('google', ['Gmail']), 'Gmail 2');
  assert.equal(defaultLabel('google', ['gmail', 'Gmail 2', 'Trabajo']), 'Gmail 3');
  assert.equal(defaultLabel('google', ['Gmail 2']), 'Gmail'); // si se desconectó la primera, vuelve a usarse
  assert.equal(defaultLabel('icloud', ['Gmail']), 'iCloud');
});

test('color por defecto: el primero que no usa otra cuenta', () => {
  assert.equal(nextColor([]), 'violet');
  assert.equal(nextColor(['violet', 'blue']), 'cyan');
});

test('las cuentas sin etiqueta muestran la de por defecto', () => {
  const out = withDefaultLabels([
    { provider: 'google', email: 'a@gmail.com', label: null, color: null },
    { provider: 'google', email: 'b@gmail.com', label: 'Gmail', color: 'violet' },
    { provider: 'icloud', email: 'c@icloud.com', label: null, color: null },
  ]);
  assert.deepEqual(out.map((a) => [a.label, a.color]), [['Gmail 2', 'blue'], ['Gmail', 'violet'], ['iCloud', 'cyan']]);
});

test('los eventos de hoy y de la semana llevan la etiqueta de su cuenta', () => {
  const ev = (id, extra) => ({ id, source: 'google', title: id, ...extra });
  const d = applyLabels({
    today: { events: [ev('1', { accountEmail: 'ana@empresa.com' }), ev('2', { source: 'icloud', accountEmail: 'ana@icloud.com' })] },
    week: { days: [{ day: '2026-12-11', events: [ev('3', { accountEmail: 'ana@gmail.com' })] }] },
  }, withDefaultLabels(accounts));
  assert.deepEqual(d.today.events.map((e) => e.label.name), ['Trabajo', 'iCloud']);
  assert.equal(d.week.days[0].events[0].label.name, 'Personal');
});
