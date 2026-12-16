/* Búsqueda por palabras clave: sin distinguir mayúsculas ni acentos. Funciones puras (las prueba test/search.test.js). */

// Letra por letra, para que cada posición coincida con la del texto original y se pueda resaltar
const plain = (s) => s.split('').map((c) => c.normalize('NFD')[0].toLowerCase()[0]).join('');
const text = (v) => String(v ?? '').normalize('NFC');

/** «Lucía  taller» → ['lucia', 'taller'] */
export const searchWords = (query) => plain(text(query)).split(/\s+/).filter(Boolean);

/** ¿Están todas las palabras en alguno de los campos? Sin palabras, coincide todo. */
export function matchesWords(words, ...fields) {
  const all = plain(fields.map(text).join('\n'));
  return words.every((w) => all.includes(w));
}

/** Parte un texto en tramos { text, hit } para resaltar las coincidencias. */
export function splitMatches(value, words) {
  const s = text(value);
  const p = plain(s);
  const on = new Array(s.length).fill(false);
  for (const w of words) for (let i = p.indexOf(w); i >= 0; i = p.indexOf(w, i + 1)) on.fill(true, i, i + w.length);
  const parts = [];
  for (let i = 0; i < s.length;) {
    let j = i;
    while (j < s.length && on[j] === on[i]) j++;
    parts.push({ text: s.slice(i, j), hit: on[i] });
    i = j;
  }
  return parts;
}
