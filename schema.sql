-- =====================================================================
-- Mural de cumpleaños · esquema de Supabase
--
-- Cómo usarlo:
--   1. Supabase → SQL Editor → New query → pega TODO este archivo → Run.
--   2. Authentication → Users → Add user (tu correo y una contraseña larga).
--   3. Vuelve al SQL Editor, cambia el correo del PASO 6 (al final) por el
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
--   · Aventura: las estaciones y sus respuestas están en una tabla cerrada al
--     público; la página solo puede preguntarle a 4 funciones (3 de estaciones y la sorpresa final, que solo se entrega al completar todas) que validan
--     la respuesta dentro de la base de datos. Las fotos de evidencia van a
--     un bucket privado que solo ve el administrador.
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


-- ---------- PASO 5 · Aventura (estaciones con QR) ----------

-- Las estaciones, con sus acertijos y RESPUESTAS, viven en una tabla que el
-- público NO puede leer (el repositorio es público y las respuestas no
-- pueden estar en el código). La página solo habla con tres funciones que
-- revisan todo dentro de la base de datos: adventure_map, adventure_open y
-- adventure_submit.
create table if not exists public.adventure_stations (
  id              uuid primary key default gen_random_uuid(),
  "position"      integer not null unique,
  title           text not null check (char_length(title) between 1 and 80),
  story           text not null default '' check (char_length(story) <= 1000),
  riddle          text not null default '' check (char_length(riddle) <= 600),
  hint            text not null default '' check (char_length(hint) <= 300),
  answers         text[] not null default '{}',
  evidence_prompt text not null default '' check (char_length(evidence_prompt) <= 300),
  success_message text not null default '' check (char_length(success_message) <= 600),
  -- Código secreto del QR de esta estación (32 caracteres al azar).
  token           text not null unique default replace(gen_random_uuid()::text, '-', ''),
  completed_at    timestamptz,
  evidence_path   text,
  created_at      timestamptz not null default now()
);

alter table public.adventure_stations enable row level security;
revoke all on public.adventure_stations from anon;
grant select, insert, update, delete on public.adventure_stations to authenticated;

drop policy if exists "adventure_admin_all" on public.adventure_stations;
create policy "adventure_admin_all"
  on public.adventure_stations for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Compara respuestas sin importar mayúsculas, tildes, espacios ni signos.
create or replace function public.adventure_normalize(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
    translate(lower(coalesce(t, '')),
              'áàäâéèëêíìïîóòöôúùüûñç',
              'aaaaeeeeiiiioooouuuunc'),
    '[^a-z0-9]', '', 'g');
$$;

-- ¿Ya completó todas las estaciones anteriores a esta posición?
create or replace function public.adventure_unlocked(p_position integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.adventure_stations
    where "position" < p_position and completed_at is null
  );
$$;
revoke all on function public.adventure_unlocked(integer) from public;

-- ¿Este texto es el código de alguna estación? (para permitir subir la foto)
create or replace function public.is_station_token(t text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.adventure_stations where token = t);
$$;
revoke all on function public.is_station_token(text) from public;
grant execute on function public.is_station_token(text) to anon, authenticated;

-- Mapa: posición y estado de cada estación. Las bloqueadas no muestran título.
create or replace function public.adventure_map()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'position', s."position",
    'status', case
      when s.completed_at is not null then 'completed'
      when public.adventure_unlocked(s."position") then 'open'
      else 'locked' end,
    'title', case
      when s.completed_at is not null or public.adventure_unlocked(s."position") then s.title
      else '???' end
  ) order by s."position"), '[]'::jsonb)
  from public.adventure_stations s;
$$;

-- Abre una estación con el código de su QR. Si ya fue completada, entrega
-- también el código de la siguiente (para volver a mostrar su QR).
create or replace function public.adventure_open(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.adventure_stations;
  nxt public.adventure_stations;
  total integer;
begin
  select * into s from public.adventure_stations where token = p_token;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if not public.adventure_unlocked(s."position") then
    return jsonb_build_object('error', 'locked');
  end if;

  select count(*) into total from public.adventure_stations;
  select * into nxt from public.adventure_stations
    where "position" > s."position" order by "position" limit 1;

  return jsonb_build_object(
    'position', s."position",
    'title', s.title,
    'story', s.story,
    'riddle', s.riddle,
    'hint', s.hint,
    'evidence_prompt', s.evidence_prompt,
    'completed', s.completed_at is not null,
    'success_message', case when s.completed_at is not null then s.success_message end,
    'next_token', case when s.completed_at is not null then nxt.token end,
    'is_last', nxt.id is null,
    'total', total
  );
end;
$$;

-- Envía la respuesta (y, cuando ya es correcta, la foto de evidencia).
--   · Sin foto: solo comprueba la respuesta ("need_evidence" = es correcta).
--   · Con foto: si la respuesta es correcta y la foto existe, completa la
--     estación y entrega el código de la siguiente.
create or replace function public.adventure_submit(p_token text, p_answer text, p_evidence text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.adventure_stations;
  nxt public.adventure_stations;
  answer_ok boolean;
begin
  select * into s from public.adventure_stations where token = p_token for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if not public.adventure_unlocked(s."position") then
    return jsonb_build_object('error', 'locked');
  end if;

  select * into nxt from public.adventure_stations
    where "position" > s."position" order by "position" limit 1;

  -- Ya completada: no se vuelve a pedir nada, solo se repite el resultado.
  if s.completed_at is not null then
    return jsonb_build_object('ok', true, 'already', true,
      'success_message', s.success_message,
      'next_token', nxt.token, 'is_last', nxt.id is null);
  end if;

  select exists (
    select 1 from unnest(s.answers) as a(x)
    where public.adventure_normalize(a.x) <> ''
      and public.adventure_normalize(a.x) = public.adventure_normalize(p_answer)
  ) into answer_ok;
  if not answer_ok then
    return jsonb_build_object('ok', false, 'error', 'wrong_answer');
  end if;

  if p_evidence is null or p_evidence = '' then
    return jsonb_build_object('ok', false, 'error', 'need_evidence');
  end if;
  -- La foto debe existir y haberse subido con el código de ESTA estación.
  if left(p_evidence, length(s.token) + 1) <> s.token || '/'
     or not exists (
       select 1 from storage.objects
       where bucket_id = 'evidencias' and name = p_evidence
     ) then
    return jsonb_build_object('ok', false, 'error', 'no_evidence');
  end if;

  update public.adventure_stations
     set completed_at = now(), evidence_path = p_evidence
   where id = s.id;

  return jsonb_build_object('ok', true, 'already', false,
    'success_message', s.success_message,
    'next_token', nxt.token, 'is_last', nxt.id is null);
end;
$$;

revoke all on function public.adventure_map() from public;
revoke all on function public.adventure_open(text) from public;
revoke all on function public.adventure_submit(text, text, text) from public;
grant execute on function public.adventure_map() to anon, authenticated;
grant execute on function public.adventure_open(text) to anon, authenticated;
grant execute on function public.adventure_submit(text, text, text) to anon, authenticated;

-- Bucket PRIVADO de evidencias (las fotos de la aventura no son públicas).
-- Solo se puede subir con el código de una estación, dentro de su carpeta;
-- solo el administrador puede verlas y borrarlas.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidencias', 'evidencias', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "evidencias_insert_station" on storage.objects;
create policy "evidencias_insert_station"
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'evidencias'
    and public.is_station_token((storage.foldername(name))[1])
  );

drop policy if exists "evidencias_select_admin" on storage.objects;
create policy "evidencias_select_admin"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'evidencias' and public.is_admin());

drop policy if exists "evidencias_delete_admin" on storage.objects;
create policy "evidencias_delete_admin"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'evidencias' and public.is_admin());

-- 4 estaciones de EJEMPLO (solo si la tabla está vacía). Cambia los acertijos,
-- las respuestas y los textos desde el panel: Administración → Aventura.
insert into public.adventure_stations
  ("position", title, story, riddle, hint, answers, evidence_prompt, success_message)
select * from (values
  (1, 'La primera estación',
      'Bienvenida, princesa. Tu aventura empieza aquí: cada estación guarda un acertijo y una sorpresa.',
      'EJEMPLO (cámbialo en el panel): Tengo manos pero no puedo aplaudir. ¿Qué soy?',
      'Marca las horas.', array['reloj'],
      'Toma una foto con un reloj.',
      '¡Muy bien! La siguiente estación te espera.'),
  (2, 'La segunda estación',
      'El camino sigue. Quien llega hasta aquí ya demostró que es muy lista.',
      'EJEMPLO (cámbialo en el panel): Cuanto más quitas, más grande me hago. ¿Qué soy?',
      'Se cava en la tierra.', array['agujero', 'un agujero', 'hoyo'],
      'Toma una foto de lo que encuentres en ese lugar.',
      '¡Increíble! Falta poco.'),
  (3, 'La tercera estación',
      'Casi llegas al final de la aventura.',
      'EJEMPLO (cámbialo en el panel): Siempre te sigo pero nunca me alcanzas. ¿Qué soy?',
      'Aparece cuando hay luz.', array['sombra', 'la sombra', 'mi sombra'],
      'Toma una foto de tu sombra.',
      '¡Lo lograste otra vez! Solo queda una estación.'),
  (4, 'La última estación',
      'Aquí termina el camino… y empieza la sorpresa.',
      'EJEMPLO (cámbialo en el panel): Hablo sin boca y escucho sin oídos. ¿Qué soy?',
      'Lo oyes en las montañas.', array['eco', 'el eco'],
      'Toma una foto en el lugar donde estás.',
      '¡Completaste la aventura! Te espera tu sorpresa 💗')
) as v("position", title, story, riddle, hint, answers, evidence_prompt, success_message)
where not exists (select 1 from public.adventure_stations);


-- ---------- PASO 5B · Sorpresa final (ticket de viaje + pistas) ----------
-- Una sola fila (id = 1). Está cerrada al público: la página solo puede pedirla
-- con adventure_final(), que la entrega únicamente cuando TODAS las estaciones
-- están completadas. Se edita desde admin-aventura.html.

create table if not exists public.adventure_final (
  id             integer primary key default 1 check (id = 1),
  passenger      text   not null default 'Pasajera VIP'   check (char_length(passenger) <= 60),
  flight_code    text   not null default 'AMOR-2026'      check (char_length(flight_code) <= 30),
  origin         text   not null default 'Medellín'       check (char_length(origin) <= 60),
  destinations   text[] not null default array['Paraguay','Argentina','Brasil'],
  departure      text   not null default '¡Es sorpresa! 🤫' check (char_length(departure) <= 80),
  gate           text   not null default '∞'              check (char_length(gate) <= 30),
  seat           text   not null default 'Junto a mí'     check (char_length(seat) <= 30),
  boarding_note  text   not null default 'Presenta este ticket y tu mejor sonrisa.' check (char_length(boarding_note) <= 200),
  clues_intro    text   not null default 'Tu equipaje de mano está escondido. Sigue las pistas 🎁' check (char_length(clues_intro) <= 300),
  clues          text[] not null default array['EJEMPLO: escribe aquí tu primera pista','EJEMPLO: segunda pista','EJEMPLO: la última pista te lleva al regalo'],
  final_message  text   not null default '' check (char_length(final_message) <= 600),
  updated_at     timestamptz not null default now()
);

alter table public.adventure_final enable row level security;
revoke all on public.adventure_final from anon;
grant select, insert, update, delete on public.adventure_final to authenticated;

drop policy if exists adventure_final_admin_all on public.adventure_final;
create policy adventure_final_admin_all on public.adventure_final
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

insert into public.adventure_final (id) values (1) on conflict (id) do nothing;

-- Devuelve la sorpresa solo si ya se completaron todas las estaciones.
create or replace function public.adventure_final()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  f public.adventure_final%rowtype;
begin
  if exists (select 1 from public.adventure_stations) is false
     or exists (select 1 from public.adventure_stations where completed_at is null) then
    return jsonb_build_object('error', 'locked');
  end if;
  select * into f from public.adventure_final where id = 1;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object(
    'passenger', f.passenger, 'flight_code', f.flight_code, 'origin', f.origin,
    'destinations', to_jsonb(f.destinations), 'departure', f.departure,
    'gate', f.gate, 'seat', f.seat, 'boarding_note', f.boarding_note,
    'clues_intro', f.clues_intro, 'clues', to_jsonb(f.clues),
    'final_message', f.final_message
  );
end;
$$;

revoke all on function public.adventure_final() from public;
grant execute on function public.adventure_final() to anon, authenticated;


-- ---------- PASO 5C · Fotos del carrusel de la portada ----------
-- Bucket público de imágenes (para que se vean sin iniciar sesión) y una tabla
-- con el orden y el pie de foto. Ver: cualquiera. Subir, ordenar y borrar: admins.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-inicio', 'fotos-inicio', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "fotos_inicio_insert_admin" on storage.objects;
create policy "fotos_inicio_insert_admin"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'fotos-inicio' and public.is_admin());

drop policy if exists "fotos_inicio_update_admin" on storage.objects;
create policy "fotos_inicio_update_admin"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'fotos-inicio' and public.is_admin())
  with check (bucket_id = 'fotos-inicio' and public.is_admin());

drop policy if exists "fotos_inicio_delete_admin" on storage.objects;
create policy "fotos_inicio_delete_admin"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'fotos-inicio' and public.is_admin());

create table if not exists public.home_photos (
  id          uuid primary key default gen_random_uuid(),
  "position"  integer not null default 0,
  photo_path  text not null check (char_length(photo_path) between 1 and 200),
  caption     text not null default '' check (char_length(caption) <= 120),
  created_at  timestamptz not null default now()
);

alter table public.home_photos enable row level security;
grant select on public.home_photos to anon, authenticated;
grant insert, update, delete on public.home_photos to authenticated;

drop policy if exists home_photos_read on public.home_photos;
create policy home_photos_read on public.home_photos
  for select to anon, authenticated using (true);

drop policy if exists home_photos_admin_write on public.home_photos;
create policy home_photos_admin_write on public.home_photos
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());


-- ---------- PASO 5D · Estadísticas del personaje ----------
-- La hoja de personaje que ve ella en personaje.html (Amor, Valentía, etc.).
-- Verlas: cualquiera. Crearlas, editarlas y borrarlas: admins (admin-personaje.html).
-- Valor de 0 a 100. Si la tabla está vacía se crean 4 de ejemplo para que las edites.

create table if not exists public.hero_stats (
  id          uuid primary key default gen_random_uuid(),
  "position"  integer not null default 0,
  icon        text not null default '⭐' check (char_length(icon) between 1 and 8),
  label       text not null check (char_length(label) between 1 and 30),
  value       integer not null default 50 check (value between 0 and 100),
  created_at  timestamptz not null default now()
);

alter table public.hero_stats enable row level security;
grant select on public.hero_stats to anon, authenticated;
grant insert, update, delete on public.hero_stats to authenticated;

drop policy if exists hero_stats_read on public.hero_stats;
create policy hero_stats_read on public.hero_stats
  for select to anon, authenticated using (true);

drop policy if exists hero_stats_admin_write on public.hero_stats;
create policy hero_stats_admin_write on public.hero_stats
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

insert into public.hero_stats ("position", icon, label, value)
select v.position, v.icon, v.label, v.value
from (values (0, '❤️', 'Amor', 100), (1, '😄', 'Alegría', 95), (2, '⚔️', 'Valentía', 90), (3, '✨', 'Magia', 88)) as v(position, icon, label, value)
where not exists (select 1 from public.hero_stats);


-- ---------- PASO 5E · PIN para abrir cada estación ----------
-- Cada estación puede pedir un PIN (lo escribes en admin-aventura y lo dejas
-- escondido en el lugar). Sin PIN, el QR abre directo como antes. Las funciones
-- de abrir y enviar se reemplazan por versiones que validan el PIN; las
-- anteriores (sin PIN) se borran para que no queden como puerta trasera.

-- Columna del PIN (vacío = la estación no pide PIN).
alter table public.adventure_stations
  add column if not exists pin text not null default '' check (char_length(pin) <= 30);

-- ¿El PIN escrito coincide con el de la estación? (sin PIN en la estación = siempre sí)
create or replace function public.adventure_pin_ok(station_pin text, given text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(station_pin, '') = ''
      or (public.adventure_normalize(given) <> ''
          and public.adventure_normalize(given) = public.adventure_normalize(station_pin));
$$;

-- Las versiones anteriores (sin PIN) se borran para que no queden como puerta trasera.
drop function if exists public.adventure_open(text);
drop function if exists public.adventure_submit(text, text, text);

create or replace function public.adventure_open(p_token text, p_pin text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.adventure_stations;
  nxt public.adventure_stations;
  total integer;
begin
  select * into s from public.adventure_stations where token = p_token;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if not public.adventure_unlocked(s."position") then
    return jsonb_build_object('error', 'locked');
  end if;
  -- Con PIN: sin él no se entrega nada de la estación (ni acertijo ni QR siguiente).
  if not public.adventure_pin_ok(s.pin, p_pin) then
    if coalesce(p_pin, '') = '' then
      return jsonb_build_object('error', 'pin_required', 'position', s."position");
    end if;
    perform pg_sleep(0.8);                      -- frena los intentos a ciegas
    return jsonb_build_object('error', 'wrong_pin', 'position', s."position");
  end if;

  select count(*) into total from public.adventure_stations;
  select * into nxt from public.adventure_stations
    where "position" > s."position" order by "position" limit 1;

  return jsonb_build_object(
    'position', s."position",
    'title', s.title,
    'story', s.story,
    'riddle', s.riddle,
    'hint', s.hint,
    'evidence_prompt', s.evidence_prompt,
    'completed', s.completed_at is not null,
    'success_message', case when s.completed_at is not null then s.success_message end,
    'next_token', case when s.completed_at is not null then nxt.token end,
    'is_last', nxt.id is null,
    'total', total
  );
end;
$$;

-- Envía la respuesta (y, cuando ya es correcta, la foto de evidencia).
--   · Sin foto: solo comprueba la respuesta ("need_evidence" = es correcta).
--   · Con foto: si la respuesta es correcta y la foto existe, completa la
--     estación y entrega el código de la siguiente.
create or replace function public.adventure_submit(p_token text, p_answer text, p_evidence text default null, p_pin text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.adventure_stations;
  nxt public.adventure_stations;
  answer_ok boolean;
begin
  select * into s from public.adventure_stations where token = p_token for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if not public.adventure_unlocked(s."position") then
    return jsonb_build_object('error', 'locked');
  end if;
  if not public.adventure_pin_ok(s.pin, p_pin) then
    if coalesce(p_pin, '') <> '' then perform pg_sleep(0.8); end if;
    return jsonb_build_object('ok', false, 'error', 'pin_required');
  end if;

  select * into nxt from public.adventure_stations
    where "position" > s."position" order by "position" limit 1;

  -- Ya completada: no se vuelve a pedir nada, solo se repite el resultado.
  if s.completed_at is not null then
    return jsonb_build_object('ok', true, 'already', true,
      'success_message', s.success_message,
      'next_token', nxt.token, 'is_last', nxt.id is null);
  end if;

  select exists (
    select 1 from unnest(s.answers) as a(x)
    where public.adventure_normalize(a.x) <> ''
      and public.adventure_normalize(a.x) = public.adventure_normalize(p_answer)
  ) into answer_ok;
  if not answer_ok then
    return jsonb_build_object('ok', false, 'error', 'wrong_answer');
  end if;

  if p_evidence is null or p_evidence = '' then
    return jsonb_build_object('ok', false, 'error', 'need_evidence');
  end if;
  -- La foto debe existir y haberse subido con el código de ESTA estación.
  if left(p_evidence, length(s.token) + 1) <> s.token || '/'
     or not exists (
       select 1 from storage.objects
       where bucket_id = 'evidencias' and name = p_evidence
     ) then
    return jsonb_build_object('ok', false, 'error', 'no_evidence');
  end if;

  update public.adventure_stations
     set completed_at = now(), evidence_path = p_evidence
   where id = s.id;

  return jsonb_build_object('ok', true, 'already', false,
    'success_message', s.success_message,
    'next_token', nxt.token, 'is_last', nxt.id is null);
end;
$$;

revoke all on function public.adventure_map() from public;
revoke all on function public.adventure_open(text, text) from public;
revoke all on function public.adventure_submit(text, text, text, text) from public;
revoke all on function public.adventure_pin_ok(text, text) from public;
grant execute on function public.adventure_map() to anon, authenticated;
grant execute on function public.adventure_open(text, text) to anon, authenticated;
grant execute on function public.adventure_submit(text, text, text, text) to anon, authenticated;
grant execute on function public.adventure_pin_ok(text, text) to anon, authenticated;

-- ---------- PASO 5F · Destino de la foto de cada felicitación ----------
-- Al aprobar una felicitación con foto, el admin decide qué pasa con la foto:
--   'carousel' = va al carrusel de la portada y NO sale en la tarjeta
--   'none'     = solo se queda el mensaje (la foto no se muestra en ningún lado)
--   'card'     = sale dentro de la tarjeta (como funcionaba antes; es el valor
--                de las tarjetas que ya existían)
-- Los invitados no pueden elegirlo (no está en sus columnas permitidas).
alter table public.birthday_cards
  add column if not exists photo_use text not null default 'card'
  check (photo_use in ('card', 'carousel', 'none'));


-- ---------- PASO 5G · Invitados: solo fotos (sin videos) ----------
-- El bucket de las felicitaciones deja de aceptar videos (y los archivos pesan
-- menos: las fotos ya se reducen en el celular). Los videos que ya se habían
-- subido siguen viéndose. Además, un invitado solo puede crear tarjetas con foto.
update storage.buckets
   set file_size_limit    = 10485760,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'felicitaciones';

drop policy if exists "cards_insert_guest" on public.birthday_cards;
create policy "cards_insert_guest"
  on public.birthday_cards for insert
  to anon, authenticated
  with check (
    approved = false
    and "position" = 0
    and (
      (video_path is null and media_type is null)
      or (video_path like 'felicitaciones/%' and media_type = 'image')
    )
  );


-- ---------- PASO 5H · Estaciones con PIN (sin QR) y sin foto de evidencia ----------
-- Ya no hay QR: ella escribe el PIN de la estación en la página y se abre.
-- Tampoco se pide foto: basta con acertar la respuesta. Los códigos internos
-- de las estaciones dejan de salir hacia el navegador (next_token = null).

create or replace function public.adventure_open(p_token text, p_pin text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.adventure_stations;
  nxt public.adventure_stations;
  total integer;
begin
  select * into s from public.adventure_stations where token = p_token;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if not public.adventure_unlocked(s."position") then
    return jsonb_build_object('error', 'locked');
  end if;
  -- Con PIN: sin él no se entrega nada de la estación (ni acertijo ni QR siguiente).
  if not public.adventure_pin_ok(s.pin, p_pin) then
    if coalesce(p_pin, '') = '' then
      return jsonb_build_object('error', 'pin_required', 'position', s."position");
    end if;
    perform pg_sleep(0.8);                      -- frena los intentos a ciegas
    return jsonb_build_object('error', 'wrong_pin', 'position', s."position");
  end if;

  select count(*) into total from public.adventure_stations;
  select * into nxt from public.adventure_stations
    where "position" > s."position" order by "position" limit 1;

  return jsonb_build_object(
    'position', s."position",
    'title', s.title,
    'story', s.story,
    'riddle', s.riddle,
    'hint', s.hint,
    'evidence_prompt', s.evidence_prompt,
    'completed', s.completed_at is not null,
    'success_message', case when s.completed_at is not null then s.success_message end,
    'next_token', null,
    'is_last', nxt.id is null,
    'total', total
  );
end;
$$;
grant execute on function public.adventure_open(text, text) to anon, authenticated;

create or replace function public.adventure_submit(p_token text, p_answer text, p_evidence text default null, p_pin text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.adventure_stations;
  nxt public.adventure_stations;
  answer_ok boolean;
begin
  select * into s from public.adventure_stations where token = p_token for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if not public.adventure_unlocked(s."position") then
    return jsonb_build_object('error', 'locked');
  end if;
  if not public.adventure_pin_ok(s.pin, p_pin) then
    if coalesce(p_pin, '') <> '' then perform pg_sleep(0.8); end if;
    return jsonb_build_object('ok', false, 'error', 'pin_required');
  end if;

  select * into nxt from public.adventure_stations
    where "position" > s."position" order by "position" limit 1;

  -- Ya completada: no se vuelve a pedir nada, solo se repite el resultado.
  if s.completed_at is not null then
    return jsonb_build_object('ok', true, 'already', true,
      'success_message', s.success_message,
      'next_token', null, 'is_last', nxt.id is null);
  end if;

  select exists (
    select 1 from unnest(s.answers) as a(x)
    where public.adventure_normalize(a.x) <> ''
      and public.adventure_normalize(a.x) = public.adventure_normalize(p_answer)
  ) into answer_ok;
  if not answer_ok then
    return jsonb_build_object('ok', false, 'error', 'wrong_answer');
  end if;

  update public.adventure_stations
     set completed_at = now()
   where id = s.id;

  return jsonb_build_object('ok', true, 'already', false,
    'success_message', s.success_message,
    'next_token', null, 'is_last', nxt.id is null);
end;
$$;
grant execute on function public.adventure_submit(text, text, text, text) to anon, authenticated;

-- Abre la estación cuyo PIN se escribió. Sin PIN configurado no se puede abrir.
create or replace function public.adventure_open_pin(p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.adventure_stations;
begin
  if public.adventure_normalize(p_pin) <> '' then
    select * into s from public.adventure_stations
     where public.adventure_normalize(pin) <> ''
       and public.adventure_normalize(pin) = public.adventure_normalize(p_pin)
     order by "position" limit 1;
  end if;
  if s.id is null then
    perform pg_sleep(0.8);                      -- frena los intentos a ciegas
    return jsonb_build_object('error', 'wrong_pin');
  end if;
  return public.adventure_open(s.token, p_pin) || jsonb_build_object('token', s.token);
end;
$$;
revoke all on function public.adventure_open_pin(text) from public;
grant execute on function public.adventure_open_pin(text) to anon, authenticated;

-- ---------- PASO 5I · Texto del juego de cada estación ----------
-- Cada estación puede traer un texto con "de qué trata el juego". Se muestra
-- cuando ella acierta el acertijo. Se escribe en admin-aventura.html.
-- También puede traer un video sorpresa (video_path) que SOLO se entrega cuando
-- la estación ya está completada: el nombre del archivo no sale antes.
alter table public.adventure_stations
  add column if not exists game text not null default '' check (char_length(game) <= 600);
alter table public.adventure_stations
  add column if not exists video_path text not null default '';   -- video sorpresa (bucket birthday-videos)

create or replace function public.adventure_open(p_token text, p_pin text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.adventure_stations;
  nxt public.adventure_stations;
  total integer;
begin
  select * into s from public.adventure_stations where token = p_token;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if not public.adventure_unlocked(s."position") then
    return jsonb_build_object('error', 'locked');
  end if;
  -- Con PIN: sin él no se entrega nada de la estación (ni acertijo ni QR siguiente).
  if not public.adventure_pin_ok(s.pin, p_pin) then
    if coalesce(p_pin, '') = '' then
      return jsonb_build_object('error', 'pin_required', 'position', s."position");
    end if;
    perform pg_sleep(0.8);                      -- frena los intentos a ciegas
    return jsonb_build_object('error', 'wrong_pin', 'position', s."position");
  end if;

  select count(*) into total from public.adventure_stations;
  select * into nxt from public.adventure_stations
    where "position" > s."position" order by "position" limit 1;

  return jsonb_build_object(
    'position', s."position",
    'title', s.title,
    'story', s.story,
    'riddle', s.riddle,
    'hint', s.hint,
    'game', s.game,
    'evidence_prompt', s.evidence_prompt,
    'completed', s.completed_at is not null,
    'success_message', case when s.completed_at is not null then s.success_message end,
    'video_path', case when s.completed_at is not null and s.video_path <> '' then s.video_path end,
    'next_token', null,
    'is_last', nxt.id is null,
    'total', total
  );
end;
$$;
grant execute on function public.adventure_open(text, text) to anon, authenticated;

create or replace function public.adventure_submit(p_token text, p_answer text, p_evidence text default null, p_pin text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.adventure_stations;
  nxt public.adventure_stations;
  answer_ok boolean;
begin
  select * into s from public.adventure_stations where token = p_token for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if not public.adventure_unlocked(s."position") then
    return jsonb_build_object('error', 'locked');
  end if;
  if not public.adventure_pin_ok(s.pin, p_pin) then
    if coalesce(p_pin, '') <> '' then perform pg_sleep(0.8); end if;
    return jsonb_build_object('ok', false, 'error', 'pin_required');
  end if;

  select * into nxt from public.adventure_stations
    where "position" > s."position" order by "position" limit 1;

  -- Ya completada: no se vuelve a pedir nada, solo se repite el resultado.
  if s.completed_at is not null then
    return jsonb_build_object('ok', true, 'already', true,
      'success_message', s.success_message,
      'video_path', case when s.video_path <> '' then s.video_path end,
      'next_token', null, 'is_last', nxt.id is null);
  end if;

  select exists (
    select 1 from unnest(s.answers) as a(x)
    where public.adventure_normalize(a.x) <> ''
      and public.adventure_normalize(a.x) = public.adventure_normalize(p_answer)
  ) into answer_ok;
  if not answer_ok then
    return jsonb_build_object('ok', false, 'error', 'wrong_answer');
  end if;

  update public.adventure_stations
     set completed_at = now()
   where id = s.id;

  return jsonb_build_object('ok', true, 'already', false,
    'success_message', s.success_message,
      'video_path', case when s.video_path <> '' then s.video_path end,
    'next_token', null, 'is_last', nxt.id is null);
end;
$$;
grant execute on function public.adventure_submit(text, text, text, text) to anon, authenticated;

-- ---------- PASO 5J · Foto en la sorpresa final ----------
-- La foto se guarda en el bucket de fotos (felicitaciones). Su nombre solo sale de
-- la base cuando ya se completaron todas las estaciones (adventure_final()).
alter table public.adventure_final
  add column if not exists photo_path text not null default '';

create or replace function public.adventure_final()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  f public.adventure_final%rowtype;
begin
  if exists (select 1 from public.adventure_stations) is false
     or exists (select 1 from public.adventure_stations where completed_at is null) then
    return jsonb_build_object('error', 'locked');
  end if;
  select * into f from public.adventure_final where id = 1;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object(
    'passenger', f.passenger, 'flight_code', f.flight_code, 'origin', f.origin,
    'destinations', to_jsonb(f.destinations), 'departure', f.departure,
    'gate', f.gate, 'seat', f.seat, 'boarding_note', f.boarding_note,
    'clues_intro', f.clues_intro, 'clues', to_jsonb(f.clues),
    'final_message', f.final_message,
    'photo_path', case when f.photo_path <> '' then f.photo_path end
  );
end;
$$;
revoke all on function public.adventure_final() from public;
grant execute on function public.adventure_final() to anon, authenticated;

-- ---------- PASO 6 · Tu usuario como administrador ----------
-- Hazlo DESPUÉS de crear el usuario en Authentication → Users.
-- Cambia el correo por el tuyo (el mismo con el que creaste el usuario).
-- Si ya lo hiciste antes, no hace falta repetirlo: no duplica nada.

insert into public.admins (user_id)
select id from auth.users
where email = 'TU_CORREO@ejemplo.com'
on conflict do nothing;

-- Para comprobar: debe salir 1 fila con tu correo.
-- select u.email from public.admins a join auth.users u on u.id = a.user_id;
