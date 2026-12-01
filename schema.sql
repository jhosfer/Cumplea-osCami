-- =====================================================================
-- Mural de cumpleaños · esquema de Supabase
--
-- Cómo usarlo:
--   1. Supabase → SQL Editor → New query → pega TODO este archivo → Run.
--   2. Authentication → Users → Add user (tu correo y una contraseña larga).
--   3. Vuelve al SQL Editor, cambia el correo del PASO 4 (al final) por el
--      tuyo y ejecútalo: así tu usuario queda como administrador.
--
-- Se puede ejecutar más de una vez sin romper nada.
--
-- Seguridad: la "anon key" de config.js es pública por diseño. Lo que
-- protege los datos son las políticas RLS de abajo:
--   · Cualquiera puede VER las tarjetas y los videos (es un mural público).
--   · Solo los usuarios que están en la tabla `admins` pueden crear,
--     editar o borrar tarjetas, y subir o borrar videos.
--   · Nadie puede agregarse a `admins` desde el navegador: solo desde este
--     editor SQL.
-- =====================================================================


-- ---------- PASO 1 · Tablas ----------

create table if not exists public.birthday_cards (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 80),
  name        text not null default '' check (char_length(name) <= 80),
  message     text not null default '' check (char_length(message) <= 500),
  video_path  text,
  position    integer not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists birthday_cards_position_idx
  on public.birthday_cards (position, created_at);

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);


-- ---------- PASO 2 · Permisos (RLS) ----------

alter table public.birthday_cards enable row level security;
alter table public.admins         enable row level security;

-- ¿El usuario que hace la petición es administrador?
-- (security definer: puede leer `admins` sin que la política de `admins`
-- se vuelva a evaluar a sí misma.)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Privilegios de tabla (la RLS decide después quién puede qué fila).
grant select on public.birthday_cards to anon, authenticated;
grant insert, update, delete on public.birthday_cards to authenticated;
grant select on public.admins to authenticated;

-- Tarjetas: lectura pública, escritura solo de administradores.
drop policy if exists "cards_select_public" on public.birthday_cards;
create policy "cards_select_public"
  on public.birthday_cards for select
  to anon, authenticated
  using (true);

drop policy if exists "cards_insert_admin" on public.birthday_cards;
create policy "cards_insert_admin"
  on public.birthday_cards for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "cards_update_admin" on public.birthday_cards;
create policy "cards_update_admin"
  on public.birthday_cards for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "cards_delete_admin" on public.birthday_cards;
create policy "cards_delete_admin"
  on public.birthday_cards for delete
  to authenticated
  using (public.is_admin());

-- Admins: cada usuario solo puede ver si ÉL está en la lista.
-- No hay políticas de insert/update/delete: nadie se agrega desde la web.
drop policy if exists "admins_select_self" on public.admins;
create policy "admins_select_self"
  on public.admins for select
  to authenticated
  using (user_id = (select auth.uid()));


-- ---------- PASO 3 · Bucket de videos ----------

-- Público para que el <video> pueda reproducirse sin iniciar sesión.
-- Límite de 50 MB por archivo (el máximo del plan gratuito) y solo video.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'birthday-videos',
  'birthday-videos',
  true,
  52428800,
  array['video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Sin política de lectura: nadie puede LISTAR los archivos del bucket;
-- solo se reproducen con su link directo. Subir, cambiar y borrar: admins.
drop policy if exists "videos_insert_admin" on storage.objects;
create policy "videos_insert_admin"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'birthday-videos' and public.is_admin());

drop policy if exists "videos_update_admin" on storage.objects;
create policy "videos_update_admin"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'birthday-videos' and public.is_admin())
  with check (bucket_id = 'birthday-videos' and public.is_admin());

drop policy if exists "videos_delete_admin" on storage.objects;
create policy "videos_delete_admin"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'birthday-videos' and public.is_admin());


-- ---------- PASO 4 · Tu usuario como administrador ----------
-- Hazlo DESPUÉS de crear el usuario en Authentication → Users.
-- Cambia el correo por el tuyo (el mismo con el que creaste el usuario).
-- Si el correo no existe todavía, no pasa nada: inserta 0 filas.

insert into public.admins (user_id)
select id from auth.users
where email = 'TU_CORREO@ejemplo.com'
on conflict do nothing;

-- Para comprobar: debe salir 1 fila con tu correo.
-- select u.email from public.admins a join auth.users u on u.id = a.user_id;
