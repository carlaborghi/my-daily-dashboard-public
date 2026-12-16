import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchWords, matchesWords, splitMatches } from '../public/assets/js/search.js';

const has = (q, ...fields) => matchesWords(searchWords(q), ...fields);

test('busca sin distinguir mayúsculas ni acentos, en cualquier campo', () => {
  assert.ok(has('lucia', 'Lucía Torres', 'Agenda'));
  assert.ok(has('LUCÍA', 'lucia torres'));
  assert.ok(has('palermo', 'Yoga', 'Oficina Palermo'));
  assert.ok(has('lucia', 'Lucía')); // acento suelto, como puede venir de iCloud
  assert.ok(!has('palermo', 'Yoga', null, undefined));
});

test('con varias palabras tienen que estar todas, aunque sea en campos distintos', () => {
  assert.ok(has('  lucia   taller ', 'Lucía Torres', 'Conclusiones del taller'));
  assert.ok(!has('lucia factura', 'Lucía Torres', 'Conclusiones del taller'));
});

test('sin palabras coincide todo', () => {
  assert.ok(has('   ', 'Yoga'));
});

test('resalta las coincidencias sin perder ni cambiar el texto', () => {
  assert.deepEqual(splitMatches('Plan del REDISEÑO', searchWords('rediseno')), [{ text: 'Plan del ', hit: false }, { text: 'REDISEÑO', hit: true }]);
  const odd = '🎉 Fiesta de Íñigo <b>';
  const parts = splitMatches(odd, searchWords('inigo'));
  assert.equal(parts.map((p) => p.text).join(''), odd);
  assert.equal(parts.find((p) => p.hit).text, 'Íñigo');
  assert.deepEqual(splitMatches('', ['x']), []);
});
