-- Run once AFTER home-depot-checks.sql. Both stores share the EXISTING quota.
begin;
create table public.amazon_price_checks (
  id uuid primary key default gen_random_uuid(),
  asin text not null check (asin ~ '^[A-Z0-9]{10}$'),
  zipcode text not null check (zipcode ~ '^[0-9]{5}$'),
  day date not null,
  snapshot_id text,
  result jsonb,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (asin,zipcode,day)
);
alter table public.amazon_price_checks enable row level security;
revoke all on public.amazon_price_checks from public,anon,authenticated;
grant select,insert,update on public.amazon_price_checks to service_role;
create function public.reserve_amazon_price_check(product text, zip text, monthly_limit integer)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  today date := (now() at time zone 'UTC')::date;
  current_month date := date_trunc('month',now() at time zone 'UTC')::date;
  job public.amazon_price_checks;
  spent integer;
begin
  if product is null or product !~ '^[A-Z0-9]{10}$' or zip is null or zip !~ '^[0-9]{5}$' or monthly_limit is null or monthly_limit < 1 then
    raise exception 'Invalid Amazon reservation';
  end if;
  -- Same lock and counter as reserve_home_depot_check. Never double the budget.
  perform pg_catalog.pg_advisory_xact_lock(71463382);
  select * into job from public.amazon_price_checks where asin=product and zipcode=zip and day=today;
  if found then return jsonb_build_object('job',to_jsonb(job),'start',false); end if;
  insert into public.home_depot_usage(month) values(current_month) on conflict do nothing;
  select requests into spent from public.home_depot_usage where month=current_month;
  if spent >= least(monthly_limit,4000) then return null; end if;
  update public.home_depot_usage set requests=requests+1 where month=current_month;
  insert into public.amazon_price_checks(asin,zipcode,day) values(product,zip,today) returning * into job;
  return jsonb_build_object('job',to_jsonb(job),'start',true);
end;
$$;
revoke all on function public.reserve_amazon_price_check(text,text,integer) from public,anon,authenticated;
grant execute on function public.reserve_amazon_price_check(text,text,integer) to service_role;
commit;
