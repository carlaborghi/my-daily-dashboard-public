import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// El plan Hobby de Vercel permite hasta 12 funciones por deploy: cada archivo .js en api/ cuenta como una.
const MAX_FUNCTIONS = 12;

function countFunctions(dir) {
  return readdirSync(dir, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? countFunctions(join(dir, f.name)) : f.name.endsWith('.js') ? 1 : 0), 0);
}

test(`api/ tiene como máximo ${MAX_FUNCTIONS} funciones (límite del plan Hobby de Vercel)`, () => {
  const n = countFunctions(fileURLToPath(new URL('../api', import.meta.url)));
  assert.ok(n <= MAX_FUNCTIONS, `Hay ${n} funciones en api/: el deploy en Vercel va a fallar. Juntá endpoints en un mismo archivo (por ejemplo, GET/POST/DELETE).`);
});
