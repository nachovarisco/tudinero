-- Run only in an isolated database after applying the migrations.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000201'), ('00000000-0000-0000-0000-000000000202');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000201', true);

do $$
declare
  owner_id uuid := auth.uid();
  usd uuid := '00000000-0000-0000-0000-000000000211';
  ars uuid := '00000000-0000-0000-0000-000000000212';
  opening_id uuid := '00000000-0000-0000-0000-000000000221';
  purchase_key uuid := '00000000-0000-0000-0000-000000000222';
  sale_key uuid := '00000000-0000-0000-0000-000000000223';
  opened public.investment_operations;
  bought public.investment_operations;
  retried public.investment_operations;
  sold public.investment_operations;
begin
  insert into public.accounts(id, user_id, name, currency, opening_balance)
  values (usd, owner_id, 'Dólares', 'USD', 2000), (ars, owner_id, 'Pesos', 'ARS', 2000);

  opened := public.register_investment_entry('opening','crypto','BTC','Bitcoin','USD',
    .01, 75000, 0, null, null, 'Ejemplo', '2026-11-01T12:00:00Z', opening_id);
  retried := public.register_investment_entry('opening','crypto','BTC','Bitcoin','USD',
    .01, 75000, 0, null, null, 'Ejemplo', '2026-11-01T12:00:00Z', opening_id);
  if opened.id <> retried.id or opened.quantity * opened.unit_price <> 750 or opened.movement_id is not null
     or (select balance from public.account_balances where id = usd) <> 2000
     or (select count(*) from public.movements where user_id = owner_id) <> 0
  then raise exception 'La apertura alteró el efectivo o se duplicó'; end if;

  begin
    perform public.register_investment_entry('opening','crypto','BTC','Bitcoin','USD',
      .012, 75000, 0, null, null, null, '2026-11-01T12:00:00Z', gen_random_uuid());
    raise exception 'Debía rechazar una segunda apertura de la misma posición';
  exception when raise_exception then
    if sqlerrm not like 'Ya hay una posición inicial%' then raise; end if;
  end;

  bought := public.register_investment_entry('buy','crypto','BTC','Bitcoin','USD',
    .02, 60000, 5, null, usd, 'Ejemplo', '2026-11-02T12:00:00Z', purchase_key);
  retried := public.register_investment_entry('buy','crypto','BTC','Bitcoin','USD',
    .02, 60000, 5, null, usd, 'Ejemplo', '2026-11-02T12:00:00Z', purchase_key);
  if bought.id <> retried.id or bought.movement_id is null
     or (select balance from public.account_balances where id = usd) <> 795
     or (select count(*) from public.movements where user_id = owner_id) <> 1
  then raise exception 'La compra debe descontar 1205 una sola vez'; end if;

  perform public.update_investment_operation(bought.id, usd, null, .02, 60000, 6, 1, '2026-11-02T12:00:00Z', 'Precio corregido');
  if (select amount from public.movements where id = bought.movement_id) <> 1206
  then raise exception 'La edición debe recalcular la compra'; end if;

  sold := public.register_investment_entry('sell','crypto','BTC','Bitcoin','USD',
    .025, 50000, 10, null, usd, null, '2026-11-03T12:00:00Z', sale_key);
  if (select amount from public.movements where id = sold.movement_id) <> 1240
  then raise exception 'La venta debe sumar sus ingresos netos y utilizar la posición inicial'; end if;

  begin
    perform public.register_investment_entry('sell','crypto','BTC','Bitcoin','ARS',
      .001, 50000, 0, null, ars, null, '2026-11-04T12:00:00Z', gen_random_uuid());
    raise exception 'Debía rechazar una venta en otra moneda';
  exception when raise_exception then
    if sqlerrm not like 'No hay cantidad suficiente%' then raise; end if;
  end;

  begin
    perform public.update_investment_operation(opened.id, null, null, .001, 75000, 0, null, '2026-11-01T12:00:00Z', null);
    raise exception 'Debía rechazar una edición que deja una venta sin respaldo';
  exception when raise_exception then
    if sqlerrm not like 'El cambio dejaría una venta%' then raise; end if;
  end;

  perform public.update_investment_operation(opened.id, null, null, .01, 74000, 0, null, '2026-11-01T12:00:00Z', null);
  update public.profiles set module_preferences = '{"investments":false,"includeInvestments":true}' where id = owner_id;
  update public.profiles set module_preferences = '{"investments":true,"includeInvestments":true}' where id = owner_id;
  if (select count(*) from public.investment_operations where user_id = owner_id) <> 3
     or (select balance from public.account_balances where id = usd) <> 2034
  then raise exception 'La corrección o el cambio de preferencias alteró registros o saldos'; end if;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000202', true);
do $$
begin
  if exists (select 1 from public.investment_operations) or exists (select 1 from public.movements)
     or exists (select 1 from public.profiles where module_preferences is not null)
  then raise exception 'El segundo usuario no debe ver los datos del primero'; end if;
end;
$$;
rollback;
