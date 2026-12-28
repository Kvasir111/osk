-- Apply once after tracking-alerts.sql, before deploying the app update.
-- Claims are a secret kept from the list owner, and anonymous between givers.
begin;
-- Lists kept on someone's behalf (a child, for example). The manager is not the
-- recipient, so they may see and make claims. There is deliberately no UPDATE grant:
-- if owners could switch this on later, they could use it to reveal existing claims.
alter table public.wish_lists
  add column managed_for text check (managed_for is null or length(btrim(managed_for)) between 1 and 100);

create table public.wish_claims (
  id uuid primary key default gen_random_uuid(),
  -- Null once detached (wish deleted, moved to someone else, or taken over). The giver
  -- keeps the snapshot below, so a gift they already bought never silently disappears.
  item_id uuid unique references public.wish_items(id) on delete set null,
  giver_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid references auth.users(id) on delete set null,
  recipient_label text,
  name text not null,
  variant text not null,
  bought_at timestamptz,
  created_at timestamptz not null default now()
);
create index wish_claims_giver_idx on public.wish_claims(giver_id);
create index wish_claims_recipient_idx on public.wish_claims(recipient_id);
alter table public.wish_claims enable row level security;
-- No policies or browser grants: even counting rows would tell an owner something.
revoke all on public.wish_claims from public,anon,authenticated;
grant all on public.wish_claims to service_role;

-- Internal only. Takes an account ID because a claim holder's access is checked too.
create function private.can_claim_from(actor uuid, target uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select actor is not null and private.price_watch_access(actor,target)
    and exists(select 1 from public.wish_lists l where l.id=target and (l.owner_id<>actor or l.managed_for is not null));
$$;
revoke all on function private.can_claim_from(uuid,uuid) from public,anon,authenticated,service_role;

-- Other people's claims return only the wish ID. Names would reveal Secret Santa draws.
create function private.list_wish_claims()
returns table(item_id uuid,mine boolean,claim_id uuid,bought boolean,recipient_id uuid,recipient_label text,name text,variant text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
  select case when private.can_claim_from(c.giver_id,i.list_id) then c.item_id end,
    true,c.id,c.bought_at is not null,c.recipient_id,c.recipient_label,c.name,c.variant,c.created_at
  from public.wish_claims c left join public.wish_items i on i.id=c.item_id
  where c.giver_id=auth.uid()
  union all
  select c.item_id,false,null,null,null,null,null,null,null
  from public.wish_claims c join public.wish_items i on i.id=c.item_id
  where c.giver_id<>auth.uid() and private.can_claim_from(auth.uid(),i.list_id)
    and private.can_claim_from(c.giver_id,i.list_id);
$$;

create function private.claim_wish(target uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare wish public.wish_items; list public.wish_lists; held public.wish_claims; result uuid;
begin
  -- Locking the wish serializes simultaneous claims.
  select * into wish from public.wish_items where id=target for update;
  -- Access is decided before looking at claims, so an owner's attempt reveals nothing.
  if not found or not private.can_claim_from(auth.uid(),wish.list_id) or wish.status<>'active' then
    raise exception 'This wish cannot be claimed' using errcode='42501';
  end if;
  select * into held from public.wish_claims where item_id=target for update;
  if found then
    if held.giver_id=auth.uid() then return held.id; end if;
    if private.can_claim_from(held.giver_id,wish.list_id) then
      raise exception 'This wish is already taken' using errcode='23505';
    end if;
    update public.wish_claims set item_id=null where id=held.id;
  end if;
  select * into list from public.wish_lists where id=wish.list_id;
  insert into public.wish_claims(item_id,giver_id,recipient_id,recipient_label,name,variant)
    values(target,auth.uid(),list.owner_id,list.managed_for,wish.name,wish.variant) returning id into result;
  return result;
end;
$$;
create function private.set_claim_bought(target uuid, is_bought boolean) returns boolean
language sql security definer set search_path='' as $$
  with changed as (
    update public.wish_claims set bought_at=case when is_bought then coalesce(bought_at,now()) end
    where id=target and giver_id=auth.uid() returning 1
  ) select exists(select 1 from changed);
$$;
create function private.release_claim(target uuid) returns boolean
language sql security definer set search_path='' as $$
  with removed as (delete from public.wish_claims where id=target and giver_id=auth.uid() returning 1)
  select exists(select 1 from removed);
$$;

-- A wish moved to another person (or between a personal and a managed list) is no
-- longer the gift that was claimed, and must not expose the claim to its new owner.
create function private.detach_moved_claim() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.wish_lists a, public.wish_lists b where a.id=old.list_id and b.id=new.list_id
      and (a.owner_id<>b.owner_id or a.managed_for is distinct from b.managed_for)) then
    update public.wish_claims set item_id=null where item_id=new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.detach_moved_claim() from public,anon,authenticated,service_role;
create trigger detach_moved_claim after update of list_id on public.wish_items
  for each row when (old.list_id is distinct from new.list_id) execute function private.detach_moved_claim();

revoke all on function private.list_wish_claims(),private.claim_wish(uuid),private.set_claim_bought(uuid,boolean),private.release_claim(uuid) from public,anon;
grant execute on function private.list_wish_claims(),private.claim_wish(uuid),private.set_claim_bought(uuid,boolean),private.release_claim(uuid) to authenticated;
create function public.list_wish_claims()
returns table(item_id uuid,mine boolean,claim_id uuid,bought boolean,recipient_id uuid,recipient_label text,name text,variant text,created_at timestamptz)
language sql stable security invoker set search_path='' as $$ select * from private.list_wish_claims(); $$;
create function public.claim_wish(target uuid) returns uuid
language sql security invoker set search_path='' as $$ select private.claim_wish(target); $$;
create function public.set_claim_bought(target uuid, is_bought boolean) returns boolean
language sql security invoker set search_path='' as $$ select private.set_claim_bought(target,is_bought); $$;
create function public.release_claim(target uuid) returns boolean
language sql security invoker set search_path='' as $$ select private.release_claim(target); $$;
revoke all on function public.list_wish_claims(),public.claim_wish(uuid),public.set_claim_bought(uuid,boolean),public.release_claim(uuid) from public,anon;
grant execute on function public.list_wish_claims(),public.claim_wish(uuid),public.set_claim_bought(uuid,boolean),public.release_claim(uuid) to authenticated;
commit;
