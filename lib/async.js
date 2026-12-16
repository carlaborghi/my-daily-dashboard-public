// Utilidades para correr varias tareas a la vez.

/**
 * Corre fn sobre cada elemento, con a lo sumo `limit` a la vez, y devuelve los resultados en orden.
 * Si fn tira un error, no arranca más tareas y lo devuelve.
 */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i], i);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Freno de uso: deja pasar hasta `max` pedidos por clave en cada ventana de tiempo. Devuelve una función (key, now) → ¿puede?
 * Vive en la memoria de cada instancia del servidor: alcanza para cortar un uso repetido, no es un límite exacto.
 */
export function rateLimit(max, windowMs) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    const ok = recent.length < max;
    if (ok) recent.push(now);
    hits.set(key, recent);
    return ok;
  };
}
