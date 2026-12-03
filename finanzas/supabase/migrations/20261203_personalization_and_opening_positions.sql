begin;

-- Existing buys, sales, IDs and cash movements stay in place.
alter table public.profiles add column if not exists module_preferences jsonb;

alter table public.investment_operations
  alter column account_id drop not null,
  add column if not exists platform text,
  add column if not exists calculated_cash boolean not null default false;
alter table public.investment_operations
  drop constraint if exists investment_operations_type,
  drop constraint if exists investment_operations_cash_link;
alter table public.investment_operations
  add constraint investment_operations_type check (type in ('opening','buy','sell')),
  add constraint investment_operations_cash_link check (
    (type = 'opening' and account_id is null and movement_id is null and costs = 0)
    or (type in ('buy','sell') and account_id is not null)
  );

create unique index if not exists investment_operations_opening_unique
  on public.investment_operations (user_id, asset_id, portfolio_id, currency) nulls not distinct
  where type = 'opening';

-- Lock the asset before examining holdings. One symbol can have positions in different currencies.
create or replace function public.lock_investment_asset(
  p_type public.asset_type, p_symbol text, p_name text, p_currency char(3)
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  asset public.financial_assets%rowtype;
begin
  if owner_id is null then raise exception 'Iniciá sesión para registrar la inversión'; end if;
  if p_type is null or nullif(btrim(p_symbol), '') is null or char_length(btrim(p_symbol)) > 32
     or nullif(btrim(p_name), '') is null or char_length(btrim(p_name)) > 120
     or p_currency is null or p_currency not in ('ARS','USD') then
    raise exception 'Revisá el activo y la moneda';
  end if;
  insert into public.financial_assets(user_id, type, symbol, name, currency)
  values (owner_id, p_type, upper(btrim(p_symbol)), btrim(p_name), p_currency)
  on conflict(user_id, symbol) do nothing;

  select * into asset from public.financial_assets
  where user_id = owner_id and symbol = upper(btrim(p_symbol))
  for update;
  if asset.type is distinct from p_type then
    raise exception 'Ese símbolo ya está registrado con otro tipo de activo';
  end if;
  return asset.id;
end;
$$;
revoke execute on function public.lock_investment_asset from public, anon;
grant execute on function public.lock_investment_asset to authenticated;

-- Preserve the RPC used by older builds and their historical cash amounts.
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
  p_idempotency_key uuid default null,
  p_portfolio_id uuid default null
) returns public.movements
language plpgsql security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  asset_id_value uuid;
  movement public.movements%rowtype;
  operation_id uuid := gen_random_uuid();
  operation_type text;
  operation_time timestamptz;
begin
  if owner_id is null then raise exception 'Iniciá sesión para registrar la inversión'; end if;
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended(owner_id::text || ':' || p_idempotency_key::text, 0));
    select * into movement from public.movements where user_id = owner_id and idempotency_key = p_idempotency_key;
    if found then
      if movement.type is distinct from p_movement_type or not exists (
        select 1 from public.investment_operations where user_id = owner_id and movement_id = movement.id
      ) then raise exception 'La referencia ya pertenece a otro movimiento'; end if;
      return movement;
    end if;
  end if;
  p_quantity := round(p_quantity, 12);
  p_unit_price := round(p_unit_price, 8);
  p_costs := round(p_costs, 2);
  p_amount := round(p_amount, 2);
  if p_movement_type is null or p_movement_type not in ('investment_buy','investment_sell')
     or p_asset_currency is distinct from p_currency
     or p_quantity is null or p_quantity <= 0 or p_quantity >= 'Infinity'::numeric
     or p_unit_price is null or p_unit_price < 0 or p_unit_price >= 'Infinity'::numeric
     or p_costs is null or p_costs < 0 or p_costs >= 'Infinity'::numeric
     or p_amount is null or p_amount <= 0 or p_amount >= 'Infinity'::numeric
     or p_occurred_at is null or not isfinite(p_occurred_at) then
    raise exception 'Revisá la cantidad, el precio, la comisión, la cuenta y la fecha';
  end if;
  if p_portfolio_id is not null then
    perform 1 from public.investment_portfolios where id = p_portfolio_id and user_id = owner_id for key share;
    if not found then raise exception 'Elegí una cartera válida'; end if;
  end if;
  asset_id_value := public.lock_investment_asset(p_asset_type, p_asset_symbol, p_asset_name, p_currency);
  operation_time := clock_timestamp();
  operation_type := case when p_movement_type = 'investment_buy' then 'buy' else 'sell' end;
  if operation_type = 'sell' and exists (
    select 1 from (
      select sum(quantity) over (order by occurred_at, created_at, id rows unbounded preceding) as balance
      from (
        select io.occurred_at, io.created_at, io.id, case when io.type = 'sell' then -io.quantity else io.quantity end as quantity
        from public.investment_operations io
        where io.user_id = owner_id and io.asset_id = asset_id_value and io.currency = p_currency
          and io.portfolio_id is not distinct from p_portfolio_id
        union all
        select p_occurred_at, operation_time, operation_id, -p_quantity
      ) as changes
    ) as holdings where balance < 0
  ) then raise exception 'No hay cantidad suficiente en esa cartera, moneda y fecha'; end if;

  movement := public.register_guided_movement(
    p_type => p_movement_type, p_account_id => p_account_id, p_amount => p_amount, p_currency => p_currency,
    p_description => p_description, p_occurred_at => p_occurred_at, p_idempotency_key => p_idempotency_key,
    p_metadata => jsonb_build_object('asset_id', asset_id_value, 'quantity', p_quantity,
      'unit_price', p_unit_price, 'costs', p_costs, 'portfolio_id', p_portfolio_id)
  );
  if movement.type is distinct from p_movement_type or movement.account_id is distinct from p_account_id
     or movement.currency is distinct from p_currency or exists (
       select 1 from public.investment_operations where user_id = owner_id and movement_id = movement.id
     ) then raise exception 'La referencia ya pertenece a otro movimiento'; end if;
  insert into public.investment_operations(
    id, user_id, asset_id, account_id, movement_id, type, quantity, unit_price, costs,
    currency, occurred_at, created_at, portfolio_id
  ) values (
    operation_id, owner_id, asset_id_value, p_account_id, movement.id, operation_type,
    p_quantity, p_unit_price, p_costs, p_currency, p_occurred_at, operation_time, p_portfolio_id
  );
  return movement;
end;
$$;
revoke execute on function public.register_investment_operation from public, anon;
grant execute on function public.register_investment_operation to authenticated;

create or replace function public.register_investment_entry(
  p_kind text, p_asset_type public.asset_type, p_symbol text, p_name text, p_currency char(3),
  p_quantity numeric, p_unit_price numeric, p_costs numeric, p_portfolio_id uuid, p_account_id uuid,
  p_platform text, p_occurred_at timestamptz, p_idempotency_key uuid
) returns public.investment_operations
language plpgsql security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  asset_id_value uuid;
  operation public.investment_operations%rowtype;
  movement public.movements%rowtype;
  amount_value numeric;
  operation_movement public.movement_type;
begin
  if owner_id is null then raise exception 'Iniciá sesión para registrar la inversión'; end if;
  if p_kind is null or p_kind not in ('opening','buy','sell') or p_idempotency_key is null
     or char_length(coalesce(p_platform, '')) > 80
     or p_occurred_at is null or not isfinite(p_occurred_at) then raise exception 'Revisá la operación y la fecha'; end if;
  p_quantity := round(p_quantity, 12);
  p_unit_price := round(p_unit_price, 8);
  p_costs := round(p_costs, 2);
  if p_quantity is null or p_quantity <= 0 or p_quantity >= 'Infinity'::numeric
     or p_unit_price is null or p_unit_price < 0 or p_unit_price >= 'Infinity'::numeric
     or p_costs is null or p_costs < 0 or p_costs >= 'Infinity'::numeric then
    raise exception 'Revisá la cantidad, el precio y la comisión';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text || ':' || p_idempotency_key::text, 0));
  select io.* into operation
  from public.investment_operations io
  left join public.movements cash on cash.id = io.movement_id and cash.user_id = owner_id
  where io.user_id = owner_id and (io.id = p_idempotency_key or cash.idempotency_key = p_idempotency_key);
  if found then
    if operation.type <> p_kind then raise exception 'La referencia ya pertenece a otra operación'; end if;
    return operation;
  end if;

  if p_kind = 'opening' then
    if p_account_id is not null or p_costs <> 0 then
      raise exception 'Una posición inicial se registra sin cuenta ni comisión';
    end if;
    if p_portfolio_id is not null then
      perform 1 from public.investment_portfolios where id = p_portfolio_id and user_id = owner_id for key share;
      if not found then raise exception 'Elegí una cartera válida'; end if;
    end if;
    asset_id_value := public.lock_investment_asset(p_asset_type, p_symbol, p_name, p_currency);
    if exists (select 1 from public.investment_operations where user_id = owner_id and asset_id = asset_id_value
      and type = 'opening' and currency = p_currency and portfolio_id is not distinct from p_portfolio_id
    ) then raise exception 'Ya hay una posición inicial para ese activo, cartera y moneda. Podés corregirla en Operaciones.'; end if;

    insert into public.investment_operations(
      id, user_id, asset_id, portfolio_id, type, quantity, unit_price, currency, occurred_at, platform
    ) values (
      p_idempotency_key, owner_id, asset_id_value, p_portfolio_id, 'opening', p_quantity,
      p_unit_price, p_currency, p_occurred_at, nullif(btrim(p_platform), '')
    ) returning * into operation;
  else
    amount_value := round(p_quantity * p_unit_price + case when p_kind = 'buy' then p_costs else -p_costs end, 2);
    operation_movement := case when p_kind = 'buy' then 'investment_buy' else 'investment_sell' end;
    movement := public.register_investment_operation(
      operation_movement, p_account_id, p_asset_type, p_symbol, p_name, p_currency,
      p_quantity, p_unit_price, p_costs, amount_value, p_currency,
      (case when p_kind = 'buy' then 'Compra de ' else 'Venta de ' end) || upper(btrim(p_symbol)),
      p_occurred_at, p_idempotency_key, p_portfolio_id
    );
    update public.investment_operations set platform = nullif(btrim(p_platform), ''), calculated_cash = true
    where movement_id = movement.id and user_id = owner_id returning * into operation;
  end if;
  return operation;
end;
$$;
revoke execute on function public.register_investment_entry from public, anon;
grant execute on function public.register_investment_entry to authenticated;

create or replace function public.update_investment_operation(
  p_operation_id uuid,
  p_account_id uuid,
  p_portfolio_id uuid,
  p_quantity numeric,
  p_unit_price numeric,
  p_costs numeric,
  p_amount numeric,
  p_occurred_at timestamptz,
  p_description text
) returns public.investment_operations
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  operation public.investment_operations%rowtype;
  operation_asset_id uuid;
  signed_quantity numeric;
begin
  if owner_id is null then raise exception 'Iniciá sesión para editar la operación'; end if;

  p_quantity := round(p_quantity, 12);
  p_unit_price := round(p_unit_price, 8);
  p_costs := round(p_costs, 2);
  p_amount := round(p_amount, 2);

  if p_quantity is null or p_quantity <= 0 or p_quantity >= 'Infinity'::numeric
     or p_unit_price is null or p_unit_price < 0 or p_unit_price >= 'Infinity'::numeric
     or p_costs is null or p_costs < 0 or p_costs >= 'Infinity'::numeric
     or p_occurred_at is null or not isfinite(p_occurred_at) then
    raise exception 'Revisá la cantidad, el precio, las comisiones, el importe y la fecha';
  end if;

  select asset_id into operation_asset_id
  from public.investment_operations
  where id = p_operation_id and user_id = owner_id;

  -- The register RPC takes the same lock before reading or updating holdings.
  perform 1 from public.financial_assets
  where id = operation_asset_id and user_id = owner_id
  for update;
  if not found then raise exception 'No se encontró la operación'; end if;

  select * into operation from public.investment_operations
  where id = p_operation_id and user_id = owner_id and asset_id = operation_asset_id
  for update;
  if not found then raise exception 'No se encontró la operación'; end if;

  if operation.type = 'opening' then
    if p_account_id is not null or p_amount is not null or p_costs <> 0 then
      raise exception 'Una posición inicial se corrige sin tocar el efectivo';
    end if;
    if exists (select 1 from public.investment_operations
      where user_id = owner_id and asset_id = operation.asset_id and type = 'opening' and id <> operation.id
        and currency = operation.currency and portfolio_id is not distinct from p_portfolio_id
    ) then raise exception 'Ya hay una posición inicial para ese activo, cartera y moneda'; end if;
  else
    if operation.calculated_cash then
      p_amount := round(p_quantity * p_unit_price + case when operation.type = 'buy' then p_costs else -p_costs end, 2);
    end if;
    if p_amount is null or p_amount <= 0 or p_amount >= 'Infinity'::numeric then
      raise exception 'Revisá el importe del movimiento';
    end if;
    perform 1 from public.accounts
    where id = p_account_id and user_id = owner_id and currency = operation.currency
      and (is_active or id = operation.account_id)
    for share;
    if not found then raise exception 'Elegí una cuenta válida en la moneda de la operación'; end if;
  end if;

  if p_portfolio_id is not null then
    perform 1 from public.investment_portfolios
    where id = p_portfolio_id and user_id = owner_id
    for key share;
    if not found then raise exception 'Elegí una cartera válida'; end if;
  end if;

  if p_quantity <> operation.quantity or p_portfolio_id is distinct from operation.portfolio_id
     or p_occurred_at is distinct from operation.occurred_at then
    signed_quantity := case when operation.type = 'sell' then -p_quantity else p_quantity end;

    if exists (
      select 1
      from (
        select sum(quantity) over (
          partition by portfolio_id order by occurred_at, created_at, id rows unbounded preceding
        ) as balance
        from (
          select io.portfolio_id, io.occurred_at, io.created_at, io.id,
            case when io.type = 'sell' then -io.quantity else io.quantity end as quantity
          from public.investment_operations io
          where io.user_id = owner_id and io.asset_id = operation.asset_id and io.id <> operation.id and io.currency = operation.currency
            and (io.portfolio_id is not distinct from operation.portfolio_id
              or io.portfolio_id is not distinct from p_portfolio_id)
          union all
          select p_portfolio_id, p_occurred_at, operation.created_at, operation.id, signed_quantity
        ) as operations
      ) as holdings
      where balance < 0
    ) then
      raise exception 'El cambio dejaría una venta sin cantidad suficiente del activo en su fecha y cartera';
    end if;
  end if;

  if operation.type <> 'opening' then
    if exists (
      select 1 from public.investment_operations
      where movement_id = operation.movement_id and user_id = owner_id and id <> operation.id
    ) then
      raise exception 'El movimiento está vinculado a más de una operación';
    end if;

    update public.movements
    set account_id = p_account_id,
        amount = p_amount,
        description = nullif(btrim(p_description), ''),
        occurred_at = p_occurred_at,
        updated_at = now(),
        metadata = metadata || jsonb_build_object(
          'asset_id', operation.asset_id, 'portfolio_id', p_portfolio_id,
          'quantity', p_quantity, 'unit_price', p_unit_price, 'costs', p_costs
        )
    where id = operation.movement_id and user_id = owner_id and currency = operation.currency
      and type = case when operation.type = 'buy' then 'investment_buy'::public.movement_type
                      else 'investment_sell'::public.movement_type end;
    if not found then raise exception 'No se encontró el movimiento de cuenta vinculado'; end if;
  end if;

  update public.investment_operations
  set account_id = p_account_id,
      portfolio_id = p_portfolio_id,
      quantity = p_quantity,
      unit_price = p_unit_price,
      costs = p_costs,
      occurred_at = p_occurred_at
  where id = operation.id and user_id = owner_id
  returning * into operation;

  return operation;
end;
$$;

revoke execute on function public.update_investment_operation from public, anon;
grant execute on function public.update_investment_operation to authenticated;

commit;
