-- Run only in an isolated database after applying the migrations.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000401'), ('00000000-0000-0000-0000-000000000402');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000401', true);

do $$
declare
  owner_id uuid := auth.uid();
  cash uuid := '00000000-0000-0000-0000-000000000411';
  empty_account uuid := gen_random_uuid();
  empty_portfolio uuid := gen_random_uuid();
  portfolio uuid := '00000000-0000-0000-0000-000000000414';
  first_adjustment uuid := gen_random_uuid();
  second_adjustment uuid := gen_random_uuid();
  position public.investment_operations;
begin
  insert into public.accounts(id,user_id,name,currency,opening_balance)
    values (cash,owner_id,'Cuenta de prueba','USD',1000),(empty_account,owner_id,'Vacía','USD',0);
  insert into public.investment_portfolios(id,user_id,name)
    values (portfolio,owner_id,'Portfolio con historial'),(empty_portfolio,owner_id,'Vacío');

  if public.managed_entity_removal_blocker('account',cash) <> 'balance' then
    raise exception 'Una cuenta con saldo inicial debe mostrar el motivo del bloqueo';
  end if;
  begin
    delete from public.accounts where id = cash;
    raise exception 'Se pudo borrar una cuenta con saldo';
  exception when check_violation then null;
  end;

  update public.accounts set name='Cuenta corregida' where id=cash;
  update public.investment_portfolios set name='Portfolio corregido', description='Objetivo de prueba' where id=portfolio;
  if not exists (select 1 from public.accounts where id=cash and name='Cuenta corregida')
    or not exists (select 1 from public.investment_portfolios where id=portfolio and description='Objetivo de prueba')
  then raise exception 'Falló la edición'; end if;

  if public.adjust_account_balance(cash,1000,997.50,null,first_adjustment) <> 997.50
     or public.adjust_account_balance(cash,1000,997.50,null,first_adjustment) <> 997.50
  then raise exception 'El ajuste o su reintento fue incorrecto'; end if;
  if public.adjust_account_balance(cash,997.50,1001.25,'Diferencia',second_adjustment) <> 1001.25
  then raise exception 'No se aplicó el ajuste positivo'; end if;
  if (select count(*) from public.movements where account_id=cash and type='adjustment') <> 2
     or (select amount from public.movements where idempotency_key=first_adjustment) <> -2.50
     or (select amount from public.movements where idempotency_key=second_adjustment) <> 3.75
     or (select opening_balance from public.accounts where id=cash) <> 1000
  then raise exception 'El ajuste tiene que ser un movimiento separado con signo'; end if;
  begin
    perform public.adjust_account_balance(cash,1000,998,null,gen_random_uuid());
    raise exception 'Se aceptó un ajuste sobre un saldo desactualizado';
  exception when serialization_failure then null;
  end;
  begin
    update public.accounts set currency='ARS' where id=cash;
    raise exception 'Se cambió la moneda de una cuenta con historial';
  exception when check_violation then null;
  end;

  position := public.register_investment_entry('opening','crypto','BTC','Bitcoin','USD',
    .01,75000,0,portfolio,null,null,'2026-11-01T12:00:00Z',gen_random_uuid());

  update public.accounts set is_active=false where id=cash;
  update public.investment_portfolios set is_active=false where id=portfolio;
  if (select balance from public.account_balances where id=cash) <> 1001.25
     or not exists (select 1 from public.investment_operations where id=position.id and portfolio_id=portfolio)
  then raise exception 'Archivar debe conservar saldos y referencias'; end if;

  begin
    perform public.register_guided_movement('expense',cash,10,'USD');
    raise exception 'Se registró un gasto en una cuenta archivada';
  exception when check_violation then null;
  end;
  begin
    perform public.register_investment_entry('opening','crypto','ETH','Ethereum','USD',
      1,1000,0,portfolio,null,null,'2026-11-01T12:00:00Z',gen_random_uuid());
    raise exception 'Se asignó una posición nueva a un portfolio archivado';
  exception when check_violation then null;
  end;
  perform public.update_investment_operation(position.id,null,portfolio,.01,74000,0,null,'2026-11-01T12:00:00Z',null);
  if public.managed_entity_removal_blocker('portfolio',portfolio) <> 'investments'
     or public.managed_entity_removal_blocker('account',cash) <> 'movements'
  then raise exception 'Se perdió el historial de un registro archivado'; end if;
  begin
    perform public.delete_empty_managed_entity('portfolio',portfolio);
    raise exception 'Se eliminó un portfolio con una inversión';
  exception when check_violation then null;
  end;
  begin
    perform public.delete_empty_managed_entity('account',cash);
    raise exception 'Se eliminó una cuenta con movimientos';
  exception when check_violation then null;
  end;
  begin
    delete from public.investment_portfolios where id=portfolio;
    raise exception 'La eliminación directa soltó la referencia de la inversión';
  exception when foreign_key_violation then null;
  end;

  update public.accounts set is_active=true where id=cash;
  update public.investment_portfolios set is_active=true where id=portfolio;
  perform public.register_guided_movement('transfer',cash,1,'USD',
    p_destination_account_id=>empty_account);
  if public.managed_entity_removal_blocker('account',empty_account) <> 'movements' then
    raise exception 'Faltó verificar la cuenta de destino de la transferencia';
  end if;
  insert into public.accounts(user_id,name,currency) values (owner_id,'Sin movimientos','USD') returning id into empty_account;
  perform public.delete_empty_managed_entity('account',empty_account);
  perform public.delete_empty_managed_entity('portfolio',empty_portfolio);
  if exists (select 1 from public.accounts where id=empty_account)
     or exists (select 1 from public.investment_portfolios where id=empty_portfolio)
  then raise exception 'Una cuenta y un portfolio vacíos se deben poder eliminar'; end if;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000402', true);
do $$
begin
  if public.managed_entity_removal_blocker('account','00000000-0000-0000-0000-000000000411') <> 'missing'
     or public.managed_entity_removal_blocker('portfolio','00000000-0000-0000-0000-000000000414') <> 'missing'
  then raise exception 'Una sesión no debe ver los registros de otra'; end if;
  begin
    perform public.delete_empty_managed_entity('portfolio','00000000-0000-0000-0000-000000000414');
    raise exception 'Otra sesión pudo eliminar el portfolio';
  exception when no_data_found then null;
  end;
end;
$$;
rollback;
