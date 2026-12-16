-- My Daily Dashboard: tablas de la etapa 1.
-- Solo las usa el servidor con la service role key; RLS activado y sin políticas = nadie más puede leerlas.

create table if not exists connections (
  provider text primary key,              -- 'google'
  email text,
  refresh_token_enc text not null,        -- cifrado con TOKEN_ENCRYPTION_KEY
  updated_at timestamptz not null default now()
);

create table if not exists digests (
  day date primary key,                   -- día local del resumen
  data jsonb not null,
  generated_at timestamptz not null default now()
);

create table if not exists rules (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('vip', 'later')),
  value text not null,
  created_at timestamptz not null default now(),
  unique (kind, value)
);

create table if not exists mail_state (
  mail_id text primary key,
  state text not null check (state in ('done', 'snoozed')),
  until date,                             -- para 'snoozed': vuelve a aparecer ese día
  updated_at timestamptz not null default now()
);

create table if not exists settings (
  key text primary key,
  value jsonb not null
);

alter table connections enable row level security;
alter table digests enable row level security;
alter table rules enable row level security;
alter table mail_state enable row level security;
alter table settings enable row level security;

-- Reglas iniciales de ejemplo (se pueden borrar desde Ajustes)
insert into rules (kind, value) values
  ('later', 'newsletter'),
  ('later', 'promociones')
on conflict do nothing;

insert into settings (key, value) values
  ('news_topics', '["Producto", "Investigación", "Anuncios", "Seguridad", "Políticas", "Impacto social", "Novedades"]')
on conflict do nothing;
