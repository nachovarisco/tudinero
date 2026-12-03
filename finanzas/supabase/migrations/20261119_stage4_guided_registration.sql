begin;

alter table public.profiles
  add column if not exists category_usage jsonb not null default '{}'::jsonb,
  add column if not exists account_usage jsonb not null default '{}'::jsonb,
  add column if not exists recent_descriptions jsonb not null default '[]'::jsonb;

alter table public.categories
  add column if not exists usage_count integer not null default 0,
  add column if not exists is_custom boolean not null default false;

alter table public.movements
  add column if not exists destination_amount numeric(20,2),
  add column if not exists exchange_rate numeric(20,8),
  add column if not exists exchange_source text,
  add column if not exists idempotency_key uuid,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

create unique index if not exists movements_user_idempotency_unique
  on public.movements(user_id, idempotency_key)
  where idempotency_key is not null;

create or replace function public.register_guided_movement(
  p_type movement_type,
  p_account_id uuid,
  p_destination_account_id uuid default null,
  p_category_id uuid default null,
  p_amount numeric,
  p_currency char(3),
  p_description text default null,
  p_occurred_at timestamptz default now(),
  p_destination_amount numeric default null,
  p_exchange_rate numeric default null,
  p_exchange_source text default null,
  p_metadata jsonb default '{}'::jsonb,
  p_idempotency_key uuid default null
) returns public.movements language plpgsql security invoker set search_path = public as $$
declare
  existing public.movements%rowtype;
  result public.movements%rowtype;
  source_account public.accounts%rowtype;
  destination_account public.accounts%rowtype;
begin
  if auth.uid() is null then raise exception 'Debés iniciar sesión'; end if;
  if p_idempotency_key is not null then
    select * into existing from public.movements
    where user_id=auth.uid() and idempotency_key=p_idempotency_key;
    if found then return existing; end if;
  end if;
  if p_amount <= 0 then raise exception 'El importe debe ser mayor que cero'; end if;
  select * into source_account from public.accounts where id=p_account_id and user_id=auth.uid();
  if not found then raise exception 'Cuenta inválida'; end if;

  if p_type='transfer' then
    if p_destination_account_id is null or p_destination_account_id=p_account_id then
      raise exception 'Elegí dos cuentas distintas';
    end if;
    select * into destination_account from public.accounts where id=p_destination_account_id and user_id=auth.uid();
    if not found then raise exception 'Cuenta de destino inválida'; end if;
    if source_account.currency=p_currency and destination_account.currency=p_currency then
      p_destination_amount := p_amount;
      p_exchange_rate := 1;
      p_exchange_source := 'Misma moneda';
    else
      if p_destination_amount is null or p_destination_amount <= 0 then
        if p_exchange_rate is null or p_exchange_rate <= 0 then
          raise exception 'Una transferencia entre monedas requiere importe destino o cotización';
        end if;
        p_destination_amount := p_amount*p_exchange_rate;
      end if;
      if p_exchange_rate is null or p_exchange_rate <= 0 then
        p_exchange_rate := p_destination_amount/p_amount;
      end;
    end if;
  else
    if source_account.currency<>p_currency then raise exception 'La cuenta y el movimiento deben usar la misma moneda'; end if;
  end if;

  insert into public.movements(
    user_id,type,account_id,destination_account_id,category_id,amount,currency,
    description,occurred_at,source,destination_amount,exchange_rate,exchange_source,
    idempotency_key,metadata
  ) values (
    auth.uid(),p_type,p_account_id,p_destination_account_id,p_category_id,p_amount,p_currency,
    nullif(btrim(p_description),''),p_occurred_at,'guided',p_destination_amount,p_exchange_rate,
    p_exchange_source,p_idempotency_key,p_metadata
  ) returning * into result;

  if p_category_id is not null then
    update public.categories set usage_count=usage_count+1
    where id=p_category_id and user_id=auth.uid();
  end if;

  update public.profiles set
    account_usage=(coalesce(account_usage,'{}'::jsonb)||jsonb_build_object(p_account_id::text, coalesce((account_usage->>p_account_id::text)::int,0)+1)),
    category_usage=case when p_category_id is null then coalesce(category_usage,'{}'::jsonb) else
      coalesce(category_usage,'{}'::jsonb)||jsonb_build_object(p_category_id::text, coalesce((category_usage->>p_category_id::text)::int,0)+1) end,
    recent_descriptions=case when coalesce(btrim(p_description),'')='' then coalesce(recent_descriptions,'[]'::jsonb)
      else (((coalesce(recent_descriptions,'[]'::jsonb)-jsonb_build_array(p_description))||jsonb_build_array(p_description))) end
  where id=auth.uid();

  return result;
end; $$;

grant execute on function public.register_guided_movement to authenticated;

create or replace function public.register_investment_operation(
  p_movement_type movement_type,
  p_account_id uuid,
  p_asset_type asset_type,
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
) returns public.movements language plpgsql security invoker set search_path = public as $$
declare
  asset public.financial_assets%rowtype;
  movement public.movements%rowtype;
  operation_type text;
  current_quantity numeric;
begin
  if p_quantity<=0 or p_unit_price<0 or p_costs<0 then raise exception 'Datos de inversión inválidos'; end if;
  if p_movement_type not in ('investment_buy','investment_sell') then raise exception 'Operación de inversión inválida'; end if;
  operation_type := case when p_movement_type='investment_buy' then 'buy' else 'sell' end;

  if operation_type='sell' then
    select coalesce(sum(case when type='buy' then quantity else -quantity end),0)
    into current_quantity
    from public.investment_operations
    where user_id=auth.uid() and asset_id=(select id from public.financial_assets where user_id=auth.uid() and symbol=upper(btrim(p_asset_symbol)));
    if coalesce(current_quantity,0) < p_quantity then
      raise exception 'No tenés cantidad suficiente para esta venta';
    end if;
  end if;

  insert into public.financial_assets(user_id,type,symbol,name,currency)
  values (auth.uid(),p_asset_type,upper(btrim(p_asset_symbol)),btrim(p_asset_name),p_asset_currency)
  on conflict(user_id,symbol) do update set name=excluded.name,type=excluded.type,currency=excluded.currency
  returning * into asset;

  movement := public.register_guided_movement(
    p_movement_type,p_account_id,null,null,p_amount,p_currency,p_description,p_occurred_at,
    null,null,null,jsonb_build_object('asset_id',asset.id,'quantity',p_quantity,'unit_price',p_unit_price,'costs',p_costs),p_idempotency_key
  );

  insert into public.investment_operations(
    user_id,asset_id,account_id,movement_id,type,quantity,unit_price,costs,currency,occurred_at
  ) values (
    auth.uid(),asset.id,p_account_id,movement.id,operation_type,p_quantity,p_unit_price,p_costs,p_currency,p_occurred_at
  );

  return movement;
end; $$;

grant execute on function public.register_investment_operation to authenticated;

create or replace view public.account_balances as
select
  a.id,a.user_id,a.name,a.account_type,a.currency,a.opening_balance,
  a.opening_balance + coalesce(sum(
    case
      when m.type='income' and m.account_id=a.id then m.amount
      when m.type='expense' and m.account_id=a.id then -m.amount
      when m.type='transfer' and m.account_id=a.id then -m.amount
      when m.type='transfer' and m.destination_account_id=a.id then coalesce(m.destination_amount,m.amount)
      when m.type='investment_buy' and m.account_id=a.id then -m.amount
      when m.type='investment_sell' and m.account_id=a.id then m.amount
      when m.type='yield' and m.account_id=a.id then m.amount
      when m.type='fee' and m.account_id=a.id then -m.amount
      when m.type='adjustment' and m.account_id=a.id then m.amount
      else 0
    end
  ),0) as balance,a.is_active
from public.accounts a
left join public.movements m on m.account_id=a.id or m.destination_account_id=a.id
group by a.id;

alter view public.account_balances set (security_invoker=true);
grant select on public.account_balances to authenticated;

commit;
