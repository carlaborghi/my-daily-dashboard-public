-- My Daily Dashboard: usuarios con rol (usuario / admin) y datos separados por usuario.
-- Todo lo que existe hoy pasa a ser del admin. Corre en una sola transacción: si algo falla, no cambia nada.
-- El admin se crea sin mail ni contraseña: los toma en su primer ingreso (ADMIN_EMAIL + APP_PASSWORD, ver lib/users.js).

begin;

create table users (
  id bigint generated always as identity primary key,
  email text unique,                          -- en minúsculas; vacío solo en el admin sin reclamar
  name text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  password_hash text,                         -- scrypt con sal; nunca la contraseña
  must_change_password boolean not null default false,
  active boolean not null default true,
  failed_logins int not null default 0,       -- freno contra quien adivina contraseñas
  locked_until timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  check (password_hash is null or email is not null)
);
alter table users enable row level security;

insert into users (name, role) values ('Admin', 'admin');

-- Conexiones: una por usuario y proveedor
alter table connections add column user_id bigint references users (id) on delete cascade;
update connections set user_id = (select id from users where role = 'admin');
alter table connections alter column user_id set not null;
alter table connections drop constraint connections_pkey;
alter table connections add primary key (user_id, provider);

-- Resúmenes: uno por usuario y día
alter table digests add column user_id bigint references users (id) on delete cascade;
update digests set user_id = (select id from users where role = 'admin');
alter table digests alter column user_id set not null;
alter table digests drop constraint digests_pkey;
alter table digests add primary key (user_id, day);

-- Reglas de prioridad
alter table rules add column user_id bigint references users (id) on delete cascade;
update rules set user_id = (select id from users where role = 'admin');
alter table rules alter column user_id set not null;
alter table rules drop constraint rules_kind_value_key;
alter table rules add constraint rules_user_kind_value_key unique (user_id, kind, value);

-- Mails hechos / pospuestos
alter table mail_state add column user_id bigint references users (id) on delete cascade;
update mail_state set user_id = (select id from users where role = 'admin');
alter table mail_state alter column user_id set not null;
alter table mail_state drop constraint mail_state_pkey;
alter table mail_state add primary key (user_id, mail_id);

-- Ajustes (temas de Anthropic, etc.). El freno de login ahora vive en users.
delete from settings where key = 'login_guard';
alter table settings add column user_id bigint references users (id) on delete cascade;
update settings set user_id = (select id from users where role = 'admin');
alter table settings alter column user_id set not null;
alter table settings drop constraint settings_pkey;
alter table settings add primary key (user_id, key);

commit;
