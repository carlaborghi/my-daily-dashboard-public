import { listRules, addRule, deleteRule } from '../lib/db.js';
import { guard, json, body, targetUserId } from '../lib/http.js';
import { RULE_KINDS } from '../lib/priority.js';

// Reglas de prioridad del usuario (o de ?user=<id> si es admin).
export const GET = guard(async (request, me) => {
  const uid = await targetUserId(request, me);
  if (uid instanceof Response) return uid;
  return json({ rules: await listRules(uid) });
});

export const POST = guard(async (request, me) => {
  const uid = await targetUserId(request, me);
  if (uid instanceof Response) return uid;
  const { kind, value } = await body(request);
  const v = String(value || '').trim();
  if (!RULE_KINDS.includes(kind) || !v || v.length > 120) return json({ error: 'Escribí un nombre, mail o dominio.' }, 400);
  return json({ rule: await addRule(uid, kind, v) });
});

export const DELETE = guard(async (request, me) => {
  const uid = await targetUserId(request, me);
  if (uid instanceof Response) return uid;
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id)) return json({ error: 'Falta el id.' }, 400);
  await deleteRule(uid, id);
  return json({ ok: true });
});
