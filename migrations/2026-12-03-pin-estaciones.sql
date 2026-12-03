-- Migración: PIN para abrir cada estación de la aventura.
-- Pégala completa en Supabase → SQL Editor → Run. Se puede correr más de una vez.
-- Es compatible con la web actual: las estaciones sin PIN (vacío) funcionan igual que antes.

-- PIN opcional para ABRIR la estación (vacío = no pide PIN). Lo escribe el
-- administrador y lo deja escondido en el lugar de la estación.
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
