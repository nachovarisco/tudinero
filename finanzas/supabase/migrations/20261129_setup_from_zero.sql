begin;

create extension if not exists pgcrypto;

do $$ begin
  create type public.movement_type as enum ('income','expense','transfer','investment_buy','investment_sell','yield','fee','adjustment');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.account_type as enum ('cash','bank','wallet','broker','custom');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.asset_type as enum ('crypto','cedear','stock','bond','fund','other');
exception when duplicate_object then null;
end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  base_currency char(3) not null default 'ARS',
  onboarding_completed boolean not null default false,
  onboarding_answers jsonb not null default '{}'::jsonb,
  situation text,
  motivations text[] not null default '{}',
  goals text[] not null default '{}',
  category_usage jsonb not null default '{}'::jsonb,
  account_usage jsonb not null default '{}'::jsonb,
  recent_descriptions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_valid_base_currency check (base_currency in ('ARS','USD'))
);

alter table public.profiles add column if not exists display_name text;
alter table public.profiles add column if not exists base_currency char(3) not null default 'ARS';
alter table public.profiles add column if not exists onboarding_completed boolean not null default false;
alter table public.profiles add column if not exists onboarding_answers jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists situation text;
alter table public.profiles add column if not exists motivations text[] not null default '{}';
alter table public.profiles add column if not exists goals text[] not null default '{}';
alter table public.profiles add column if not exists category_usage jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists account_usage jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists recent_descriptions jsonb not null default '[]'::jsonb;
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  movement_type public.movement_type not null,
  icon text,
  usage_count integer not null default 0,
  is_custom boolean not null default false,
  created_at timestamptz not null default now(),
  unique(user_id, name, movement_type)
);

alter table public.categories add column if not exists usage_count integer not null default 0;
alter table public.categories add column if not exists is_custom boolean not null default false;

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  account_type public.account_type not null default 'custom',
  currency char(3) not null,
  opening_balance numeric(20,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accounts_valid_currency check (currency in ('ARS','USD'))
);

create table if not exists public.movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type public.movement_type not null,
  account_id uuid references public.accounts(id) on delete restrict,
  destination_account_id uuid references public.accounts(id) on delete restrict,
  category_id uuid references public.categories(id) on delete restrict,
  amount numeric(20,2) not null,
  currency char(3) not null,
  description text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  source text not null default 'manual',
  destination_amount numeric(20,2),
  exchange_rate numeric(20,8),
  exchange_source text,
  idempotency_key uuid,
  metadata jsonb not null default '{}'::jsonb,
  constraint movements_positive_amount check (amount > 0),
  constraint movements_valid_currency check (currency in ('ARS','USD')),
  constraint movements_transfer_destination check (type != 'transfer' or destination_account_id is not null),
  constraint movements_distinct_transfer_accounts check (destination_account_id is null or account_id <> destination_account_id)
);

alter table public.movements add column if not exists destination_amount numeric(20,2);
alter table public.movements add column if not exists exchange_rate numeric(20,8);
alter table public.movements add column if not exists exchange_source text;
alter table public.movements add column if not exists idempotency_key uuid;
alter table public.movements add column if not exists metadata jsonb not null default '{}'::jsonb;

create unique index if not exists movements_user_idempotency_unique
  on public.movements(user_id, idempotency_key)
  where idempotency_key is not null;

create table if not exists public.financial_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type public.asset_type not null,
  symbol text not null,
  name text not null,
  currency char(3) not null,
  created_at timestamptz not null default now(),
  constraint financial_assets_valid_currency check (currency in ('ARS','USD')),
  unique(user_id, symbol)
);

create table if not exists public.investment_operations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.financial_assets(id) on delete restrict,
  account_id uuid not null references public.accounts(id) on delete restrict,
  movement_id uuid references public.movements(id) on delete restrict,
  type text not null,
  quantity numeric(30,12) not null,
  unit_price numeric(20,8) not null,
  costs numeric(20,2) not null default 0,
  currency char(3) not null,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint investment_operations_type check (type in ('buy','sell')),
  constraint investment_operations_quantity check (quantity > 0),
  constraint investment_operations_price check (unit_price >= 0),
  constraint investment_operations_costs check (costs >= 0),
  constraint investment_operations_currency check (currency in ('ARS','USD'))
);

create table if not exists public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  base_currency char(3) not null,
  quote_currency char(3) not null,
  rate numeric(20,8) not null,
  observed_at timestamptz not null,
  source text not null default 'manual',
  created_at timestamptz not null default now(),
  constraint exchange_rates_positive check (rate > 0),
  unique(user_id, base_currency, quote_currency, observed_at)
);

alter table public.exchange_rates add column if not exists user_id uuid references auth.users(id) on delete cascade;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.accounts enable row level security;
alter table public.movements enable row level security;
alter table public.financial_assets enable row level security;
alter table public.investment_operations enable row level security;
alter table public.exchange_rates enable row level security;

drop policy if exists profiles_own on public.profiles;
create policy profiles_own on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists categories_own on public.categories;
create policy categories_own on public.categories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists accounts_own on public.accounts;
create policy accounts_own on public.accounts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists movements_own on public.movements;
create policy movements_own on public.movements for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists assets_own on public.financial_assets;
create policy assets_own on public.financial_assets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists investment_operations_own on public.investment_operations;
create policy investment_operations_own on public.investment_operations for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists exchange_rates_own on public.exchange_rates;
create policy exchange_rates_own on public.exchange_rates for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  expense_categories text[] := array['Alimentación','Transporte','Compras','Servicios','Salud','Entretenimiento','Otros'];
  category_name text;
begin
  insert into public.profiles(id) values (new.id) on conflict(id) do nothing;
  foreach category_name in array expense_categories loop
    insert into public.categories(user_id,name,movement_type)
    values (new.id,category_name,'expense') on conflict do nothing;
  end loop;
  insert into public.categories(user_id,name,movement_type) values
    (new.id,'Sueldo','income'),
    (new.id,'Trabajo extra','income'),
    (new.id,'Venta','income'),
    (new.id,'Rendimientos','yield')
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Backfill para el usuario actual y cualquier usuario existente.
do $$
declare
  existing_user record;
  expense_categories text[] := array['Alimentación','Transporte','Compras','Servicios','Salud','Entretenimiento','Otros'];
  category_name text;
begin
  for existing_user in select id from auth.users loop
    insert into public.profiles(id) values (existing_user.id) on conflict(id) do nothing;
    foreach category_name in array expense_categories loop
      insert into public.categories(user_id,name,movement_type)
      values (existing_user.id,category_name,'expense') on conflict do nothing;
    end loop;
    insert into public.categories(user_id,name,movement_type) values
      (existing_user.id,'Sueldo','income'),
      (existing_user.id,'Trabajo extra','income'),
      (existing_user.id,'Venta','income'),
      (existing_user.id,'Rendimientos','yield')
    on conflict do nothing;
  end loop;
end;
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_updated on public.profiles;
create trigger profiles_updated before update on public.profiles for each row execute function public.touch_updated_at();
drop trigger if exists accounts_updated on public.accounts;
create trigger accounts_updated before update on public.accounts for each row execute function public.touch_updated_at();
drop trigger if exists movements_updated on public.movements;
create trigger movements_updated before update on public.movements for each row execute function public.touch_updated_at();

create or replace function public.register_guided_movement(
  p_type public.movement_type,
  p_account_id uuid,
  p_amount numeric,
  p_currency char(3),
  p_destination_account_id uuid default null,
  p_category_id uuid default null,
  p_description text default null,
  p_occurred_at timestamptz default now(),
  p_destination_amount numeric default null,
  p_exchange_rate numeric default null,
  p_exchange_source text default null,
  p_metadata jsonb default '{}'::jsonb,
  p_idempotency_key uuid default null
) returns public.movements
language plpgsql
security invoker
set search_path = public
as $$
declare
  existing public.movements%rowtype;
  result public.movements%rowtype;
  source_account public.accounts%rowtype;
  destination_account public.accounts%rowtype;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesion'; end if;

  if p_idempotency_key is not null then
    select * into existing
    from public.movements
    where user_id = auth.uid() and idempotency_key = p_idempotency_key;
    if found then return existing; end if;
  end if;

  if p_amount <= 0 then raise exception 'El importe debe ser mayor que cero'; end if;

  select * into source_account
  from public.accounts
  where id = p_account_id and user_id = auth.uid();
  if not found then raise exception 'Cuenta invalida'; end if;
  if source_account.currency <> p_currency then raise exception 'La cuenta y el movimiento deben usar la misma moneda'; end if;

  if p_type = 'transfer' then
    if p_destination_account_id is null or p_destination_account_id = p_account_id then
      raise exception 'Elegi dos cuentas distintas';
    end if;

    select * into destination_account
    from public.accounts
    where id = p_destination_account_id and user_id = auth.uid();
    if not found then raise exception 'Cuenta de destino invalida'; end if;

    if source_account.currency = destination_account.currency then
      p_destination_amount := p_amount;
      p_exchange_rate := 1;
      p_exchange_source := 'Misma moneda';
    else
      if p_destination_amount is null or p_destination_amount <= 0 then
        if p_exchange_rate is null or p_exchange_rate <= 0 then
          raise exception 'Una transferencia entre monedas requiere importe destino o cotizacion explicita';
        end if;
        p_destination_amount := p_amount * p_exchange_rate;
      end if;
      if p_exchange_rate is null or p_exchange_rate <= 0 then
        p_exchange_rate := p_destination_amount / p_amount;
      end if;
    end if;
  end if;

  insert into public.movements(
    user_id, type, account_id, destination_account_id, category_id,
    amount, currency, description, occurred_at, source,
    destination_amount, exchange_rate, exchange_source,
    idempotency_key, metadata
  ) values (
    auth.uid(), p_type, p_account_id, p_destination_account_id, p_category_id,
    p_amount, p_currency, nullif(btrim(p_description), ''), p_occurred_at, 'guided',
    p_destination_amount, p_exchange_rate, p_exchange_source,
    p_idempotency_key, p_metadata
  ) returning * into result;

  if p_category_id is not null then
    update public.categories
    set usage_count = usage_count + 1
    where id = p_category_id and user_id = auth.uid();
  end if;

  update public.profiles
  set
    account_usage = coalesce(account_usage, '{}'::jsonb) || jsonb_build_object(p_account_id::text, coalesce((account_usage->>p_account_id::text)::integer, 0) + 1),
    category_usage = case
      when p_category_id is null then coalesce(category_usage, '{}'::jsonb)
      else coalesce(category_usage, '{}'::jsonb) || jsonb_build_object(p_category_id::text, coalesce((category_usage->>p_category_id::text)::integer, 0) + 1)
    end
  where id = auth.uid();

  return result;
end;
$$;

grant execute on function public.register_guided_movement to authenticated;

create or replace function public.register_investment_operation(
  p_movement_type public.movement_type,
  p_account_id uuid,
  p_asset_type public.asset_type,
  p_asset_symbol text,
  p_asset_name text,
  p_asset_currency char(3),
  p_quantity numeric,
  p_unit_price numeric,
  p_costs numeric,
  p_amount numeric,
  p_currency char(3),
  p_description text default null,
  p_occurred_at timestamptz default now(),
  p_idempotency_key uuid default null
) returns public.movements
language plpgsql
security invoker
set search_path = public
as $$
declare
  asset public.financial_assets%rowtype;
  movement public.movements%rowtype;
  operation_type text;
  current_quantity numeric;
begin
  if p_quantity <= 0 or p_unit_price < 0 or p_costs < 0 then raise exception 'Datos de inversion invalidos'; end if;
  if p_movement_type not in ('investment_buy','investment_sell') then raise exception 'Operacion de inversion invalida'; end if;

  operation_type := case when p_movement_type = 'investment_buy' then 'buy' else 'sell' end;

  insert into public.financial_assets(user_id, type, symbol, name, currency)
  values (auth.uid(), p_asset_type, upper(btrim(p_asset_symbol)), btrim(p_asset_name), p_asset_currency)
  on conflict(user_id, symbol) do update set name = excluded.name, type = excluded.type, currency = excluded.currency
  returning * into asset;

  if operation_type = 'sell' then
    select coalesce(sum(case when io.type = 'buy' then io.quantity else -io.quantity end), 0)
    into current_quantity
    from public.investment_operations io
    where io.user_id = auth.uid() and io.asset_id = asset.id;

    if coalesce(current_quantity, 0) < p_quantity then
      raise exception 'No tenes cantidad suficiente para esta venta';
    end if;
  end if;

  movement := public.register_guided_movement(
    p_movement_type,
    p_account_id,
    null,
    null,
    p_amount,
    p_currency,
    p_description,
    p_occurred_at,
    null,
    null,
    null,
    jsonb_build_object('asset_id', asset.id, 'quantity', p_quantity, 'unit_price', p_unit_price, 'costs', p_costs),
    p_idempotency_key
  );

  insert into public.investment_operations(
    user_id, asset_id, account_id, movement_id, type,
    quantity, unit_price, costs, currency, occurred_at
  ) values (
    auth.uid(), asset.id, p_account_id, movement.id, operation_type,
    p_quantity, p_unit_price, p_costs, p_currency, p_occurred_at
  );

  return movement;
end;
$$;

grant execute on function public.register_investment_operation to authenticated;

drop view if exists public.account_balances;

create view public.account_balances as
select
  a.id,
  a.user_id,
  a.name,
  a.account_type,
  a.currency,
  a.opening_balance,
  a.opening_balance + coalesce(sum(
    case
      when m.type = 'income' and m.account_id = a.id then m.amount
      when m.type = 'expense' and m.account_id = a.id then -m.amount
      when m.type = 'transfer' and m.account_id = a.id then -m.amount
      when m.type = 'transfer' and m.destination_account_id = a.id then coalesce(m.destination_amount, m.amount)
      when m.type = 'investment_buy' and m.account_id = a.id then -m.amount
      when m.type = 'investment_sell' and m.account_id = a.id then m.amount
      when m.type = 'yield' and m.account_id = a.id then m.amount
      when m.type = 'fee' and m.account_id = a.id then -m.amount
      when m.type = 'adjustment' and m.account_id = a.id then m.amount
      else 0
    end
  ), 0) as balance,
  a.is_active
from public.accounts a
left join public.movements m
  on m.account_id = a.id or m.destination_account_id = a.id
group by a.id, a.user_id, a.name, a.account_type, a.currency, a.opening_balance, a.is_active;

alter view public.account_balances set (security_invoker = true);
grant select on public.account_balances to authenticated;

commit;
