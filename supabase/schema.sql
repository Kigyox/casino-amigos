-- =====================================================================
--  Ranking Casino · esquema de base de datos (Supabase / Postgres)
--  Pega todo este archivo en Supabase → SQL Editor → Run
--  Después ejecuta también supabase/grupos.sql
-- =====================================================================

-- Perfiles: un perfil por usuario registrado
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  created_at  timestamptz not null default now()
);

-- Visitas al casino: cada fila pertenece a un usuario
create table if not exists public.sesiones (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  fecha       date not null default current_date,
  lugar       text check (char_length(lugar) <= 60),
  entrada     numeric(12,2) not null check (entrada >= 0),
  salida      numeric(12,2) not null check (salida >= 0),
  resultado   numeric(12,2) generated always as (salida - entrada) stored,
  notas       text check (char_length(notas) <= 280),
  created_at  timestamptz not null default now()
);

create index if not exists sesiones_user_idx  on public.sesiones (user_id);
create index if not exists sesiones_fecha_idx on public.sesiones (fecha desc);

-- ---------------------------------------------------------------------
--  Permisos de tabla (los proyectos nuevos de Supabase no los dan solos)
--  Solo usuarios con sesión iniciada; las filas las filtra RLS (abajo).
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.sesiones to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ---------------------------------------------------------------------
--  Seguridad (Row Level Security)
--  · Cada uno ve sus visitas (las de sus compañeros de grupo: ver grupos.sql)
--  · Cada uno solo puede CREAR / EDITAR / BORRAR sus propias visitas
--  · Quien no ha iniciado sesión no ve nada
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.sesiones enable row level security;

drop policy if exists "perfiles visibles"    on public.profiles;
drop policy if exists "editar mi perfil"     on public.profiles;
drop policy if exists "sesiones visibles"    on public.sesiones;
drop policy if exists "ver mis sesiones"     on public.sesiones;
drop policy if exists "crear mis sesiones"   on public.sesiones;
drop policy if exists "editar mis sesiones"  on public.sesiones;
drop policy if exists "borrar mis sesiones"  on public.sesiones;

create policy "perfiles visibles" on public.profiles
  for select to authenticated using (true);

create policy "editar mi perfil" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "ver mis sesiones" on public.sesiones
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "crear mis sesiones" on public.sesiones
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "editar mis sesiones" on public.sesiones
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "borrar mis sesiones" on public.sesiones
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------
--  Al registrarse alguien, se crea su perfil automáticamente
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username)
  values (new.id, lower(new.raw_user_meta_data ->> 'username'));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
