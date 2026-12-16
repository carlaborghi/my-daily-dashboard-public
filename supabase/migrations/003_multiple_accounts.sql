-- My Daily Dashboard: varias cuentas por proveedor (por ejemplo, más de un Gmail) y una etiqueta por cuenta.
-- Corre en una sola transacción: si algo falla, no cambia nada.

begin;

-- Cada conexión se identifica por usuario, proveedor y mail de la cuenta
update connections set email = lower(email) where email is not null;
delete from connections where email is null;
alter table connections alter column email set not null;
alter table connections drop constraint connections_pkey;
alter table connections add primary key (user_id, provider, email);

-- Etiqueta que elige cada usuario para reconocer los mails de esa cuenta
alter table connections add column label text check (label is null or char_length(label) between 1 and 20);
alter table connections add column label_color text check (label_color is null or label_color in ('violet', 'blue', 'cyan', 'pink', 'orange', 'gray'));

commit;
