---
name: new-source
description: Sumar una fuente de novedades nueva a My Daily Dashboard (un blog, changelog, release notes o feed que se lee sin login y sin IA). Usar cuando se pida «agregá las novedades de X», «sumá el blog/changelog de Y» o cualquier fuente nueva para la sección Novedades, Telegram o el aviso de fuentes caídas.
---

# Fuente de novedades nueva (My Daily Dashboard)

Las novedades salen de `lib/news.js` (decisión 2026-12-11: sin login y sin IA). Cada fuente es una clave (`snake_case`, en inglés), un parser puro y un fetcher. Todo lo demás (resumen, aviso de fuentes caídas, Telegram, pantallas) se alimenta de ahí.

## Antes de empezar

- Confirmar con Carla qué URL usar y que se lea **sin login y gratis**. Si la fuente pide API key paga o login, no seguir: avisar.
- Preferir el formato más estable: `.md` o RSS/Atom antes que HTML. Si hay que leer HTML (como el blog de Anthropic), el parser tiene que tolerar cambios chicos de estructura.
- Bajar una muestra real **una sola vez** y guardarla como fixture: `test/fixtures/<clave>.<md|html|xml>` (recortada a unas pocas entradas, sin datos personales).

## 1. Parser puro (`lib/news.js`)

- `export const <NOMBRE>_URL = '...'` junto a las otras URLs.
- `export function parse<Nombre>(text)` que devuelva novedades con esta forma (la misma que `parseChangelog`):

```js
{ title, summary, category, source: '<clave>', date: 'AAAA-MM-DD', url }
```

- Reusar los helpers que ya existen: `parseDate`, `categorize`, `clean`, `plain`, `cut`.
- Ordenar de la más nueva a la más vieja y descartar las que no tengan fecha.

## 2. Registrar la fuente (todo en la misma clave)

| Dónde | Qué agregar |
|---|---|
| `lib/news.js` → `SOURCES` | `<clave>: '<Nombre corto>'` (es la etiqueta de Telegram y del aviso de fuentes caídas) |
| `lib/news.js` → `NEWS_FETCHERS` | `<clave>: async (now = new Date()) => recent(parse<Nombre>(await fetchText(URL, '<Nombre>')), now, <tope>)` (`fetchText` ya tiene timeout de 20 s) |
| `public/assets/app.js` → `SOURCE_NAMES` | nombre largo para el estado de las fuentes |
| `public/assets/app.js` → `NEWS_SOURCES` | nombre corto del badge de cada novedad |
| `public/assets/app.js` → lista de fuentes de Conexiones (junto a «Changelog de Claude Code») | `{ name, kind: 'Novedades · …', key: '<clave>' }` |
| `README.md` | la fuente en la línea **Fuentes** |
| `CLAUDE.md` | sumarla a la decisión de «Novedades» si Carla lo pide como decisión (con fecha) |

No hace falta tocar el cron ni `collectDigest`: toman todas las claves de `NEWS_FETCHERS`, y el aviso de fuente caída 2 días seguidos (`trackSourceHealth`) la cubre sola.

## 3. Tests (`test/news.test.js`)

- Parsear el fixture y comprobar: cantidad de novedades, la primera (título, fecha, `source`, `url`) y que no haya sin fecha.
- Un caso con el formato roto o vacío que devuelva `[]` sin tirar error.
- Nunca pedir la URL real en los tests.
- Si cambió el demo, actualizar `test/fixtures/demo.js` para que se vea la fuente nueva.

## 4. Verificar

1. `npm test`.
2. Modo demo (`DEMO=1 APP_PASSWORD=demo SESSION_SECRET=$(openssl rand -hex 32) npm run dev`) y abrir http://localhost:3000 en Chrome: la novedad aparece con su badge y la fuente figura en Conexiones.
3. Una corrida real del fetcher desde la terminal, solo lectura, para confirmar que la URL responde y el parser encuentra entradas:
   `node -e "import('./lib/news.js').then(async (m) => console.log((await m.NEWS_FETCHERS['<clave>']()).slice(0, 3)))"`
4. Después del merge: al día siguiente, el estado de la fuente en Conexiones tiene que decir «Al día».
