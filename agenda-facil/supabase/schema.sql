-- Agenda Fácil - esquema inicial para Supabase/PostgreSQL
-- Execute este arquivo uma vez no SQL Editor do Supabase.

create extension if not exists btree_gist;

-- Recursos reserváveis: sala física ou recurso do tipo horário
-- (por exemplo, "Atendimento - Profissional A").
create table public.resources (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null check (kind in ('room', 'time_slot')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Perfil mínimo para identificação na visão administrativa.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'Usuário',
  created_at timestamptz not null default now()
);

-- Papel não pode ser alterado pelo cliente. A promoção para admin é manual no SQL.
create table public.user_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'user' check (role in ('user', 'admin'))
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.resources (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  start_at timestamptz not null,
  end_at timestamptz not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  constraint bookings_valid_interval check (end_at > start_at),
  -- Intervalo semiaberto [início, fim): 09:00-10:00 não conflita com 10:00-11:00.
  -- A condição parcial libera automaticamente o intervalo quando status = cancelled.
  constraint bookings_no_overlap
    exclude using gist (
      resource_id with =,
      tstzrange(start_at, end_at, '[)') with &&
    ) where (status = 'confirmed')
);

create index bookings_user_start_idx
  on public.bookings (user_id, start_at desc);

create index bookings_resource_start_idx
  on public.bookings (resource_id, start_at)
  where status = 'confirmed';

-- Recursos de demonstração. Edite os nomes conforme o seu cenário.
insert into public.resources (name, kind) values
  ('Sala de reunião 1', 'room'),
  ('Sala de reunião 2', 'room'),
  ('Horário - Atendimento A', 'time_slot'),
  ('Horário - Atendimento B', 'time_slot')
on conflict (name) do nothing;

-- Cria automaticamente um perfil e o papel padrão quando um usuário se cadastra.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Usuário'
    )
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'user')
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Também provisiona contas que já existiam antes da instalação deste esquema.
insert into public.profiles (id, display_name)
select
  u.id,
  coalesce(
    nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'Usuário'
  )
from auth.users u
on conflict (id) do nothing;

insert into public.user_roles (user_id, role)
select u.id, 'user'
from auth.users u
on conflict (user_id) do nothing;

-- Helper usado pelas políticas de RLS. A tabela user_roles não pode ser
-- modificada pelo navegador; somente o proprietário do banco altera papéis.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
revoke all on function public.is_admin() from anon;
grant execute on function public.is_admin() to authenticated;

-- Retorna apenas os intervalos ocupados. Não revela título, proprietário ou ID.
-- Ao editar, o usuário pode ignorar apenas uma reserva que seja sua (ou ser admin).
create or replace function public.get_availability(
  p_start timestamptz,
  p_end timestamptz,
  p_ignore_booking_id uuid default null
)
returns table (
  resource_id uuid,
  start_at timestamptz,
  end_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Autenticação necessária.' using errcode = '42501';
  end if;

  if p_start is null or p_end is null or p_end <= p_start then
    raise exception 'Intervalo de consulta inválido.' using errcode = '22023';
  end if;

  if p_ignore_booking_id is not null and not exists (
    select 1
    from public.bookings b
    where b.id = p_ignore_booking_id
      and (b.user_id = (select auth.uid()) or public.is_admin())
  ) then
    raise exception 'Você não pode ignorar este agendamento.' using errcode = '42501';
  end if;

  return query
  select b.resource_id, b.start_at, b.end_at
  from public.bookings b
  where b.status = 'confirmed'
    and b.start_at < p_end
    and b.end_at > p_start
    and (p_ignore_booking_id is null or b.id <> p_ignore_booking_id)
  order by b.start_at;
end;
$$;

revoke all on function public.get_availability(timestamptz, timestamptz, uuid) from public;
revoke all on function public.get_availability(timestamptz, timestamptz, uuid) from anon;
grant execute on function public.get_availability(timestamptz, timestamptz, uuid) to authenticated;

-- RLS em todas as tabelas expostas pela API.
alter table public.resources enable row level security;
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.bookings enable row level security;

-- Permissões SQL: conceder somente as operações usadas pelo MVP.
revoke all on table public.resources from anon, authenticated;
revoke all on table public.profiles from anon, authenticated;
revoke all on table public.user_roles from anon, authenticated;
revoke all on table public.bookings from anon, authenticated;

grant select on table public.resources to authenticated;
grant select on table public.profiles to authenticated;
grant select on table public.user_roles to authenticated;
grant select on table public.bookings to authenticated;
grant insert (resource_id, user_id, title, start_at, end_at, status)
  on table public.bookings to authenticated;
grant update (resource_id, title, start_at, end_at, status)
  on table public.bookings to authenticated;

-- Recursos ativos são visíveis para usuários autenticados.
create policy "Authenticated users can read active resources"
on public.resources
for select to authenticated
using (is_active = true);

-- Cada usuário vê seu perfil; administradores veem todos para identificar reservas.
create policy "Users can read own profile and admins can read all"
on public.profiles
for select to authenticated
using (id = (select auth.uid()) or (select public.is_admin()));

-- O papel de um usuário só pode ser consultado por ele mesmo.
create policy "Users can read own role"
on public.user_roles
for select to authenticated
using (user_id = (select auth.uid()));

-- Usuário comum vê somente as próprias reservas; admin vê todas.
create policy "Users read own bookings and admins read all"
on public.bookings
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Um usuário só pode criar uma reserva em seu próprio nome.
create policy "Users create own bookings"
on public.bookings
for insert to authenticated
with check (user_id = (select auth.uid()));

-- Usuário pode editar/cancelar as próprias reservas; admin pode gerenciar todas.
create policy "Users update own bookings and admins update all"
on public.bookings
for update to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()))
with check (user_id = (select auth.uid()) or (select public.is_admin()));

-- IMPORTANTE: não há política/grant de DELETE. Cancelamentos são updates de status.
