-- My Daily Dashboard: nueva regla de prioridad «Nunca urgente» (botón «No es urgente» en los mails).
-- Corre en una sola transacción: si algo falla, no cambia nada. Después: notify pgrst, 'reload schema';

begin;

alter table rules drop constraint if exists rules_kind_check;
alter table rules add constraint rules_kind_check check (kind in ('vip', 'later', 'not_urgent'));

commit;
