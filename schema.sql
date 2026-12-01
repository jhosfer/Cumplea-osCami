-- =====================================================================
-- Mural de cumpleaños · esquema de Supabase
--
-- Cómo usarlo:
--   1. Supabase → SQL Editor → New query → pega TODO este archivo → Run.
--   2. Authentication → Users → Add user (tu correo y una contraseña larga).
--   3. Vuelve al SQL Editor, cambia el correo del PASO 5 (al final) por el
--      tuyo y ejecútalo: así tu usuario queda como administrador.
--
-- Se puede ejecutar más de una vez sin romper nada (también si ya lo
-- habías corrido antes de que existieran las felicitaciones de invitados).
--
-- Seguridad: la "anon key" de config.js es pública por diseño. Lo que
-- protege los datos son las políticas RLS de abajo:
--   · Cualquiera puede VER las tarjetas APROBADAS y sus archivos.
--   · Cualquiera puede ENVIAR una felicitación, pero siempre entra como
--     "pendiente" (approved = false) y no se ve hasta que un administrador
--     la aprueba. Hay un tope de 100 pendientes a la vez.
--   · Solo los usuarios que están en la tabla `admins` pueden aprobar,
--     crear, editar o borrar tarjetas, y subir o borrar archivos de las
--     tarjetas oficiales.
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

-- Novedades (felicitaciones de invitados). Si la tabla ya existía, se
-- agregan las columnas; las tarjetas que ya tenías quedan como aprobadas.
alter table public.birthday_cards
  add column if not exists approved   boolean not null default true,
  add column if not exists media_type text check (media_type in ('video', 'image'));

update public.birthday_cards
   set media_type = 'video'
 where video_path is not null and media_type is null;

drop index if exists public.birthday_cards_position_idx;
create index if not exists birthday_cards_approved_position_idx
  on public.birthday_cards (approved, position, created_at);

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

-- Privilegios de tabla, lo mínimo necesario (la RLS decide después qué filas).
revoke all on public.birthday_cards from anon;
grant select on public.birthday_cards to anon;
-- Un invitado solo puede escribir estas columnas (no el id, la posición ni la fecha).
grant insert (title, name, message, video_path, media_type, approved)
  on public.birthday_cards to anon;

grant select, insert, update, delete on public.birthday_cards to authenticated;
grant select on public.admins to authenticated;

-- Tarjetas · lectura: el público solo ve las aprobadas; el admin ve todas.
drop policy if exists "cards_select_public" on public.birthday_cards;
create policy "cards_select_public"
  on public.birthday_cards for select
  to anon, authenticated
  using (approved);

drop policy if exists "cards_select_admin" on public.birthday_cards;
create policy "cards_select_admin"
  on public.birthday_cards for select
  to authenticated
  using (public.is_admin());

-- Tarjetas · un invitado solo puede crear una felicitación PENDIENTE, con
-- su archivo (si lo hay) dentro del bucket de invitados.
drop policy if exists "cards_insert_guest" on public.birthday_cards;
create policy "cards_insert_guest"
  on public.birthday_cards for insert
  to anon, authenticated
  with check (
    approved = false
    and "position" = 0
    and (
      (video_path is null and media_type is null)
      or (video_path like 'felicitaciones/%' and media_type is not null)
    )
  );

-- Tarjetas · el admin puede todo.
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

-- Tope de pendientes: si ya hay 100 sin aprobar, se rechazan más envíos
-- (evita que alguien llene la base de datos con basura).
create or replace function public.limit_pending_cards()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.approved = false
     and (select count(*) from public.birthday_cards where approved = false) >= 100 then
    raise exception 'cupo_pendientes_lleno';
  end if;
  return new;
end;
$$;

revoke all on function public.limit_pending_cards() from public;

drop trigger if exists limit_pending_cards on public.birthday_cards;
create trigger limit_pending_cards
  before insert on public.birthday_cards
  for each row execute function public.limit_pending_cards();

-- Admins: cada usuario solo puede ver si ÉL está en la lista.
-- No hay políticas de insert/update/delete: nadie se agrega desde la web.
drop policy if exists "admins_select_self" on public.admins;
create policy "admins_select_self"
  on public.admins for select
  to authenticated
  using (user_id = (select auth.uid()));


-- ---------- PASO 3 · Bucket de las tarjetas oficiales (admin) ----------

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


-- ---------- PASO 4 · Bucket de las felicitaciones de invitados ----------

-- Aquí suben los invitados (sin iniciar sesión): fotos y videos de hasta
-- 25 MB. El límite y los formatos los impone Supabase, no el navegador.
-- Los archivos son públicos por su link directo (que es un código al azar),
-- pero nadie puede listar el bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'felicitaciones',
  'felicitaciones',
  true,
  26214400,
  array['video/mp4', 'video/webm', 'video/quicktime',
        'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Invitados: solo pueden SUBIR (sin carpetas, sin reemplazar archivos).
drop policy if exists "felicitaciones_insert_guest" on storage.objects;
create policy "felicitaciones_insert_guest"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'felicitaciones' and name !~ '/');

-- Solo el admin puede borrar (al rechazar o eliminar una felicitación).
drop policy if exists "felicitaciones_delete_admin" on storage.objects;
create policy "felicitaciones_delete_admin"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'felicitaciones' and public.is_admin());


-- ---------- PASO 5 · Tu usuario como administrador ----------
-- Hazlo DESPUÉS de crear el usuario en Authentication → Users.
-- Cambia el correo por el tuyo (el mismo con el que creaste el usuario).
-- Si ya lo hiciste antes, no hace falta repetirlo: no duplica nada.

insert into public.admins (user_id)
select id from auth.users
where email = 'TU_CORREO@ejemplo.com'
on conflict do nothing;

-- Para comprobar: debe salir 1 fila con tu correo.
-- select u.email from public.admins a join auth.users u on u.id = a.user_id;
