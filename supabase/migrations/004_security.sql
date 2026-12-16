-- My Daily Dashboard: cierre de sesiones, freno de intentos por conexión y permisos mínimos.
-- Corre en una sola transacción: si algo falla, no cambia nada. Después: notify pgrst, 'reload schema';

begin;

-- Versión de las sesiones de cada usuario: al subirla, todas las cookies anteriores dejan de valer
-- (cambio o restablecimiento de contraseña, desactivación y «Cerrar sesión en todos los dispositivos»)
alter table users add column session_version int not null default 0;

-- Intentos de login fallidos por conexión. No se guarda la IP: solo una firma (HMAC) que no se puede revertir
create table login_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  at timestamptz not null default now()
);
create index login_attempts_ip_hash_at on login_attempts (ip_hash, at);
alter table login_attempts enable row level security;

-- Solo el servidor (service role) usa la base: los roles públicos de Supabase no tienen ningún permiso,
-- así las tablas siguen cerradas aunque algún día se desactive el RLS por error
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

commit;
