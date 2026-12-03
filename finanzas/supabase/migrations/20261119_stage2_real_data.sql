begin;

do $$ begin
  create type movement_type as enum ('income','expense','transfer','investment_buy','investment_sell','yield','fee','adjustment');
exception when duplicate_object then null;
end $$;
do $$ begin
  create type account_type as enum ('cash','bank','wallet','broker','custom');
exception when duplicate_object then null;
end $$;
do $$ begin
  create type asset_type as enum ('crypto','cedear','stock','bond','fund','other');
exception when duplicate_object then null;
end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  base_currency char(3) not null default 'ARS' check (base_currency in ('ARS','USD')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  movement_type movement_type not null,
  icon text,
  created_at timestamptz not null default now(),
  unique(user_id, name, movement_type)
);

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  account_type account_type not null default 'custom',
  currency char(3) not null check (currency in ('ARS','USD')),
  opening_balance numeric(20,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type movement_type not null,
  account_id uuid references public.accounts(id) on delete restrict,
  destination_account_id uuid references public.accounts(id) on delete restrict,
  category_id uuid references public.categories(id) on delete restrict,
  amount numeric(20,2) not null check (amount > 0),
  currency char(3) not null check (currency in ('ARS','USD')),
  description text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  source text not null default 'manual',
  check (type != 'transfer' or destination_account_id is not null),
  check (destination_account_id is null or account_id <> destination_account_id)
);

create table if not exists public.financial_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type asset_type not null,
  symbol text not null,
  name text not null,
  currency char(3) not null check (currency in ('ARS','USD')),
  created_at timestamptz not null default now(),
  unique(user_id, symbol)
);

create table if not exists public.investment_operations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.financial_assets(id) on delete restrict,
  account_id uuid not null references public.accounts(id) on delete restrict,
  movement_id uuid references public.movements(id) on delete restrict,
  type text not null check (type in ('buy','sell')),
  quantity numeric(30,12) not null check (quantity > 0),
  unit_price numeric(20,8) not null check (unit_price >= 0),
  costs numeric(20,2) not null default 0 check (costs >= 0),
  currency char(3) not null check (currency in ('ARS','USD')),
  occurred_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.exchange_rates (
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
  default_categories text[] := array['Alimentación','Transporte','Vivienda','Salud','Entretenimiento','Otros'];
  category_name text;
begin
  insert into public.profiles(id) values (new.id) on conflict(id) do nothing;
  foreach category_name in array default_categories loop
    insert into public.categories(user_id,name,movement_type)
    values (new.id,category_name,'expense') on conflict do nothing;
  end loop;
  insert into public.categories(user_id,name,movement_type) values
    (new.id,'Sueldo','income'), (new.id,'Ventas','income'), (new.id,'Rendimientos','yield')
  on conflict do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.validate_movement() returns trigger language plpgsql security invoker set search_path = public as $$
declare
  source_account public.accounts%rowtype;
  destination_account public.accounts%rowtype;
begin
  if new.user_id <> auth.uid() then raise exception 'No puedes crear movimientos para otro usuario'; end if;
  if new.account_id is null then raise exception 'El movimiento requiere una cuenta'; end;
  select * into source_account from public.accounts where id=new.account_id and user_id=auth.uid();
  if not found then raise exception 'Cuenta de origen inválida'; end;
  if source_account.currency <> new.currency then raise exception 'La cuenta y el movimiento deben usar la misma moneda'; end;
  if new.type='transfer' then
    select * into destination_account from public.accounts where id=new.destination_account_id and user_id=auth.uid();
    if not found then raise exception 'Cuenta de destino inválida'; end;
    if destination_account.currency <> new.currency then raise exception 'Una transferencia debe usar cuentas con la misma moneda'; end;
  end if;
  return new;
end; $$;

drop trigger if exists movements_validate on public.movements;
create trigger movements_validate before insert or update on public.movements for each row execute function public.validate_movement();

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at=now(); return new; end; $$;
drop trigger if exists accounts_updated on public.accounts;
create trigger accounts_updated before update on public.accounts for each row execute function public.touch_updated_at();
drop trigger if exists movements_updated on public.movements;
create trigger movements_updated before update on public.movements for each row execute function public.touch_updated_at();
drop trigger if exists profiles_updated on public.profiles;
create trigger profiles_updated before update on public.profiles for each row execute function public.touch_updated_at();

create or replace view public.account_balances as
select
  a.id,
  a.user_id,
  a.name,
  a.account_type,
  a.currency,
  a.opening_balance,
  a.opening_balance + coalesce(sum(
    case
      when m.type='income' and m.account_id=a.id then m.amount
      when m.type='expense' and m.account_id=a.id then -m.amount
      when m.type='transfer' and m.account_id=a.id then -m.amount
      when m.type='transfer' and m.destination_account_id=a.id then m.amount
      when m.type='investment_buy' and m.account_id=a.id then -m.amount
      when m.type='investment_sell' and m.account_id=a.id then m.amount
      when m.type='yield' and m.account_id=a.id then m.amount
      when m.type='fee' and m.account_id=a.id then -m.amount
      when m.type='adjustment' and m.account_id=a.id then m.amount
      else 0
    end
  ),0) as balance,
  a.is_active
from public.accounts a
left join public.movements m on m.account_id=a.id or m.destination_account_id=a.id
group by a.id;

alter view public.account_balances set (security_invoker=true);
grant select on public.account_balances to authenticated;

commit;
