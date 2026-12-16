import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, findDue, urgencyScore } from '../lib/priority.js';

const mail = (o) => ({ fromName: 'Ana', fromEmail: 'ana@mail.com', subject: 'Hola', snippet: '', labels: [], newsletter: false, ...o });

test('un remitente VIP va a urgente aunque sea un newsletter', () => {
  const r = classify(mail({ fromName: 'Martín Gómez', newsletter: true }), [{ kind: 'vip', value: 'martin gomez' }]);
  assert.equal(r.group, 'urgent');
  assert.equal(r.rule, 'vip'); // así la pantalla no ofrece «No es urgente»
  assert.match(r.why, /Siempre urgente/);
});

test('la regla "para leer después" gana sobre las palabras urgentes', () => {
  const r = classify(mail({ subject: 'Vence hoy tu oferta', fromEmail: 'promo@tienda.com' }), [{ kind: 'later', value: 'tienda.com' }]);
  assert.equal(r.group, 'later');
});

test('palabras como "vence" lo suben a urgente y el porqué lista los puntos', () => {
  const r = classify(mail({ subject: 'Tu tarjeta vence el jueves' }));
  assert.deepEqual(r, { group: 'urgent', why: 'Suma 4 puntos: menciona «vence» (+3), te escribió una persona (+1).' });
});

test('"hoy" solo ya no alcanza para ser urgente', () => {
  assert.equal(classify(mail({ subject: '¿Almorzamos hoy?' })).group, 'important');
  assert.equal(classify(mail({ subject: 'Novedades de hoy', fromEmail: 'no-reply@app.com' })).group, 'later');
  // pero con otra señal, sí
  assert.equal(classify(mail({ subject: 'Lo necesito hoy', labels: ['IMPORTANT'] })).group, 'urgent');
});

test('los avisos y alertas cuentan como mails automáticos', () => {
  assert.match(urgencyScore(mail({ fromEmail: 'avisos@banco.com.ar' })).reasons.join(), /automático/);
  assert.match(urgencyScore(mail({ fromEmail: 'alertas@app.com' })).reasons.join(), /automático/);
});

test('un aviso automático de vencimiento con monto sigue siendo urgente', () => {
  const m = mail({ fromEmail: 'no-reply@banco.com', subject: 'Tu resumen vence el 10/12', snippet: 'Total $84.300' });
  assert.deepEqual(urgencyScore(m).score, 3);
  assert.equal(classify(m).group, 'urgent');
  // sin monto, un automático que dice «vence» no alcanza
  assert.equal(classify(mail({ fromEmail: 'no-reply@app.com', subject: 'Tu prueba vence pronto' })).group, 'later');
});

test('«Nunca urgente» saca al remitente de Urgente pero lo deja en Importante', () => {
  const rules = [{ kind: 'not_urgent', value: 'ana@mail.com' }];
  const r = classify(mail({ subject: 'URGENTE: revisá esto' }), rules);
  assert.deepEqual(r, { group: 'important', why: 'Está en tu lista «Nunca urgente» (ana@mail.com).' });
  // «Siempre urgente» gana
  assert.equal(classify(mail({ subject: 'Hola' }), [...rules, { kind: 'vip', value: 'ana' }]).group, 'urgent');
  // un automático en la lista va a leer después
  assert.equal(classify(mail({ fromEmail: 'ana@mail.com', subject: 'urgente', newsletter: true }), rules).group, 'later');
});

test('no confunde "hoy" dentro de otra palabra', () => {
  assert.notEqual(classify(mail({ subject: 'Ahoyar' })).group, 'urgent');
});

test('promociones y newsletters van a leer después', () => {
  assert.equal(classify(mail({ labels: ['CATEGORY_PROMOTIONS'] })).group, 'later');
  assert.equal(classify(mail({ newsletter: true })).group, 'later');
  assert.equal(classify(mail({ fromEmail: 'no-reply@servicio.com' })).group, 'later');
});

test('una persona o un mail importante para Gmail van a importante', () => {
  assert.equal(classify(mail()).group, 'important');
  assert.equal(classify(mail({ fromEmail: 'info@x.com', labels: ['IMPORTANT'] })).why, 'Gmail lo marcó como importante.');
});

test('encuentra vencimientos con monto y fecha', () => {
  const d = findDue(mail({ id: 'm1', subject: 'Vencimiento de tu resumen', snippet: 'Total $84.300 vence el 10/12' }));
  assert.equal(d.amount, '$ 84.300');
  assert.equal(d.due, '10/12');
  assert.equal(findDue(mail({ subject: 'Hola', snippet: '$ 100' })), null);
});
