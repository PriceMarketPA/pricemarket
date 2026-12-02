-- Phase 2A Online Deals foundation. File only: do not apply until the existing Supabase project is resumed and reviewed.
create schema if not exists commerce;
revoke all on schema commerce from public, anon, authenticated;
grant usage on schema commerce to service_role;

create table commerce.affiliate_networks (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(name) between 1 and 100),
  adapter_key text not null check (length(adapter_key) between 2 and 80),
  allowed_hosts text[] not null check (cardinality(allowed_hosts) between 1 and 25),
  tracking_mode text not null default 'none' check (tracking_mode in ('none', 'first_party_event')),
  max_data_age_hours integer not null default 24 check (max_data_age_hours between 1 and 720),
  terms_verified boolean not null default false,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table commerce.online_deals (
  id uuid primary key default gen_random_uuid(),
  network_id uuid not null references commerce.affiliate_networks(id) on delete restrict,
  external_offer_id text,
  dedupe_key text not null,
  title text not null check (length(title) between 1 and 160),
  description text not null default '' check (length(description) <= 500),
  retailer text not null check (length(retailer) between 1 and 100),
  category text not null check (category in ('Apparel','Automotive','Beauty & Personal Care','Electronics','Grocery','Home & Kitchen','Office','Sports & Outdoors','Toys & Games','Other')),
  current_price numeric(10,2) not null check (current_price > 0),
  reference_price numeric(10,2) not null check (reference_price > current_price),
  reference_price_source text not null check (length(reference_price_source) between 1 and 180),
  discount_percent numeric(5,2) generated always as (round(((reference_price - current_price) / reference_price) * 100, 2)) stored,
  currency text not null default 'USD' check (currency = 'USD'),
  affiliate_url text not null check (affiliate_url ~ '^https://'),
  retailer_url text not null check (retailer_url ~ '^https://'),
  image_url text check (image_url is null or image_url ~ '^https://'),
  disclosure text not null default 'Affiliate disclosure: Price Market may earn from qualifying purchases.',
  verified_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','published','expired')),
  source_payload jsonb not null default '{}'::jsonb,
  review_note text not null default '',
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (network_id, dedupe_key)
);
create index online_deals_public_idx on commerce.online_deals(status, expires_at, created_at desc);
create index online_deals_category_idx on commerce.online_deals(category, status, expires_at);
create table commerce.admin_audit_log (
  id bigint generated always as identity primary key,
  deal_id uuid references commerce.online_deals(id) on delete set null,
  network_id uuid references commerce.affiliate_networks(id) on delete set null,
  action text not null,
  from_status text,
  to_status text,
  note text not null default '',
  created_at timestamptz not null default now()
);
create table commerce.affiliate_click_events (
  event_id uuid primary key,
  deal_id uuid not null references commerce.online_deals(id) on delete cascade,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index affiliate_click_events_rate_idx on commerce.affiliate_click_events(ip_hash, created_at desc);
create table commerce.distribution_jobs (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references commerce.online_deals(id) on delete cascade,
  channel text not null check (channel in ('email','social')),
  status text not null default 'pending' check (status in ('pending','processing','sent','failed','cancelled')),
  scheduled_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  payload jsonb not null default '{}'::jsonb,
  last_error text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index distribution_jobs_due_idx on commerce.distribution_jobs(status,scheduled_at);
create table commerce.admin_login_failures (
  id bigint generated always as identity primary key,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}
alter table commerce.affiliate_networks enable row level security;
alter table commerce.online_deals enable row level security;
alter table commerce.admin_audit_log enable row level security;
alter table commerce.affiliate_click_events enable row level security;
alter table commerce.admin_login_failures enable row level security;
alter table commerce.distribution_jobs enable row level security;
revoke all on all tables in schema commerce from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema commerce to service_role;
grant usage, select on all sequences in schema commerce to service_role;
alter default privileges in schema commerce revoke all on tables from public, anon, authenticated;

create or replace function public.pm_list_published_online_deals(
  p_search text default null, p_category text default null, p_sort text default 'newest', p_limit integer default 100
) returns jsonb
language sql stable security definer
set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(to_jsonb(result_rows)), '[]'::jsonb)
  from (
    select d.id, d.title, d.description, d.retailer, d.category, d.current_price, d.reference_price, d.reference_price_source,
      d.discount_percent, d.currency, d.affiliate_url, d.retailer_url, d.image_url, d.created_at,
      d.verified_at, d.expires_at, d.disclosure
    from commerce.online_deals d
    join commerce.affiliate_networks n on n.id = d.network_id and n.enabled and n.terms_verified
    where d.status = 'published'
      and d.expires_at > statement_timestamp()
      and (coalesce(p_category, '') = '' or d.category = p_category)
      and (coalesce(p_search, '') = '' or concat_ws(' ', d.title, d.retailer, d.category, d.description) ilike '%' || replace(replace(p_search, '%', '\%'), '_', '\_') || '%')
    order by
      case when p_sort = 'discount' then d.discount_percent end desc nulls last,
      case when p_sort = 'price-low' then d.current_price end asc nulls last,
      d.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 100))
  ) as result_rows;
$;
revoke all on function public.pm_list_published_online_deals(text,text,text,integer) from public;
grant execute on function public.pm_list_published_online_deals(text,text,text,integer) to anon, authenticated, service_role;

create or replace function public.pm_disable_online_deal_network(p_slug text) returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $
declare n commerce.affiliate_networks;
begin
  update commerce.affiliate_networks set enabled=false,updated_at=now() where slug=p_slug returning * into n;
  if not found then raise exception 'Affiliate network not found'; end if;
  insert into commerce.admin_audit_log(network_id,action,note) values(n.id,'network-disabled','Administrator disabled network; published offers are hidden');
  return jsonb_build_object('slug',n.slug,'enabled',n.enabled);
end;
$;
create or replace function public.pm_get_online_deal_network(p_slug text) returns jsonb
language sql stable security definer set search_path = pg_catalog
as $$
  select to_jsonb(n) from commerce.affiliate_networks n where n.slug = p_slug and n.enabled limit 1;
$$;
create or replace function public.pm_admin_list_online_deal_networks() returns jsonb
language sql stable security definer set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug',n.slug,'name',n.name,'adapter_key',n.adapter_key,'allowed_hosts',n.allowed_hosts,'tracking_mode',n.tracking_mode,'max_data_age_hours',n.max_data_age_hours,'terms_verified',n.terms_verified,'enabled',n.enabled) order by n.name), '[]'::jsonb)
  from commerce.affiliate_networks n;
$$;
create or replace function public.pm_add_online_deal_network(
  p_slug text,p_name text,p_adapter_key text,p_allowed_hosts text[],p_tracking_mode text,p_max_data_age_hours integer,p_terms_verified boolean
) returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare network_row commerce.affiliate_networks;
begin
  if not p_terms_verified or cardinality(p_allowed_hosts) < 1 or cardinality(p_allowed_hosts) > 25 then raise exception 'Publisher terms and approved hosts are required'; end if;
  if p_tracking_mode not in ('none','first_party_event') or p_max_data_age_hours not between 1 and 720 then raise exception 'Invalid network policy'; end if;
  insert into commerce.affiliate_networks(slug,name,adapter_key,allowed_hosts,tracking_mode,max_data_age_hours,terms_verified)
  values(p_slug,p_name,p_adapter_key,p_allowed_hosts,p_tracking_mode,p_max_data_age_hours,true)
  on conflict (slug) do update set name=excluded.name,adapter_key=excluded.adapter_key,allowed_hosts=excluded.allowed_hosts,tracking_mode=excluded.tracking_mode,max_data_age_hours=excluded.max_data_age_hours,terms_verified=true,enabled=true,updated_at=now()
  returning * into network_row;
  insert into commerce.admin_audit_log(network_id,action,note) values(network_row.id,'network-configured','Publisher terms confirmed by administrator');
  return jsonb_build_object('slug',network_row.slug,'name',network_row.name,'enabled',network_row.enabled,'tracking_mode',network_row.tracking_mode);
end;
$$;
create or replace function public.pm_enqueue_online_deal_distribution(p_deal_id uuid,p_channel text,p_scheduled_at timestamptz,p_payload jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $
declare d commerce.online_deals; job commerce.distribution_jobs;
begin
  select * into d from commerce.online_deals where id=p_deal_id and status='published' and expires_at>now();
  if not found then raise exception 'Only active published offers may be queued for distribution'; end if;
  if p_channel not in ('email','social') then raise exception 'Unsupported distribution channel'; end if;
  insert into commerce.distribution_jobs(deal_id,channel,scheduled_at,payload)
  values(p_deal_id,p_channel,coalesce(p_scheduled_at,now()),coalesce(p_payload,'{}'::jsonb)) returning * into job;
  insert into commerce.admin_audit_log(deal_id,action,note) values(p_deal_id,'distribution-queued',p_channel);
  return jsonb_build_object('id',job.id,'status',job.status,'scheduled_at',job.scheduled_at);
end;
$;
create or replace function public.pm_import_online_deal(p_offer jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare n commerce.affiliate_networks; d commerce.online_deals; offer_id uuid;
begin
  select * into n from commerce.affiliate_networks where slug=p_offer->>'networkSlug' and enabled and terms_verified;
  if not found then raise exception 'Affiliate network is not enabled'; end if;
  insert into commerce.online_deals(network_id,external_offer_id,dedupe_key,title,description,retailer,category,current_price,reference_price,reference_price_source,currency,affiliate_url,retailer_url,image_url,verified_at,expires_at,source_payload)
  values(n.id,nullif(p_offer->>'externalOfferId',''),p_offer->>'dedupeKey',p_offer->>'title',coalesce(p_offer->>'description',''),p_offer->>'retailer',p_offer->>'category',(p_offer->>'currentPrice')::numeric,(p_offer->>'referencePrice')::numeric,p_offer->>'referencePriceSource',coalesce(p_offer->>'currency','USD'),p_offer->>'affiliateUrl',p_offer->>'retailerUrl',nullif(p_offer->>'imageUrl',''),(p_offer->>'verifiedAt')::timestamptz,(p_offer->>'expiresAt')::timestamptz,coalesce(p_offer->'sourcePayload','{}'::jsonb))
  on conflict (network_id,dedupe_key) do nothing returning * into d;
  if d.id is null then
    select * into d from commerce.online_deals where network_id=n.id and dedupe_key=p_offer->>'dedupeKey';
    return jsonb_build_object('id',d.id,'duplicate',true,'status',d.status);
  end if;
  insert into commerce.admin_audit_log(deal_id,network_id,action,to_status) values(d.id,n.id,'imported','pending');
  return jsonb_build_object('id',d.id,'duplicate',false,'status','pending');
end;
$$;
create or replace function public.pm_admin_list_online_deals(p_status text default null) returns jsonb
language sql stable security definer set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'title',d.title,'description',d.description,'retailer',d.retailer,'category',d.category,'current_price',d.current_price,'reference_price',d.reference_price,'reference_price_source',d.reference_price_source,'discount_percent',d.discount_percent,'currency',d.currency,'affiliate_url',d.affiliate_url,'retailer_url',d.retailer_url,'image_url',d.image_url,'verified_at',d.verified_at,'expires_at',d.expires_at,'status',d.status,'review_note',d.review_note,'network_slug',n.slug) order by d.created_at desc), '[]'::jsonb)
  from commerce.online_deals d join commerce.affiliate_networks n on n.id=d.network_id
  where p_status is null or d.status=p_status;
$$;
create or replace function public.pm_transition_online_deal(p_deal_id uuid,p_action text,p_note text default '') returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare d commerce.online_deals; n commerce.affiliate_networks; old_status text; next_status text;
begin
  select * into d from commerce.online_deals where id=p_deal_id for update;
  if not found then raise exception 'Deal not found'; end if;
  old_status:=d.status;
  if p_action='approve' and d.status='pending' then next_status:='approved';
  elsif p_action='reject' and d.status in ('pending','approved') then next_status:='rejected';
  elsif p_action='expire' and d.status in ('pending','approved','published') then next_status:='expired';
  elsif p_action='publish' and d.status='approved' then
    select * into n from commerce.affiliate_networks where id=d.network_id;
    if not n.enabled or not n.terms_verified or d.expires_at<=now() or d.verified_at + make_interval(hours=>n.max_data_age_hours)<=now() then raise exception 'Deal is expired, stale, or its affiliate network is not authorized'; end if;
    next_status:='published';
  else raise exception 'Invalid status transition'; end if;
  update commerce.online_deals set status=next_status,review_note=coalesce(p_note,''),published_at=case when next_status='published' then now() else published_at end,updated_at=now() where id=p_deal_id returning * into d;
  insert into commerce.admin_audit_log(deal_id,network_id,action,from_status,to_status,note) values(d.id,d.network_id,p_action,old_status,next_status,coalesce(p_note,''));
  return jsonb_build_object('id',d.id,'status',d.status,'expires_at',d.expires_at);
end;
$$;
create or replace function public.pm_expire_online_deals() returns integer
language plpgsql security definer set search_path = pg_catalog
as $$
declare changed integer;
begin
  with expired as (
    update commerce.online_deals set status='expired',updated_at=now()
    where status in ('pending','approved','published') and expires_at<=now()
    returning id,network_id
  ), logs as (
    insert into commerce.admin_audit_log(deal_id,network_id,action,from_status,to_status)
    select id,network_id,'automatic-expiration',null,'expired' from expired
  ) select count(*) into changed from expired;
  return changed;
end;
$$;
create or replace function public.pm_online_deals_login_limited(p_ip_hash text,p_record_failure boolean default false) returns boolean
language plpgsql security definer set search_path = pg_catalog
as $
declare attempts integer;
begin
  if p_ip_hash !~ '^[0-9a-f]{64}(p_deal_id uuid,p_event_id uuid,p_ip_hash text) returns boolean
language plpgsql security definer set search_path = pg_catalog
as $$
declare n commerce.affiliate_networks; d commerce.online_deals; recent_count integer;
begin
  select * into d from commerce.online_deals where id=p_deal_id and status='published' and expires_at>now();
  if not found then return false; end if;
  select * into n from commerce.affiliate_networks where id=d.network_id and enabled and terms_verified and tracking_mode='first_party_event';
  if not found then return false; end if;
  select count(*) into recent_count from commerce.affiliate_click_events where ip_hash=p_ip_hash and created_at>now()-interval '1 day';
  if recent_count>=100 then return false; end if;
  insert into commerce.affiliate_click_events(event_id,deal_id,ip_hash) values(p_event_id,p_deal_id,p_ip_hash) on conflict(event_id) do nothing;
  return true;
end;
$$;

-- Functions that expose admin data or mutate state are private to server code holding the service-role key.
revoke all on function public.pm_get_online_deal_network(text) from public,anon,authenticated;
revoke all on function public.pm_disable_online_deal_network(text) from public,anon,authenticated;
revoke all on function public.pm_admin_list_online_deal_networks() from public,anon,authenticated;
revoke all on function public.pm_add_online_deal_network(text,text,text,text[],text,integer,boolean) from public,anon,authenticated;
revoke all on function public.pm_import_online_deal(jsonb) from public,anon,authenticated;
revoke all on function public.pm_admin_list_online_deals(text) from public,anon,authenticated;
revoke all on function public.pm_transition_online_deal(uuid,text,text) from public,anon,authenticated;
revoke all on function public.pm_expire_online_deals() from public,anon,authenticated;
revoke all on function public.pm_record_online_deal_click(uuid,uuid,text) from public,anon,authenticated;\nrevoke all on function public.pm_online_deals_login_limited(text,boolean) from public,anon,authenticated;
revoke all on function public.pm_enqueue_online_deal_distribution(uuid,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.pm_get_online_deal_network(text) to service_role;
grant execute on function public.pm_disable_online_deal_network(text) to service_role;
grant execute on function public.pm_admin_list_online_deal_networks() to service_role;
grant execute on function public.pm_add_online_deal_network(text,text,text,text[],text,integer,boolean) to service_role;
grant execute on function public.pm_import_online_deal(jsonb) to service_role;
grant execute on function public.pm_admin_list_online_deals(text) to service_role;
grant execute on function public.pm_transition_online_deal(uuid,text,text) to service_role;
grant execute on function public.pm_expire_online_deals() to service_role;
grant execute on function public.pm_record_online_deal_click(uuid,uuid,text) to service_role;\ngrant execute on function public.pm_online_deals_login_limited(text,boolean) to service_role;
grant execute on function public.pm_enqueue_online_deal_distribution(uuid,text,timestamptz,jsonb) to service_role;
),
  created_at timestamptz not null default now()
);
create index admin_login_failures_rate_idx on commerce.admin_login_failures(ip_hash, created_at desc);
alter table commerce.affiliate_networks enable row level security;
alter table commerce.online_deals enable row level security;
alter table commerce.admin_audit_log enable row level security;
alter table commerce.affiliate_click_events enable row level security;
revoke all on all tables in schema commerce from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema commerce to service_role;
grant usage, select on all sequences in schema commerce to service_role;
alter default privileges in schema commerce revoke all on tables from public, anon, authenticated;

create or replace function public.pm_list_published_online_deals(
  p_search text default null, p_category text default null, p_sort text default 'newest', p_limit integer default 100
) returns jsonb
language sql stable security definer
set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(to_jsonb(rows)), '[]'::jsonb)
  from (
    select d.id, d.title, d.description, d.retailer, d.category, d.current_price, d.reference_price,
      d.discount_percent, d.currency, d.affiliate_url, d.retailer_url, d.image_url,
      d.verified_at, d.expires_at, d.disclosure
    from commerce.online_deals d
    join commerce.affiliate_networks n on n.id = d.network_id and n.enabled and n.terms_verified
    where d.status = 'published'
      and d.expires_at > statement_timestamp()
      and (coalesce(p_category, '') = '' or d.category = p_category)
      and (coalesce(p_search, '') = '' or concat_ws(' ', d.title, d.retailer, d.category, d.description) ilike '%' || replace(replace(p_search, '%', '\%'), '_', '\_') || '%')
    order by
      case when p_sort = 'discount' then d.discount_percent end desc nulls last,
      case when p_sort = 'price-low' then d.current_price end asc nulls last,
      d.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 100))
  ) rows;
$$;
revoke all on function public.pm_list_published_online_deals(text,text,text,integer) from public;
grant execute on function public.pm_list_published_online_deals(text,text,text,integer) to anon, authenticated, service_role;

create or replace function public.pm_get_online_deal_network(p_slug text) returns jsonb
language sql stable security definer set search_path = pg_catalog
as $$
  select to_jsonb(n) from commerce.affiliate_networks n where n.slug = p_slug and n.enabled limit 1;
$$;
create or replace function public.pm_admin_list_online_deal_networks() returns jsonb
language sql stable security definer set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug',n.slug,'name',n.name,'adapter_key',n.adapter_key,'allowed_hosts',n.allowed_hosts,'tracking_mode',n.tracking_mode,'max_data_age_hours',n.max_data_age_hours,'terms_verified',n.terms_verified,'enabled',n.enabled) order by n.name), '[]'::jsonb)
  from commerce.affiliate_networks n;
$$;
create or replace function public.pm_add_online_deal_network(
  p_slug text,p_name text,p_adapter_key text,p_allowed_hosts text[],p_tracking_mode text,p_max_data_age_hours integer,p_terms_verified boolean
) returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare network_row commerce.affiliate_networks;
begin
  if not p_terms_verified or cardinality(p_allowed_hosts) < 1 or cardinality(p_allowed_hosts) > 25 then raise exception 'Publisher terms and approved hosts are required'; end if;
  if p_tracking_mode not in ('none','first_party_event') or p_max_data_age_hours not between 1 and 720 then raise exception 'Invalid network policy'; end if;
  insert into commerce.affiliate_networks(slug,name,adapter_key,allowed_hosts,tracking_mode,max_data_age_hours,terms_verified)
  values(p_slug,p_name,p_adapter_key,p_allowed_hosts,p_tracking_mode,p_max_data_age_hours,true)
  on conflict (slug) do update set name=excluded.name,adapter_key=excluded.adapter_key,allowed_hosts=excluded.allowed_hosts,tracking_mode=excluded.tracking_mode,max_data_age_hours=excluded.max_data_age_hours,terms_verified=true,enabled=true,updated_at=now()
  returning * into network_row;
  insert into commerce.admin_audit_log(network_id,action,note) values(network_row.id,'network-configured','Publisher terms confirmed by administrator');
  return jsonb_build_object('slug',network_row.slug,'name',network_row.name,'enabled',network_row.enabled,'tracking_mode',network_row.tracking_mode);
end;
$$;
create or replace function public.pm_import_online_deal(p_offer jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare n commerce.affiliate_networks; d commerce.online_deals; offer_id uuid;
begin
  select * into n from commerce.affiliate_networks where slug=p_offer->>'networkSlug' and enabled and terms_verified;
  if not found then raise exception 'Affiliate network is not enabled'; end if;
  insert into commerce.online_deals(network_id,external_offer_id,dedupe_key,title,description,retailer,category,current_price,reference_price,currency,affiliate_url,retailer_url,image_url,verified_at,expires_at,source_payload)
  values(n.id,nullif(p_offer->>'externalOfferId',''),p_offer->>'dedupeKey',p_offer->>'title',coalesce(p_offer->>'description',''),p_offer->>'retailer',p_offer->>'category',(p_offer->>'currentPrice')::numeric,(p_offer->>'referencePrice')::numeric,coalesce(p_offer->>'currency','USD'),p_offer->>'affiliateUrl',p_offer->>'retailerUrl',nullif(p_offer->>'imageUrl',''),(p_offer->>'verifiedAt')::timestamptz,(p_offer->>'expiresAt')::timestamptz,coalesce(p_offer->'sourcePayload','{}'::jsonb))
  on conflict (network_id,dedupe_key) do nothing returning * into d;
  if d.id is null then
    select * into d from commerce.online_deals where network_id=n.id and dedupe_key=p_offer->>'dedupeKey';
    return jsonb_build_object('id',d.id,'duplicate',true,'status',d.status);
  end if;
  insert into commerce.admin_audit_log(deal_id,network_id,action,to_status) values(d.id,n.id,'imported','pending');
  return jsonb_build_object('id',d.id,'duplicate',false,'status','pending');
end;
$$;
create or replace function public.pm_admin_list_online_deals(p_status text default null) returns jsonb
language sql stable security definer set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'title',d.title,'description',d.description,'retailer',d.retailer,'category',d.category,'current_price',d.current_price,'reference_price',d.reference_price,'discount_percent',d.discount_percent,'currency',d.currency,'affiliate_url',d.affiliate_url,'retailer_url',d.retailer_url,'image_url',d.image_url,'verified_at',d.verified_at,'expires_at',d.expires_at,'status',d.status,'review_note',d.review_note,'network_slug',n.slug) order by d.created_at desc), '[]'::jsonb)
  from commerce.online_deals d join commerce.affiliate_networks n on n.id=d.network_id
  where p_status is null or d.status=p_status;
$$;
create or replace function public.pm_transition_online_deal(p_deal_id uuid,p_action text,p_note text default '') returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare d commerce.online_deals; n commerce.affiliate_networks; old_status text; next_status text;
begin
  select * into d from commerce.online_deals where id=p_deal_id for update;
  if not found then raise exception 'Deal not found'; end if;
  old_status:=d.status;
  if p_action='approve' and d.status='pending' then next_status:='approved';
  elsif p_action='reject' and d.status in ('pending','approved') then next_status:='rejected';
  elsif p_action='expire' and d.status in ('pending','approved','published') then next_status:='expired';
  elsif p_action='publish' and d.status='approved' then
    select * into n from commerce.affiliate_networks where id=d.network_id;
    if not n.enabled or not n.terms_verified or d.expires_at<=now() or d.verified_at + make_interval(hours=>n.max_data_age_hours)<=now() then raise exception 'Deal is expired, stale, or its affiliate network is not authorized'; end if;
    next_status:='published';
  else raise exception 'Invalid status transition'; end if;
  update commerce.online_deals set status=next_status,review_note=coalesce(p_note,''),published_at=case when next_status='published' then now() else published_at end,updated_at=now() where id=p_deal_id returning * into d;
  insert into commerce.admin_audit_log(deal_id,network_id,action,from_status,to_status,note) values(d.id,d.network_id,p_action,old_status,next_status,coalesce(p_note,''));
  return jsonb_build_object('id',d.id,'status',d.status,'expires_at',d.expires_at);
end;
$$;
create or replace function public.pm_expire_online_deals() returns integer
language plpgsql security definer set search_path = pg_catalog
as $$
declare changed integer;
begin
  with expired as (
    update commerce.online_deals set status='expired',updated_at=now()
    where status in ('pending','approved','published') and expires_at<=now()
    returning id,network_id
  ), logs as (
    insert into commerce.admin_audit_log(deal_id,network_id,action,from_status,to_status)
    select id,network_id,'automatic-expiration','expired','expired' from expired
  ) select count(*) into changed from expired;
  return changed;
end;
$$;
create or replace function public.pm_record_online_deal_click(p_deal_id uuid,p_event_id uuid,p_ip_hash text) returns boolean
language plpgsql security definer set search_path = pg_catalog
as $$
declare n commerce.affiliate_networks; d commerce.online_deals; recent_count integer;
begin
  select * into d from commerce.online_deals where id=p_deal_id and status='published' and expires_at>now();
  if not found then return false; end if;
  select * into n from commerce.affiliate_networks where id=d.network_id and enabled and terms_verified and tracking_mode='first_party_event';
  if not found then return false; end if;
  select count(*) into recent_count from commerce.affiliate_click_events where ip_hash=p_ip_hash and created_at>now()-interval '1 day';
  if recent_count>=100 then return false; end if;
  insert into commerce.affiliate_click_events(event_id,deal_id,ip_hash) values(p_event_id,p_deal_id,p_ip_hash) on conflict(event_id) do nothing;
  return true;
end;
$$;

-- Functions that expose admin data or mutate state are private to server code holding the service-role key.
revoke all on function public.pm_get_online_deal_network(text) from public,anon,authenticated;
revoke all on function public.pm_admin_list_online_deal_networks() from public,anon,authenticated;
revoke all on function public.pm_add_online_deal_network(text,text,text,text[],text,integer,boolean) from public,anon,authenticated;
revoke all on function public.pm_import_online_deal(jsonb) from public,anon,authenticated;
revoke all on function public.pm_admin_list_online_deals(text) from public,anon,authenticated;
revoke all on function public.pm_transition_online_deal(uuid,text,text) from public,anon,authenticated;
revoke all on function public.pm_expire_online_deals() from public,anon,authenticated;
revoke all on function public.pm_record_online_deal_click(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.pm_get_online_deal_network(text) to service_role;
grant execute on function public.pm_admin_list_online_deal_networks() to service_role;
grant execute on function public.pm_add_online_deal_network(text,text,text,text[],text,integer,boolean) to service_role;
grant execute on function public.pm_import_online_deal(jsonb) to service_role;
grant execute on function public.pm_admin_list_online_deals(text) to service_role;
grant execute on function public.pm_transition_online_deal(uuid,text,text) to service_role;
grant execute on function public.pm_expire_online_deals() to service_role;
grant execute on function public.pm_record_online_deal_click(uuid,uuid,text) to service_role;
 then return false; end if;
  delete from commerce.admin_login_failures where created_at < now()-interval '1 day';
  select count(*) into attempts from commerce.admin_login_failures where ip_hash=p_ip_hash and created_at>now()-interval '15 minutes';
  if attempts>=5 then return false; end if;
  if p_record_failure then
    insert into commerce.admin_login_failures(ip_hash) values(p_ip_hash);
  end if;
  return true;
end;
$;
create or replace function public.pm_record_online_deal_click(p_deal_id uuid,p_event_id uuid,p_ip_hash text) returns boolean
language plpgsql security definer set search_path = pg_catalog
as $$
declare n commerce.affiliate_networks; d commerce.online_deals; recent_count integer;
begin
  select * into d from commerce.online_deals where id=p_deal_id and status='published' and expires_at>now();
  if not found then return false; end if;
  select * into n from commerce.affiliate_networks where id=d.network_id and enabled and terms_verified and tracking_mode='first_party_event';
  if not found then return false; end if;
  select count(*) into recent_count from commerce.affiliate_click_events where ip_hash=p_ip_hash and created_at>now()-interval '1 day';
  if recent_count>=100 then return false; end if;
  insert into commerce.affiliate_click_events(event_id,deal_id,ip_hash) values(p_event_id,p_deal_id,p_ip_hash) on conflict(event_id) do nothing;
  return true;
end;
$$;

-- Functions that expose admin data or mutate state are private to server code holding the service-role key.
revoke all on function public.pm_get_online_deal_network(text) from public,anon,authenticated;
revoke all on function public.pm_admin_list_online_deal_networks() from public,anon,authenticated;
revoke all on function public.pm_add_online_deal_network(text,text,text,text[],text,integer,boolean) from public,anon,authenticated;
revoke all on function public.pm_import_online_deal(jsonb) from public,anon,authenticated;
revoke all on function public.pm_admin_list_online_deals(text) from public,anon,authenticated;
revoke all on function public.pm_transition_online_deal(uuid,text,text) from public,anon,authenticated;
revoke all on function public.pm_expire_online_deals() from public,anon,authenticated;
revoke all on function public.pm_record_online_deal_click(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.pm_get_online_deal_network(text) to service_role;
grant execute on function public.pm_admin_list_online_deal_networks() to service_role;
grant execute on function public.pm_add_online_deal_network(text,text,text,text[],text,integer,boolean) to service_role;
grant execute on function public.pm_import_online_deal(jsonb) to service_role;
grant execute on function public.pm_admin_list_online_deals(text) to service_role;
grant execute on function public.pm_transition_online_deal(uuid,text,text) to service_role;
grant execute on function public.pm_expire_online_deals() to service_role;
grant execute on function public.pm_record_online_deal_click(uuid,uuid,text) to service_role;
),
  created_at timestamptz not null default now()
);
create index admin_login_failures_rate_idx on commerce.admin_login_failures(ip_hash, created_at desc);
alter table commerce.affiliate_networks enable row level security;
alter table commerce.online_deals enable row level security;
alter table commerce.admin_audit_log enable row level security;
alter table commerce.affiliate_click_events enable row level security;
revoke all on all tables in schema commerce from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema commerce to service_role;
grant usage, select on all sequences in schema commerce to service_role;
alter default privileges in schema commerce revoke all on tables from public, anon, authenticated;

create or replace function public.pm_list_published_online_deals(
  p_search text default null, p_category text default null, p_sort text default 'newest', p_limit integer default 100
) returns jsonb
language sql stable security definer
set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(to_jsonb(rows)), '[]'::jsonb)
  from (
    select d.id, d.title, d.description, d.retailer, d.category, d.current_price, d.reference_price,
      d.discount_percent, d.currency, d.affiliate_url, d.retailer_url, d.image_url,
      d.verified_at, d.expires_at, d.disclosure
    from commerce.online_deals d
    join commerce.affiliate_networks n on n.id = d.network_id and n.enabled and n.terms_verified
    where d.status = 'published'
      and d.expires_at > statement_timestamp()
      and (coalesce(p_category, '') = '' or d.category = p_category)
      and (coalesce(p_search, '') = '' or concat_ws(' ', d.title, d.retailer, d.category, d.description) ilike '%' || replace(replace(p_search, '%', '\%'), '_', '\_') || '%')
    order by
      case when p_sort = 'discount' then d.discount_percent end desc nulls last,
      case when p_sort = 'price-low' then d.current_price end asc nulls last,
      d.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 100))
  ) rows;
$$;
revoke all on function public.pm_list_published_online_deals(text,text,text,integer) from public;
grant execute on function public.pm_list_published_online_deals(text,text,text,integer) to anon, authenticated, service_role;

create or replace function public.pm_get_online_deal_network(p_slug text) returns jsonb
language sql stable security definer set search_path = pg_catalog
as $$
  select to_jsonb(n) from commerce.affiliate_networks n where n.slug = p_slug and n.enabled limit 1;
$$;
create or replace function public.pm_admin_list_online_deal_networks() returns jsonb
language sql stable security definer set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug',n.slug,'name',n.name,'adapter_key',n.adapter_key,'allowed_hosts',n.allowed_hosts,'tracking_mode',n.tracking_mode,'max_data_age_hours',n.max_data_age_hours,'terms_verified',n.terms_verified,'enabled',n.enabled) order by n.name), '[]'::jsonb)
  from commerce.affiliate_networks n;
$$;
create or replace function public.pm_add_online_deal_network(
  p_slug text,p_name text,p_adapter_key text,p_allowed_hosts text[],p_tracking_mode text,p_max_data_age_hours integer,p_terms_verified boolean
) returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare network_row commerce.affiliate_networks;
begin
  if not p_terms_verified or cardinality(p_allowed_hosts) < 1 or cardinality(p_allowed_hosts) > 25 then raise exception 'Publisher terms and approved hosts are required'; end if;
  if p_tracking_mode not in ('none','first_party_event') or p_max_data_age_hours not between 1 and 720 then raise exception 'Invalid network policy'; end if;
  insert into commerce.affiliate_networks(slug,name,adapter_key,allowed_hosts,tracking_mode,max_data_age_hours,terms_verified)
  values(p_slug,p_name,p_adapter_key,p_allowed_hosts,p_tracking_mode,p_max_data_age_hours,true)
  on conflict (slug) do update set name=excluded.name,adapter_key=excluded.adapter_key,allowed_hosts=excluded.allowed_hosts,tracking_mode=excluded.tracking_mode,max_data_age_hours=excluded.max_data_age_hours,terms_verified=true,enabled=true,updated_at=now()
  returning * into network_row;
  insert into commerce.admin_audit_log(network_id,action,note) values(network_row.id,'network-configured','Publisher terms confirmed by administrator');
  return jsonb_build_object('slug',network_row.slug,'name',network_row.name,'enabled',network_row.enabled,'tracking_mode',network_row.tracking_mode);
end;
$$;
create or replace function public.pm_import_online_deal(p_offer jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare n commerce.affiliate_networks; d commerce.online_deals; offer_id uuid;
begin
  select * into n from commerce.affiliate_networks where slug=p_offer->>'networkSlug' and enabled and terms_verified;
  if not found then raise exception 'Affiliate network is not enabled'; end if;
  insert into commerce.online_deals(network_id,external_offer_id,dedupe_key,title,description,retailer,category,current_price,reference_price,currency,affiliate_url,retailer_url,image_url,verified_at,expires_at,source_payload)
  values(n.id,nullif(p_offer->>'externalOfferId',''),p_offer->>'dedupeKey',p_offer->>'title',coalesce(p_offer->>'description',''),p_offer->>'retailer',p_offer->>'category',(p_offer->>'currentPrice')::numeric,(p_offer->>'referencePrice')::numeric,coalesce(p_offer->>'currency','USD'),p_offer->>'affiliateUrl',p_offer->>'retailerUrl',nullif(p_offer->>'imageUrl',''),(p_offer->>'verifiedAt')::timestamptz,(p_offer->>'expiresAt')::timestamptz,coalesce(p_offer->'sourcePayload','{}'::jsonb))
  on conflict (network_id,dedupe_key) do nothing returning * into d;
  if d.id is null then
    select * into d from commerce.online_deals where network_id=n.id and dedupe_key=p_offer->>'dedupeKey';
    return jsonb_build_object('id',d.id,'duplicate',true,'status',d.status);
  end if;
  insert into commerce.admin_audit_log(deal_id,network_id,action,to_status) values(d.id,n.id,'imported','pending');
  return jsonb_build_object('id',d.id,'duplicate',false,'status','pending');
end;
$$;
create or replace function public.pm_admin_list_online_deals(p_status text default null) returns jsonb
language sql stable security definer set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'title',d.title,'description',d.description,'retailer',d.retailer,'category',d.category,'current_price',d.current_price,'reference_price',d.reference_price,'discount_percent',d.discount_percent,'currency',d.currency,'affiliate_url',d.affiliate_url,'retailer_url',d.retailer_url,'image_url',d.image_url,'verified_at',d.verified_at,'expires_at',d.expires_at,'status',d.status,'review_note',d.review_note,'network_slug',n.slug) order by d.created_at desc), '[]'::jsonb)
  from commerce.online_deals d join commerce.affiliate_networks n on n.id=d.network_id
  where p_status is null or d.status=p_status;
$$;
create or replace function public.pm_transition_online_deal(p_deal_id uuid,p_action text,p_note text default '') returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare d commerce.online_deals; n commerce.affiliate_networks; old_status text; next_status text;
begin
  select * into d from commerce.online_deals where id=p_deal_id for update;
  if not found then raise exception 'Deal not found'; end if;
  old_status:=d.status;
  if p_action='approve' and d.status='pending' then next_status:='approved';
  elsif p_action='reject' and d.status in ('pending','approved') then next_status:='rejected';
  elsif p_action='expire' and d.status in ('pending','approved','published') then next_status:='expired';
  elsif p_action='publish' and d.status='approved' then
    select * into n from commerce.affiliate_networks where id=d.network_id;
    if not n.enabled or not n.terms_verified or d.expires_at<=now() or d.verified_at + make_interval(hours=>n.max_data_age_hours)<=now() then raise exception 'Deal is expired, stale, or its affiliate network is not authorized'; end if;
    next_status:='published';
  else raise exception 'Invalid status transition'; end if;
  update commerce.online_deals set status=next_status,review_note=coalesce(p_note,''),published_at=case when next_status='published' then now() else published_at end,updated_at=now() where id=p_deal_id returning * into d;
  insert into commerce.admin_audit_log(deal_id,network_id,action,from_status,to_status,note) values(d.id,d.network_id,p_action,old_status,next_status,coalesce(p_note,''));
  return jsonb_build_object('id',d.id,'status',d.status,'expires_at',d.expires_at);
end;
$$;
create or replace function public.pm_expire_online_deals() returns integer
language plpgsql security definer set search_path = pg_catalog
as $$
declare changed integer;
begin
  with expired as (
    update commerce.online_deals set status='expired',updated_at=now()
    where status in ('pending','approved','published') and expires_at<=now()
    returning id,network_id
  ), logs as (
    insert into commerce.admin_audit_log(deal_id,network_id,action,from_status,to_status)
    select id,network_id,'automatic-expiration','expired','expired' from expired
  ) select count(*) into changed from expired;
  return changed;
end;
$$;
create or replace function public.pm_record_online_deal_click(p_deal_id uuid,p_event_id uuid,p_ip_hash text) returns boolean
language plpgsql security definer set search_path = pg_catalog
as $$
declare n commerce.affiliate_networks; d commerce.online_deals; recent_count integer;
begin
  select * into d from commerce.online_deals where id=p_deal_id and status='published' and expires_at>now();
  if not found then return false; end if;
  select * into n from commerce.affiliate_networks where id=d.network_id and enabled and terms_verified and tracking_mode='first_party_event';
  if not found then return false; end if;
  select count(*) into recent_count from commerce.affiliate_click_events where ip_hash=p_ip_hash and created_at>now()-interval '1 day';
  if recent_count>=100 then return false; end if;
  insert into commerce.affiliate_click_events(event_id,deal_id,ip_hash) values(p_event_id,p_deal_id,p_ip_hash) on conflict(event_id) do nothing;
  return true;
end;
$$;

-- Functions that expose admin data or mutate state are private to server code holding the service-role key.
revoke all on function public.pm_get_online_deal_network(text) from public,anon,authenticated;
revoke all on function public.pm_admin_list_online_deal_networks() from public,anon,authenticated;
revoke all on function public.pm_add_online_deal_network(text,text,text,text[],text,integer,boolean) from public,anon,authenticated;
revoke all on function public.pm_import_online_deal(jsonb) from public,anon,authenticated;
revoke all on function public.pm_admin_list_online_deals(text) from public,anon,authenticated;
revoke all on function public.pm_transition_online_deal(uuid,text,text) from public,anon,authenticated;
revoke all on function public.pm_expire_online_deals() from public,anon,authenticated;
revoke all on function public.pm_record_online_deal_click(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.pm_get_online_deal_network(text) to service_role;
grant execute on function public.pm_admin_list_online_deal_networks() to service_role;
grant execute on function public.pm_add_online_deal_network(text,text,text,text[],text,integer,boolean) to service_role;
grant execute on function public.pm_import_online_deal(jsonb) to service_role;
grant execute on function public.pm_admin_list_online_deals(text) to service_role;
grant execute on function public.pm_transition_online_deal(uuid,text,text) to service_role;
grant execute on function public.pm_expire_online_deals() to service_role;
grant execute on function public.pm_record_online_deal_click(uuid,uuid,text) to service_role;
