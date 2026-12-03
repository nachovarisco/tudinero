begin;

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
     or p_amount is null or p_amount <= 0 or p_amount >= 'Infinity'::numeric
     or p_occurred_at is null or not isfinite(p_occurred_at) then
    raise exception 'Revisá la cantidad, el precio, las comisiones, el importe y la fecha';
  end if;

  select asset_id into operation_asset_id
  from public.investment_operations
  where id = p_operation_id and user_id = owner_id;

  -- Registration locks this same asset through its upsert.
  perform 1 from public.financial_assets
  where id = operation_asset_id and user_id = owner_id
  for update;
  if not found then raise exception 'No se encontró la operación'; end if;

  select * into operation from public.investment_operations
  where id = p_operation_id and user_id = owner_id and asset_id = operation_asset_id
  for update;
  if not found then raise exception 'No se encontró la operación'; end if;

  perform 1 from public.accounts
  where id = p_account_id and user_id = owner_id and currency = operation.currency
    and (is_active or id = operation.account_id)
  for share;
  if not found then raise exception 'Elegí una cuenta válida en la moneda de la operación'; end if;

  if p_portfolio_id is not null then
    perform 1 from public.investment_portfolios
    where id = p_portfolio_id and user_id = owner_id
    for key share;
    if not found then raise exception 'Elegí una cartera válida'; end if;
  end if;

  if p_quantity <> operation.quantity or p_portfolio_id is distinct from operation.portfolio_id
     or p_occurred_at is distinct from operation.occurred_at then
    signed_quantity := case when operation.type = 'buy' then p_quantity else -p_quantity end;

    if exists (
      select 1
      from (
        select sum(quantity) over (
          partition by portfolio_id order by occurred_at, created_at, id rows unbounded preceding
        ) as balance
        from (
          select io.portfolio_id, io.occurred_at, io.created_at, io.id,
            case when io.type = 'buy' then io.quantity else -io.quantity end as quantity
          from public.investment_operations io
          where io.user_id = owner_id and io.asset_id = operation.asset_id and io.id <> operation.id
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
