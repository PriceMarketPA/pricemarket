-- Phase 2A Online Deals commerce schema.
-- Review and apply only to an isolated Supabase project first; this file has not been applied.
-- Existing public Price Market tables are not altered.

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
  price_evidence_url text not null check (price_evidence_url ~ '^https://'),
  reference_price_verified boolean not null check (reference_price_verified),
  discount_percent numeric(5,2) generated always as (round(((reference_price - current_price) / reference_price) * 100, 2)) stored,
  currency text not null default 'USD' check (currency = 'USD'),
  affiliate_url text not null check (affiliate_url ~ '^https://'),
  retailer_url text not null check (retailer_url ~ '^https://'),
  image_url text check (image_url is null or image_url ~ '^https://'),
  disclosure text not null default 'Affiliate disclosure: Price Market may earn from qualifying purchases.',
  verified_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','published','expired')),
  source_payload jsonb not null default '{}'::jsonb check (jsonb_typeof(source_payload) = 'object'),
  review_note text not null default '',
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (network_id, dedupe_key)
);
create index online_deals_public_idx on commerce.online_deals(expires_at, created_at desc) where status = 'published';
create index online_deals_category_idx on commerce.online_deals(category, expires_at) where status = 'published';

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
create index affiliate_click_events_retention_idx on commerce.affiliate_click_events(created_at);

create table commerce.distribution_jobs (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references commerce.online_deals(id) on delete cascade,
  channel text not null check (channel in ('email','social')),
  status text not null default 'pending' check (status in ('pending','processing','sent','failed','cancelled')),
  scheduled_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  last_error text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index distribution_jobs_due_idx on commerce.distribution_jobs(status, scheduled_at);

create table commerce.admin_login_failures (
  ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null default now(),
  failed_attempts smallint not null default 0 check (failed_attempts between 0 and 5),
  updated_at timestamptz not null default now()
);
create index admin_login_failures_cleanup_idx on commerce.admin_login_failures(updated_at);

alter table commerce.affiliate_networks enable row level security;
alter table commerce.affiliate_networks force row level security;
alter table commerce.online_deals enable row level security;
alter table commerce.online_deals force row level security;
alter table commerce.admin_audit_log enable row level security;
alter table commerce.admin_audit_log force row level security;
alter table commerce.affiliate_click_events enable row level security;
alter table commerce.affiliate_click_events force row level security;
alter table commerce.distribution_jobs enable row level security;
alter table commerce.distribution_jobs force row level security;
alter table commerce.admin_login_failures enable row level security;
alter table commerce.admin_login_failures force row level security;

revoke all privileges on all tables in schema commerce from public, anon, authenticated;
revoke all privileges on all sequences in schema commerce from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema commerce to service_role;
grant usage, select on all sequences in schema commerce to service_role;
alter default privileges in schema commerce revoke all on tables from public, anon, authenticated;
alter default privileges in schema commerce revoke all on sequences from public, anon, authenticated;

-- Imported links are never fetched server-side. This helper limits rendering/import to approved HTTPS hosts.
create function commerce.url_host_is_allowed(p_url text, p_allowed_hosts text[])
returns boolean
language plpgsql immutable
set search_path = pg_catalog
as $function$
declare
  v_host text;
begin
  if p_url is null or p_url !~ '^https://[A-Za-z0-9.-]+([/?#]|$)' then
    return false;
  end if;
  v_host := trim(trailing '.' from lower(substring(p_url from '^https://([^/?#]+)')));
  if v_host !~ '^[a-z0-9.-]+$' or v_host like '.%' or v_host like '%.' or v_host like '%..%' then
    return false;
  end if;
  return exists (
    select 1 from unnest(coalesce(p_allowed_hosts, array[]::text[])) as h(host)
    where v_host = lower(h.host)
  );
end;
$function$;

create function public.pm_list_published_online_deals(
  p_search text default null,
  p_category text default null,
  p_sort text default 'newest',
  p_limit integer default 100
) returns jsonb
language sql stable security definer
set search_path = pg_catalog
as $function$
  select coalesce(jsonb_agg(to_jsonb(q) order by
    case when p_sort = 'discount' then q.discount_percent end desc nulls last,
    case when p_sort = 'price-low' then q.current_price end asc nulls last,
    q.created_at desc
  ), '[]'::jsonb)
  from (
    select d.id, d.title, d.description, d.retailer, d.category, d.current_price,
      d.reference_price, d.reference_price_source, d.discount_percent, d.currency,
      d.affiliate_url, d.retailer_url, d.image_url, d.created_at, d.verified_at,
      d.expires_at, d.disclosure
    from commerce.online_deals as d
    join commerce.affiliate_networks as n
      on n.id = d.network_id and n.enabled and n.terms_verified
    where d.status = 'published'
      and d.expires_at > statement_timestamp()
      and (coalesce(p_category, '') = '' or d.category = p_category)
      and (
        coalesce(p_search, '') = ''
        or position(lower(left(p_search, 120)) in lower(concat_ws(' ', d.title, d.retailer, d.category, d.description))) > 0
      )
    order by
      case when p_sort = 'discount' then d.discount_percent end desc nulls last,
      case when p_sort = 'price-low' then d.current_price end asc nulls last,
      d.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 100))
  ) as q;
$function$;

create function public.pm_get_online_deal_network(p_slug text) returns jsonb
language sql stable security definer
set search_path = pg_catalog
as $function$
  select to_jsonb(n)
  from commerce.affiliate_networks as n
  where n.slug = p_slug and n.enabled and n.terms_verified
  limit 1;
$function$;

create function public.pm_admin_list_online_deal_networks() returns jsonb
language sql stable security definer
set search_path = pg_catalog
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', n.slug, 'name', n.name, 'adapter_key', n.adapter_key,
    'allowed_hosts', n.allowed_hosts, 'tracking_mode', n.tracking_mode,
    'max_data_age_hours', n.max_data_age_hours, 'terms_verified', n.terms_verified,
    'enabled', n.enabled
  ) order by n.name), '[]'::jsonb)
  from commerce.affiliate_networks as n;
$function$;

create function public.pm_add_online_deal_network(
  p_slug text, p_name text, p_adapter_key text, p_allowed_hosts text[],
  p_tracking_mode text, p_max_data_age_hours integer, p_terms_verified boolean
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog
as $function$
declare
  v_network commerce.affiliate_networks%rowtype;
begin
  if p_terms_verified is distinct from true
     or coalesce(cardinality(p_allowed_hosts), 0) not between 1 and 25 then
    raise exception 'Publisher terms and approved hosts are required';
  end if;
  if p_tracking_mode not in ('none', 'first_party_event')
     or p_max_data_age_hours not between 1 and 720 then
    raise exception 'Invalid affiliate network policy';
  end if;
  if exists (
    select 1 from unnest(p_allowed_hosts) as h(host)
    where h.host <> lower(btrim(h.host))
       or h.host !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,63}$'
  ) then
    raise exception 'Approved hosts must be exact lowercase DNS hostnames';
  end if;
  insert into commerce.affiliate_networks(
    slug, name, adapter_key, allowed_hosts, tracking_mode, max_data_age_hours, terms_verified
  ) values (
    p_slug, p_name, p_adapter_key, (select array_agg(distinct lower(btrim(hostname))) from unnest(p_allowed_hosts) as hosts(hostname)),
    p_tracking_mode, p_max_data_age_hours, true
  )
  on conflict (slug) do update set
    name = excluded.name,
    adapter_key = excluded.adapter_key,
    allowed_hosts = excluded.allowed_hosts,
    tracking_mode = excluded.tracking_mode,
    max_data_age_hours = excluded.max_data_age_hours,
    terms_verified = true,
    enabled = true,
    updated_at = now()
  returning * into v_network;
  insert into commerce.admin_audit_log(network_id, action, note)
    values (v_network.id, 'network-configured', 'Publisher permissions and data access confirmed by administrator');
  return jsonb_build_object('slug', v_network.slug, 'name', v_network.name, 'enabled', v_network.enabled);
end;
$function$;

create function public.pm_disable_online_deal_network(p_slug text) returns jsonb
language plpgsql security definer
set search_path = pg_catalog
as $function$
declare
  v_network commerce.affiliate_networks%rowtype;
begin
  update commerce.affiliate_networks
    set enabled = false, updated_at = now()
    where slug = p_slug
    returning * into v_network;
  if not found then raise exception 'Affiliate network not found'; end if;
  insert into commerce.admin_audit_log(network_id, action, note)
    values (v_network.id, 'network-disabled', 'Administrator disabled source; its offers are hidden');
  return jsonb_build_object('slug', v_network.slug, 'enabled', v_network.enabled);
end;
$function$;

create function public.pm_import_online_deals(p_offers jsonb) returns jsonb
language plpgsql security definer
set search_path = pg_catalog
as $function$
declare
  v_offer jsonb;
  v_network commerce.affiliate_networks%rowtype;
  v_deal commerce.online_deals%rowtype;
  v_inserted integer;
  v_index bigint;
  v_results jsonb := '[]'::jsonb;
  v_current numeric;
  v_reference numeric;
  v_verified_at timestamptz;
  v_expires_at timestamptz;
  v_source text;
  v_evidence_url text;
  v_source_payload jsonb;
begin
  if jsonb_typeof(p_offers) is distinct from 'array'
     or jsonb_array_length(p_offers) < 1
     or jsonb_array_length(p_offers) > 100 then
    raise exception 'Import must contain between 1 and 100 offers';
  end if;

  for v_offer, v_index in
    select item.value, item.ordinality
    from jsonb_array_elements(p_offers) with ordinality as item(value, ordinality)
    order by item.ordinality
  loop
    if jsonb_typeof(v_offer) is distinct from 'object' then
      raise exception 'Offer % must be a JSON object', v_index;
    end if;
    select * into v_network from commerce.affiliate_networks
      where slug = v_offer->>'networkSlug' and enabled and terms_verified;
    if not found then raise exception 'Offer % has no enabled authorized network', v_index; end if;

    if lower(coalesce(v_offer->>'referencePriceVerified', '')) not in ('true', '1', 'yes', 'on') then
      raise exception 'Offer % has no human-verified reference price assertion', v_index;
    end if;
    v_current := (v_offer->>'currentPrice')::numeric;
    v_reference := (v_offer->>'referencePrice')::numeric;
    v_verified_at := (v_offer->>'verifiedAt')::timestamptz;
    v_expires_at := (v_offer->>'expiresAt')::timestamptz;
    v_source := btrim(coalesce(v_offer->>'referencePriceSource', ''));
    v_evidence_url := v_offer->>'priceEvidenceUrl';
    v_source_payload := coalesce(v_offer->'sourcePayload', '{}'::jsonb);
    if v_current <= 0 or v_reference <= v_current then raise exception 'Offer % has invalid prices', v_index; end if;
    if v_source = '' or length(v_source) > 180 or v_evidence_url is null
       or not commerce.url_host_is_allowed(v_evidence_url, v_network.allowed_hosts) then
      raise exception 'Offer % has missing or unauthorized price evidence', v_index;
    end if;
    if v_verified_at > statement_timestamp() + interval '2 minutes'
       or v_verified_at + make_interval(hours => v_network.max_data_age_hours) <= statement_timestamp()
       or v_expires_at <= statement_timestamp() then
      raise exception 'Offer % is stale or expired', v_index;
    end if;
    if jsonb_typeof(v_source_payload) is distinct from 'object' then
      raise exception 'Offer % source payload must be an object', v_index;
    end if;
    if not commerce.url_host_is_allowed(v_offer->>'affiliateUrl', v_network.allowed_hosts)
       or not commerce.url_host_is_allowed(v_offer->>'retailerUrl', v_network.allowed_hosts)
       or (nullif(v_offer->>'imageUrl', '') is not null
           and not commerce.url_host_is_allowed(v_offer->>'imageUrl', v_network.allowed_hosts)) then
      raise exception 'Offer % includes a URL outside the approved network hosts', v_index;
    end if;

    insert into commerce.online_deals(
      network_id, external_offer_id, dedupe_key, title, description, retailer, category,
      current_price, reference_price, reference_price_source, price_evidence_url,
      reference_price_verified, currency, affiliate_url, retailer_url, image_url,
      verified_at, expires_at, source_payload
    ) values (
      v_network.id,
      nullif(v_offer->>'externalOfferId', ''),
      v_offer->>'dedupeKey',
      v_offer->>'title',
      coalesce(v_offer->>'description', ''),
      v_offer->>'retailer',
      v_offer->>'category',
      v_current,
      v_reference,
      v_source,
      v_evidence_url,
      true,
      coalesce(v_offer->>'currency', 'USD'),
      v_offer->>'affiliateUrl',
      v_offer->>'retailerUrl',
      nullif(v_offer->>'imageUrl', ''),
      v_verified_at,
      v_expires_at,
      v_source_payload
    ) on conflict (network_id, dedupe_key) do nothing
    returning * into v_deal;

    get diagnostics v_inserted = row_count;
    if v_inserted = 0 then
      select * into v_deal from commerce.online_deals
        where network_id = v_network.id and dedupe_key = v_offer->>'dedupeKey';
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'index', v_index - 1, 'id', v_deal.id, 'duplicate', true, 'status', v_deal.status
      ));
    else
      insert into commerce.admin_audit_log(deal_id, network_id, action, to_status)
        values (v_deal.id, v_network.id, 'imported', 'pending');
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'index', v_index - 1, 'id', v_deal.id, 'duplicate', false, 'status', 'pending'
      ));
    end if;
  end loop;
  return v_results;
end;
$function$;

create function public.pm_admin_list_online_deals(p_status text default null) returns jsonb
language sql stable security definer
set search_path = pg_catalog
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'title', d.title, 'description', d.description, 'retailer', d.retailer,
    'category', d.category, 'current_price', d.current_price, 'reference_price', d.reference_price,
    'reference_price_source', d.reference_price_source, 'price_evidence_url', d.price_evidence_url,
    'reference_price_verified', d.reference_price_verified, 'discount_percent', d.discount_percent,
    'currency', d.currency, 'affiliate_url', d.affiliate_url, 'retailer_url', d.retailer_url,
    'image_url', d.image_url, 'verified_at', d.verified_at, 'expires_at', d.expires_at,
    'status', d.status, 'review_note', d.review_note, 'network_slug', n.slug,
    'external_offer_id', d.external_offer_id
  ) order by d.created_at desc), '[]'::jsonb)
  from commerce.online_deals as d
  join commerce.affiliate_networks as n on n.id = d.network_id
  where p_status is null or d.status = p_status;
$function$;

create function public.pm_transition_online_deal(p_deal_id uuid, p_action text, p_note text default '') returns jsonb
language plpgsql security definer
set search_path = pg_catalog
as $function$
declare
  v_deal commerce.online_deals%rowtype;
  v_network commerce.affiliate_networks%rowtype;
  v_previous_status text;
  v_next_status text;
begin
  select * into v_deal from commerce.online_deals where id = p_deal_id for update;
  if not found then raise exception 'Offer not found'; end if;
  v_previous_status := v_deal.status;

  if p_action = 'approve' and v_deal.status = 'pending' then
    v_next_status := 'approved';
  elsif p_action = 'reject' and v_deal.status in ('pending', 'approved') then
    v_next_status := 'rejected';
  elsif p_action = 'expire' and v_deal.status in ('pending', 'approved', 'published') then
    v_next_status := 'expired';
  elsif p_action = 'publish' and v_deal.status = 'approved' then
    select * into v_network from commerce.affiliate_networks where id = v_deal.network_id;
    if not found or not v_network.enabled or not v_network.terms_verified
       or v_deal.reference_price_verified is not true
       or not commerce.url_host_is_allowed(v_deal.price_evidence_url, v_network.allowed_hosts)
       or v_deal.expires_at <= statement_timestamp()
       or v_deal.verified_at + make_interval(hours => v_network.max_data_age_hours) <= statement_timestamp() then
      raise exception 'Offer is expired, stale, unverified, or its network is not authorized';
    end if;
    v_next_status := 'published';
  else
    raise exception 'Invalid offer status transition';
  end if;

  update commerce.online_deals
    set status = v_next_status,
        review_note = left(coalesce(p_note, ''), 500),
        published_at = case when v_next_status = 'published' then statement_timestamp() else published_at end,
        updated_at = statement_timestamp()
    where id = p_deal_id
    returning * into v_deal;
  insert into commerce.admin_audit_log(deal_id, network_id, action, from_status, to_status, note)
    values (v_deal.id, v_deal.network_id, p_action, v_previous_status, v_next_status, left(coalesce(p_note, ''), 500));
  return jsonb_build_object('id', v_deal.id, 'status', v_deal.status, 'expires_at', v_deal.expires_at);
end;
$function$;

create function public.pm_expire_online_deals() returns integer
language plpgsql security definer
set search_path = pg_catalog
as $function$
declare
  v_deal commerce.online_deals%rowtype;
  v_count integer := 0;
begin
  for v_deal in
    select * from commerce.online_deals
    where status in ('pending', 'approved', 'published') and expires_at <= statement_timestamp()
    for update skip locked
  loop
    update commerce.online_deals set status = 'expired', updated_at = statement_timestamp()
      where id = v_deal.id;
    insert into commerce.admin_audit_log(deal_id, network_id, action, from_status, to_status)
      values (v_deal.id, v_deal.network_id, 'automatic-expiration', v_deal.status, 'expired');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

create function public.pm_online_deals_login_limited(p_ip_hash text, p_record_failure boolean default false) returns boolean
language plpgsql security definer
set search_path = pg_catalog
as $function$
declare
  v_attempts smallint;
  v_started timestamptz;
begin
  delete from commerce.admin_login_failures
    where updated_at < statement_timestamp() - interval '1 day';
  if p_ip_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  insert into commerce.admin_login_failures(ip_hash)
    values (p_ip_hash) on conflict (ip_hash) do nothing;
  select failed_attempts, window_started_at into v_attempts, v_started
    from commerce.admin_login_failures where ip_hash = p_ip_hash for update;
  if v_started <= statement_timestamp() - interval '15 minutes' then
    update commerce.admin_login_failures
      set failed_attempts = 0, window_started_at = statement_timestamp(), updated_at = statement_timestamp()
      where ip_hash = p_ip_hash;
    v_attempts := 0;
  end if;
  if v_attempts >= 5 then return false; end if;
  if p_record_failure then
    update commerce.admin_login_failures
      set failed_attempts = least(failed_attempts + 1, 5), updated_at = statement_timestamp()
      where ip_hash = p_ip_hash;
  end if;
  return true;
end;
$function$;

create function public.pm_record_online_deal_click(p_deal_id uuid, p_event_id uuid, p_ip_hash text) returns boolean
language plpgsql security definer
set search_path = pg_catalog
as $function$
declare
  v_deal commerce.online_deals%rowtype;
  v_network commerce.affiliate_networks%rowtype;
  v_inserted integer;
  v_recent integer;
begin
  if p_ip_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  select * into v_deal from commerce.online_deals
    where id = p_deal_id and status = 'published' and expires_at > statement_timestamp();
  if not found then return false; end if;
  select * into v_network from commerce.affiliate_networks
    where id = v_deal.network_id and enabled and terms_verified and tracking_mode = 'first_party_event';
  if not found then return false; end if;

  -- Serialize each hashed-IP bucket to make the daily limit race-safe.
  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));
  if exists (select 1 from commerce.affiliate_click_events where event_id = p_event_id) then
    return false;
  end if;
  delete from commerce.affiliate_click_events
    where created_at < statement_timestamp() - interval '90 days';
  select count(*) into v_recent from commerce.affiliate_click_events
    where ip_hash = p_ip_hash and created_at > statement_timestamp() - interval '1 day';
  if v_recent >= 100 then return false; end if;
  insert into commerce.affiliate_click_events(event_id, deal_id, ip_hash)
    values (p_event_id, p_deal_id, p_ip_hash)
    on conflict (event_id) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted = 1;
end;
$function$;

create function public.pm_enqueue_online_deal_distribution(
  p_deal_id uuid, p_channel text, p_scheduled_at timestamptz, p_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog
as $function$
declare
  v_deal commerce.online_deals%rowtype;
  v_network commerce.affiliate_networks%rowtype;
  v_job commerce.distribution_jobs%rowtype;
begin
  select * into v_deal from commerce.online_deals
    where id = p_deal_id and status = 'published' and expires_at > statement_timestamp();
  if not found then raise exception 'Only active published offers may be queued'; end if;
  select * into v_network from commerce.affiliate_networks where id = v_deal.network_id;
  if not found or not v_network.enabled or not v_network.terms_verified
     or v_deal.verified_at + make_interval(hours => v_network.max_data_age_hours) <= statement_timestamp() then
    raise exception 'Offer or source is stale or disabled';
  end if;
  if p_channel not in ('email', 'social') or jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) is distinct from 'object' then
    raise exception 'Invalid distribution request';
  end if;
  insert into commerce.distribution_jobs(deal_id, channel, scheduled_at, payload)
    values (p_deal_id, p_channel, coalesce(p_scheduled_at, statement_timestamp()), coalesce(p_payload, '{}'::jsonb))
    returning * into v_job;
  insert into commerce.admin_audit_log(deal_id, action, note)
    values (p_deal_id, 'distribution-queued', p_channel);
  return jsonb_build_object('id', v_job.id, 'status', v_job.status, 'scheduled_at', v_job.scheduled_at);
end;
$function$;

-- SECURITY DEFINER is required for the narrow RPC boundary, so search_path is pinned and every
-- function is explicitly revoked from PUBLIC/anon/authenticated before the intended grant.
revoke all on function commerce.url_host_is_allowed(text, text[]) from public, anon, authenticated;
revoke all on function public.pm_list_published_online_deals(text, text, text, integer) from public, anon, authenticated;
revoke all on function public.pm_get_online_deal_network(text) from public, anon, authenticated;
revoke all on function public.pm_admin_list_online_deal_networks() from public, anon, authenticated;
revoke all on function public.pm_add_online_deal_network(text, text, text, text[], text, integer, boolean) from public, anon, authenticated;
revoke all on function public.pm_disable_online_deal_network(text) from public, anon, authenticated;
revoke all on function public.pm_import_online_deals(jsonb) from public, anon, authenticated;
revoke all on function public.pm_admin_list_online_deals(text) from public, anon, authenticated;
revoke all on function public.pm_transition_online_deal(uuid, text, text) from public, anon, authenticated;
revoke all on function public.pm_expire_online_deals() from public, anon, authenticated;
revoke all on function public.pm_online_deals_login_limited(text, boolean) from public, anon, authenticated;
revoke all on function public.pm_record_online_deal_click(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.pm_enqueue_online_deal_distribution(uuid, text, timestamptz, jsonb) from public, anon, authenticated;

grant execute on function public.pm_list_published_online_deals(text, text, text, integer) to anon, authenticated, service_role;
grant execute on function public.pm_get_online_deal_network(text) to service_role;
grant execute on function public.pm_admin_list_online_deal_networks() to service_role;
grant execute on function public.pm_add_online_deal_network(text, text, text, text[], text, integer, boolean) to service_role;
grant execute on function public.pm_disable_online_deal_network(text) to service_role;
grant execute on function public.pm_import_online_deals(jsonb) to service_role;
grant execute on function public.pm_admin_list_online_deals(text) to service_role;
grant execute on function public.pm_transition_online_deal(uuid, text, text) to service_role;
grant execute on function public.pm_expire_online_deals() to service_role;
grant execute on function public.pm_online_deals_login_limited(text, boolean) to service_role;
grant execute on function public.pm_record_online_deal_click(uuid, uuid, text) to service_role;
grant execute on function public.pm_enqueue_online_deal_distribution(uuid, text, timestamptz, jsonb) to service_role;
