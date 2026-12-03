-- Mis Finanzas — esquema inicial
-- Ejecutar en Supabase SQL Editor. Usa autenticación integrada de Supabase.

create extension if not exists pgcrypto;

create type movement_type as enum ('income','expense','transfer','investment_buy','investment_sell','yield','fee','adjustment');
create type account_type as enum ('cash','bank','wallet','broker','custom');
create type asset_type as enum ('crypto','cedear','stock','bond','fund','other');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  base_currency char(3) not null default 'ARS',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint valid_base_currency check (base_currency in ('ARS','USD'))
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  movement_type movement_type not null,
  icon text,
  created_at timestamptz not null default now(),
  unique(user_id, name, movement_type)
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  account_type account_type not null default 'custom',
  currency char(3) not null,
  opening_balance numeric(20,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint valid_account_currency check (currency in ('ARS','USD'))
);

create table public.movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type movement_type not null,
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
  constraint positive_amount check (amount > 0),
  constraint valid_movement_currency check (currency in ('ARS','USD')),
  constraint transfer_has_destination check (type != 'transfer' or destination_account_id is not null),
  constraint distinct_transfer_accounts check (destination_account_id is null or account_id <> destination_account_id)
);

create table public.financial_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type asset_type not null,
  symbol text not null,
  name text not null,
  currency char(3) not null,
  created_at timestamptz not null default now(),
  unique(user_id, symbol)
);

create table public.investment_operations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.financial_assets(id) on delete restrict,
  account_id uuid not null references public.accounts(id) on delete restrict,
  movement_id uuid references public.movements(id) on delete restrict,
  type text not null check (type in ('buy','sell')),
  quantity numeric(30,12) not null check (quantity > 0),
  unit_price numeric(20,8) not null check (unit_price >= 0),
  costs numeric(20,2) not null default 0 check (costs >= 0),
  currency char(3) not null,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  base_currency char(3) not null,
  quote_currency char(3) not null,
  rate numeric(20,8) not null check (rate > 0),
  observed_at timestamptz not null,
  source text not null default 'manual',
  created_at timestamptz not null default now(),
  unique(user_id, base_currency, quote_currency, observed_at)
);

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.accounts enable row level security;
alter table public.movements enable row level security;
alter table public.financial_assets enable row level security;
alter table public.investment_operations enable row level security;
alter table public.exchange_rates enable row level security;

create policy profiles_own on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy categories_own on public.categories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy accounts_own on public.accounts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy movements_own on public.movements for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy assets_own on public.financial_assets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy investment_operations_own on public.investment_operations for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy exchange_rates_own on public.exchange_rates for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id) values (new.id);
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
create trigger accounts_updated before update on public.accounts for each row execute function public.touch_updated_at();
create trigger movements_updated before update on public.movements for each row execute function public.touch_updated_at();
create trigger profiles_updated before update on public.profiles for each row execute function public.touch_updated_at();
