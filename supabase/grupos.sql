-- =====================================================================
--  Ranking Casino · GRUPOS
--  Ejecutar DESPUÉS de schema.sql (Supabase → SQL Editor → Run).
--  Se puede ejecutar varias veces sin romper nada.
--
--  · Cualquiera puede crear un grupo; se genera un código de 6 caracteres.
--  · Otros se unen con ese código. Un usuario puede estar en varios grupos.
--  · Solo ves las visitas de quienes comparten algún grupo contigo.
--  · El ranking entre grupos muestra solo totales (sin códigos ni detalles).
-- =====================================================================

create table if not exists public.grupos (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null check (char_length(nombre) between 3 and 30),
  codigo      text not null unique,
  creado_por  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.miembros (
  grupo_id   uuid not null references public.grupos (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  joined_at  timestamptz not null default now(),
  primary key (grupo_id, user_id)
);
create index if not exists miembros_user_idx on public.miembros (user_id);

-- Solo lectura directa; crear / unirse / salir se hace con las funciones de abajo
grant select on public.grupos   to authenticated;
grant select on public.miembros to authenticated;

alter table public.grupos   enable row level security;
alter table public.miembros enable row level security;

-- ---------------------------------------------------------------------
--  Funciones auxiliares (security definer: evitan recursión en RLS)
-- ---------------------------------------------------------------------
create or replace function public.mis_grupos()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select grupo_id from public.miembros where user_id = auth.uid();
$$;

create or replace function public.companeros()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select distinct m2.user_id
  from public.miembros m1
  join public.miembros m2 on m2.grupo_id = m1.grupo_id
  where m1.user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------
--  Políticas
-- ---------------------------------------------------------------------
drop policy if exists "ver mis grupos"            on public.grupos;
drop policy if exists "ver miembros de mis grupos" on public.miembros;
drop policy if exists "sesiones visibles"          on public.sesiones;  -- la antigua (todo visible)
drop policy if exists "sesiones de mis companeros" on public.sesiones;
drop policy if exists "ver mis sesiones"           on public.sesiones;

create policy "ver mis sesiones" on public.sesiones
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "ver mis grupos" on public.grupos
  for select to authenticated using (id in (select public.mis_grupos()));

create policy "ver miembros de mis grupos" on public.miembros
  for select to authenticated using (grupo_id in (select public.mis_grupos()));

create policy "sesiones de mis companeros" on public.sesiones
  for select to authenticated using (user_id in (select public.companeros()));

-- ---------------------------------------------------------------------
--  Crear grupo → devuelve el grupo con su código
-- ---------------------------------------------------------------------
create or replace function public.crear_grupo(p_nombre text)
returns public.grupos
language plpgsql security definer set search_path = ''
as $$
declare
  g public.grupos;
  v_codigo text;
begin
  if auth.uid() is null then raise exception 'Tienes que iniciar sesión'; end if;
  p_nombre := btrim(coalesce(p_nombre, ''));
  if char_length(p_nombre) not between 3 and 30 then
    raise exception 'El nombre del grupo debe tener entre 3 y 30 caracteres';
  end if;
  if (select count(*) from public.miembros where user_id = auth.uid()) >= 20 then
    raise exception 'Ya estás en 20 grupos, sal de alguno primero';
  end if;

  loop
    v_codigo := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    exit when not exists (select 1 from public.grupos where codigo = v_codigo);
  end loop;

  insert into public.grupos (nombre, codigo, creado_por)
  values (p_nombre, v_codigo, auth.uid())
  returning * into g;

  insert into public.miembros (grupo_id, user_id) values (g.id, auth.uid());
  return g;
end;
$$;

-- ---------------------------------------------------------------------
--  Unirse con código
-- ---------------------------------------------------------------------
create or replace function public.unirse_grupo(p_codigo text)
returns public.grupos
language plpgsql security definer set search_path = ''
as $$
declare
  g public.grupos;
begin
  if auth.uid() is null then raise exception 'Tienes que iniciar sesión'; end if;
  select * into g from public.grupos where codigo = upper(btrim(coalesce(p_codigo, '')));
  if not found then raise exception 'No existe ningún grupo con ese código'; end if;
  if (select count(*) from public.miembros where user_id = auth.uid()) >= 20 then
    raise exception 'Ya estás en 20 grupos, sal de alguno primero';
  end if;
  insert into public.miembros (grupo_id, user_id) values (g.id, auth.uid())
  on conflict do nothing;
  return g;
end;
$$;

-- ---------------------------------------------------------------------
--  Salir de un grupo (si se queda vacío, se borra)
-- ---------------------------------------------------------------------
create or replace function public.salir_grupo(p_grupo uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.miembros where grupo_id = p_grupo and user_id = auth.uid();
  delete from public.grupos g
   where g.id = p_grupo
     and not exists (select 1 from public.miembros m where m.grupo_id = p_grupo);
end;
$$;

-- ---------------------------------------------------------------------
--  Ranking entre grupos (solo totales). p_desde = null → desde siempre
-- ---------------------------------------------------------------------
drop function if exists public.ranking_grupos(date);
create or replace function public.ranking_grupos(p_desde date default null)
returns table (
  grupo_id    uuid,
  nombre      text,
  miembros    int,
  visitas     int,
  metido      numeric,
  total       numeric,
  soy_miembro boolean
)
language sql stable security definer set search_path = ''
as $$
  select g.id,
         g.nombre,
         (select count(*)::int from public.miembros x where x.grupo_id = g.id),
         count(s.id)::int,
         coalesce(sum(s.entrada), 0),
         coalesce(sum(s.resultado), 0),
         coalesce(bool_or(m.user_id = auth.uid()), false)
  from public.grupos g
  join public.miembros m on m.grupo_id = g.id
  left join public.sesiones s
         on s.user_id = m.user_id
        and (p_desde is null or s.fecha >= p_desde)
  where auth.uid() is not null
  group by g.id, g.nombre
  order by 6 desc;
$$;

-- Permisos de las funciones: solo usuarios con sesión iniciada
revoke execute on function public.mis_grupos()           from public, anon;
revoke execute on function public.companeros()           from public, anon;
revoke execute on function public.crear_grupo(text)      from public, anon;
revoke execute on function public.unirse_grupo(text)     from public, anon;
revoke execute on function public.salir_grupo(uuid)      from public, anon;
revoke execute on function public.ranking_grupos(date)   from public, anon;
grant  execute on function public.mis_grupos()           to authenticated;
grant  execute on function public.companeros()           to authenticated;
grant  execute on function public.crear_grupo(text)      to authenticated;
grant  execute on function public.unirse_grupo(text)     to authenticated;
grant  execute on function public.salir_grupo(uuid)      to authenticated;
grant  execute on function public.ranking_grupos(date)   to authenticated;

notify pgrst, 'reload schema';
