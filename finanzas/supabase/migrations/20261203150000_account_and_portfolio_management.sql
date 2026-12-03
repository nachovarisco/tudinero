begin;

alter table public.investment_portfolios
  add column if not exists description text,
  add column if not exists is_active boolean not null default true;
alter table public.investment_portfolios drop constraint if exists investment_portfolios_description_length;
alter table public.investment_portfolios
  add constraint investment_portfolios_description_length check (char_length(description) <= 160);

alter table public.investment_operations drop constraint if exists investment_operations_portfolio_id_fkey;
alter table public.investment_operations
  add constraint investment_operations_portfolio_id_fkey
  foreign key (portfolio_id) references public.investment_portfolios(id) on delete no action;

-- The existing balance view already adds the signed amount for adjustments.
alter table public.movements drop constraint if exists movements_positive_amount;
alter table public.movements
  add constraint movements_positive_amount check (
    (type = 'adjustment' and amount <> 0) or (type <> 'adjustment' and amount > 0)
  );

create or replace function public.guard_account_management()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null and old.opening_balance <> 0 then
      raise exception 'La cuenta tiene saldo inicial. Archivala para conservarlo.' using errcode = '23514';
    end if;
    return old;
  end if;
  if new.currency is distinct from old.currency and (
    exists (select 1 from public.movements where account_id = old.id or destination_account_id = old.id)
    or exists (select 1 from public.investment_operations where account_id = old.id)
  ) then
    raise exception 'La moneda de una cuenta con historial no se puede cambiar.' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_account_management on public.accounts;
create trigger guard_account_management before update of currency or delete on public.accounts
  for each row execute function public.guard_account_management();

create or replace function public.guard_investment_portfolio_assignment()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.portfolio_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.portfolio_id is not distinct from old.portfolio_id
     and new.user_id is not distinct from old.user_id then return new; end if;

  perform 1 from public.investment_portfolios
  where id = new.portfolio_id and user_id = new.user_id and is_active
  for share;
  if not found then raise exception 'Elegí un portfolio activo.' using errcode = '23514'; end if;
  return new;
end;
$$;

drop trigger if exists guard_investment_portfolio_assignment on public.investment_operations;
create trigger guard_investment_portfolio_assignment
  before insert or update of portfolio_id, user_id on public.investment_operations
  for each row execute function public.guard_investment_portfolio_assignment();

-- Another movement that touches an account waits while its adjustment is calculated.
-- Shared locks allow normal movements to continue concurrently.
create or replace function public.guard_movement_accounts()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  touched uuid[];
  account public.accounts%rowtype;
  check_source boolean;
  check_destination boolean;
begin
  if tg_op = 'DELETE' then
    touched := array[old.account_id, old.destination_account_id];
  elsif tg_op = 'INSERT' then
    touched := array[new.account_id, new.destination_account_id];
    check_source := true;
    check_destination := true;
  else
    touched := array[old.account_id, old.destination_account_id, new.account_id, new.destination_account_id];
    check_source := new.account_id is distinct from old.account_id or new.currency is distinct from old.currency
      or new.user_id is distinct from old.user_id;
    check_destination := new.destination_account_id is distinct from old.destination_account_id or new.user_id is distinct from old.user_id;
  end if;

  perform 1 from public.accounts where id = any(touched) order by id for share;
  if tg_op = 'DELETE' then return old; end if;
  if check_source and new.account_id is not null then
    select * into account from public.accounts where id = new.account_id and user_id = new.user_id;
    if not found or not account.is_active or account.currency <> new.currency then
      raise exception 'Elegí una cuenta activa en la moneda del movimiento.' using errcode = '23514';
    end if;
  end if;
  if check_destination and new.destination_account_id is not null then
    perform 1 from public.accounts where id = new.destination_account_id and user_id = new.user_id and is_active;
    if not found then raise exception 'Elegí una cuenta de destino activa.' using errcode = '23514'; end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_movement_accounts on public.movements;
create trigger guard_movement_accounts before insert or update or delete on public.movements
  for each row execute function public.guard_movement_accounts();

create or replace function public.adjust_account_balance(
  p_account_id uuid, p_expected_balance numeric, p_new_balance numeric, p_description text, p_idempotency_key uuid,
  p_occurred_at timestamptz default now()
) returns numeric language plpgsql security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  account public.accounts%rowtype;
  existing public.movements%rowtype;
  current_balance numeric;
begin
  if owner_id is null then raise exception 'Iniciá sesión para ajustar el saldo.'; end if;
  if p_idempotency_key is null or p_expected_balance is null or p_new_balance is null
     or abs(p_expected_balance) >= 'Infinity'::numeric or abs(p_new_balance) >= 'Infinity'::numeric
     or p_expected_balance <> round(p_expected_balance, 2) or p_new_balance <> round(p_new_balance, 2)
     or char_length(coalesce(p_description, '')) > 160 or p_occurred_at is null or not isfinite(p_occurred_at) then
    raise exception 'Revisá el saldo y el motivo del ajuste.';
  end if;

  select * into account from public.accounts
  where id = p_account_id and user_id = owner_id
  for update;
  if not found then raise exception 'No se encontró la cuenta.'; end if;

  select balance into current_balance from public.account_balances where id = account.id and user_id = owner_id;
  select * into existing from public.movements where user_id = owner_id and idempotency_key = p_idempotency_key;
  if found then
    if existing.type <> 'adjustment' or existing.account_id is distinct from account.id
       or existing.source <> 'balance_adjustment' then
      raise exception 'La referencia ya está asociada a otro movimiento.';
    end if;
    return current_balance;
  end if;
  if not account.is_active then raise exception 'Reactivá la cuenta antes de ajustar el saldo.'; end if;
  if current_balance is distinct from p_expected_balance then
    raise exception 'El saldo cambió. Volvé a cargar la cuenta y revisá la diferencia.' using errcode = '40001';
  end if;
  if current_balance = p_new_balance then return current_balance; end if;

  insert into public.movements(user_id, type, account_id, amount, currency, occurred_at, description, source, idempotency_key, metadata)
  values (owner_id, 'adjustment', account.id, p_new_balance - current_balance, account.currency, p_occurred_at,
    coalesce(nullif(btrim(p_description), ''), 'Ajuste de saldo'), 'balance_adjustment', p_idempotency_key,
    jsonb_build_object('previous_balance', current_balance, 'adjusted_balance', p_new_balance));
  return p_new_balance;
end;
$$;

revoke execute on function public.adjust_account_balance(uuid,numeric,numeric,text,uuid,timestamptz) from public, anon;
grant execute on function public.adjust_account_balance(uuid,numeric,numeric,text,uuid,timestamptz) to authenticated;

create or replace function public.managed_entity_removal_blocker(p_kind text, p_id uuid)
returns text language plpgsql stable security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  opening numeric;
begin
  if owner_id is null then raise exception 'Iniciá sesión para administrar tus registros.'; end if;
  if p_kind = 'account' then
    select opening_balance into opening from public.accounts where id = p_id and user_id = owner_id;
    if not found then return 'missing'; end if;
    if exists (select 1 from public.investment_operations where user_id = owner_id and account_id = p_id) then return 'investments'; end if;
    if exists (select 1 from public.movements where user_id = owner_id and (account_id = p_id or destination_account_id = p_id)) then return 'movements'; end if;
    if opening <> 0 then return 'balance'; end if;
  elsif p_kind = 'portfolio' then
    if not exists (select 1 from public.investment_portfolios where id = p_id and user_id = owner_id) then return 'missing'; end if;
    if exists (select 1 from public.investment_operations where user_id = owner_id and portfolio_id = p_id) then return 'investments'; end if;
  else
    raise exception 'Registro inválido.';
  end if;
  return null;
end;
$$;

create or replace function public.delete_empty_managed_entity(p_kind text, p_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  blocker text;
begin
  if owner_id is null then raise exception 'Iniciá sesión para administrar tus registros.'; end if;
  if p_kind = 'account' then
    perform 1 from public.accounts where id = p_id and user_id = owner_id for update;
  elsif p_kind = 'portfolio' then
    perform 1 from public.investment_portfolios where id = p_id and user_id = owner_id for update;
  else
    raise exception 'Registro inválido.';
  end if;

  blocker := public.managed_entity_removal_blocker(p_kind, p_id);
  if blocker = 'missing' then raise exception 'No se encontró el registro.' using errcode = 'P0002'; end if;
  if blocker is not null then raise exception 'El registro tiene saldo o historial. Podés archivarlo.' using errcode = '23514'; end if;
  if p_kind = 'account' then
    delete from public.accounts where id = p_id and user_id = owner_id;
  else
    delete from public.investment_portfolios where id = p_id and user_id = owner_id;
  end if;
end;
$$;

revoke execute on function public.managed_entity_removal_blocker from public, anon;
revoke execute on function public.delete_empty_managed_entity from public, anon;
grant execute on function public.managed_entity_removal_blocker to authenticated;
grant execute on function public.delete_empty_managed_entity to authenticated;

commit;
