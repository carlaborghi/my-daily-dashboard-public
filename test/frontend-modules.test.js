// Controla los módulos del front (public/assets/app.js y public/assets/js/): que cada import apunte a un
// archivo que existe, que lo importado esté exportado y se use, y que todas las páginas carguen app.js como módulo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';

const assets = resolve('public/assets');
const files = [join(assets, 'app.js'), ...readdirSync(join(assets, 'js'), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => join(assets, 'js', f))];
const source = (f) => readFileSync(f, 'utf8');

function exportsOf(file) {
  const src = source(file);
  const names = new Set([...src.matchAll(/^export (?:async )?(?:const|let|function) ([\w$]+)/gm)].map((m) => m[1]));
  for (const m of src.matchAll(/^export \{([^}]+)\}/gm)) m[1].split(',').forEach((n) => names.add(n.trim().split(/\s+as\s+/).pop()));
  return names;
}

test('cada import del front apunta a un archivo que existe y exporta lo pedido', () => {
  for (const file of files) {
    const src = source(file);
    for (const m of src.matchAll(/import\s*(?:\{([^}]*)\}\s*from\s*)?['"](\.[^'"]+)['"]/g)) {
      const target = resolve(dirname(file), m[2]);
      assert.ok(existsSync(target), `${file}: no existe ${m[2]}`);
      if (!m[1]) continue;
      const exported = exportsOf(target);
      for (const name of m[1].split(',').map((n) => n.trim()).filter(Boolean)) {
        assert.ok(exported.has(name), `${file}: ${m[2]} no exporta ${name}`);
      }
    }
    for (const m of src.matchAll(/import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      assert.ok(existsSync(resolve(dirname(file), m[1])), `${file}: no existe ${m[1]}`);
    }
  }
});

test('lo que se importa en el front se usa', () => {
  for (const file of files) {
    const src = source(file);
    for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from/g)) {
      const rest = src.replace(m[0], '');
      for (const name of m[1].split(',').map((n) => n.trim()).filter(Boolean)) {
        const re = new RegExp(`(^|[^\\w$.])${name.replace(/\$/g, '\\$')}([^\\w$]|$)`);
        assert.ok(re.test(rest), `${file}: importa ${name} y no lo usa`);
      }
    }
  }
});

test('cada página tiene su módulo y todas cargan app.js como módulo', () => {
  const app = source(join(assets, 'app.js'));
  for (const html of readdirSync('public').filter((f) => f.endsWith('.html'))) {
    const src = readFileSync(join('public', html), 'utf8');
    if (!src.includes('assets/app.js')) continue;
    assert.match(src, /<script type="module" src="assets\/app\.js"><\/script>/, `${html}: app.js tiene que cargarse con type="module"`);
    const page = src.match(/data-page="([^"]+)"/)?.[1];
    if (page === 'privacidad') continue; // pública y sin menú: no carga nada
    assert.match(app, new RegExp(`['"]?${page}['"]?: \\(\\) => import\\(`), `${html}: app.js no tiene módulo para «${page}»`);
  }
});
