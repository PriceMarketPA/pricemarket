'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { CATEGORY_OPTIONS, DISCLOSURE, normalizeDeal, parseCsv, parseImportPayload } = require('../lib/online-deals-core');
const { getAffiliateAdapter, registerAffiliateAdapter } = require('../lib/affiliate-networks');
const { createHandler: createPublicHandler, allowedOrigin } = require('../api/online-deals');
const { createHandler: createAdminHandler, approvedOrigin, makeSession, verifySession, validNetworkInput } = require('../api/online-deals-admin');

// Synthetic .example-domain fixtures are test-only and must never be imported or seeded as live offers.
const NOW = Date.UTC(2026, 11, 1, 16, 0, 0);
const network = {slug:'network-alpha',enabled:true,terms_verified:true,allowed_hosts:['retailer.example','aff.example'],max_data_age_hours:24,adapter_key:'manual-import',tracking_mode:'none'};
const valid = overrides => ({
  title:'Insulated travel mug',retailer:'Example Retailer',category:'Home & Kitchen',
  currentPrice:'19.99',referencePrice:'29.99',referencePriceVerified:true,referencePriceSource:'Authorized feed: listPrice field',priceEvidenceUrl:'https://retailer.example/pricing/mug-42',
  verifiedAt:new Date(NOW-15*60_000).toISOString(),expiresAt:new Date(NOW+86_400_000).toISOString(),
  affiliateUrl:'https://aff.example/click?id=authorized-42',retailerUrl:'https://retailer.example/products/mug-42',
  externalOfferId:'mug-42',description:'Vacuum insulated steel travel mug.',imageUrl:'https://retailer.example/images/mug.jpg',...overrides
});
function response(){return{statusCode:0,headers:{},body:'',setHeader(k,v){this.headers[k]=v;},end(body){this.body=body;this.data=JSON.parse(body);}};}
const adminEnv={VERCEL_ENV:'production',SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only-test-key',ONLINE_DEALS_ADMIN_PASSWORD:'a-long-test-password-for-admin',ONLINE_DEALS_SESSION_SECRET:'x'.repeat(48)};
const headers={origin:'https://pricemarketpa.com',host:'pricemarketpa.com','x-forwarded-for':'203.0.113.10'};

test('valid offers normalize, compute discount, preserve reference evidence, and require network allowlists',()=>{
  const result=normalizeDeal(valid(),network,{now:NOW});
  assert.equal(result.discountPercent,33.34);
  assert.equal(result.referencePriceSource,'Authorized feed: listPrice field');
  assert.equal(result.disclosure,DISCLOSURE);
  assert.equal(result.currency,'USD');
  assert.equal(result.affiliateUrl,'https://aff.example/click?id=authorized-42');
  assert.ok(result.dedupeKey);
  assert.ok(CATEGORY_OPTIONS.includes(result.category));
});
test('rejects missing data, unverified reference price, stale prices, expiry, and hostile links',()=>{
  const cases=[
    [valid({title:''}),/Title is required/],
    [valid({referencePriceVerified:false}),/Reference price must be verified/],
    [valid({referencePriceSource:''}),/Reference price source is required/],
    [valid({currentPrice:'0'}),/Current price must be greater than zero/],
    [valid({referencePrice:'19.99'}),/Reference price must be higher/],
    [valid({verifiedAt:new Date(NOW-25*60*60_000).toISOString()}),/freshness limit/],
    [valid({expiresAt:new Date(NOW-1000).toISOString()}),/Expiration must be in the future/],
    [valid({category:'Fictional category'}),/supported category/],
    [valid({retailerUrl:'http://retailer.example/item'}),/HTTPS URL/],
    [valid({affiliateUrl:'https://attacker.example/click'}),/not allowlisted/],
    [valid({imageUrl:'https://tracker.example/pixel.png'}),/not allowlisted/],
    [valid({affiliateUrl:'https://user:pass@aff.example/click'}),/without credentials/]
  ];
  for(const [item,pattern] of cases)assert.throws(()=>normalizeDeal(item,network,{now:NOW}),pattern);
});
test('duplicate key is stable for repeated source IDs and scoped to a network',()=>{
  const a=normalizeDeal(valid(),network,{now:NOW});
  const b=normalizeDeal(valid({currentPrice:'18.99',expiresAt:new Date(NOW+2*86_400_000).toISOString()}),network,{now:NOW});
  assert.equal(a.dedupeKey,b.dedupeKey);
  assert.notEqual(a.dedupeKey,normalizeDeal(valid(),{...network,slug:'network-beta'},{now:NOW}).dedupeKey);
});
test('CSV parser handles quoted comma, quote, and newline fields',()=>{
  const csv='title,retailer,category,currentPrice,referencePrice,referencePriceVerified,referencePriceSource,priceEvidenceUrl,verifiedAt,expiresAt,affiliateUrl,retailerUrl,description\n'+
    '"Mug, insulated","Example Retailer","Home & Kitchen",19.99,29.99,true,"feed listPrice",https://retailer.example/pricing/mug-42,2026-12-01T15:45:00Z,2026-12-05T00:00:00Z,https://aff.example/a,https://retailer.example/mug,"Says ""hello""\nand keeps coffee warm"';
  const rows=parseCsv(csv);
  assert.equal(rows.length,1);
  assert.equal(rows[0].title,'Mug, insulated');
  assert.equal(rows[0].description,'Says "hello"\nand keeps coffee warm');
  assert.equal(parseImportPayload({format:'csv',text:csv,networkSlug:'network-alpha'})[0].networkSlug,'network-alpha');
});
test('JSON imports require array/items shape and enforce row and byte limits',()=>{
  assert.equal(parseImportPayload({format:'json',text:JSON.stringify({items:[valid()]}),networkSlug:'network-alpha'}).length,1);
  assert.throws(()=>parseImportPayload({format:'xml',text:'<x/>',networkSlug:'network-alpha'}),/Only CSV and JSON/);
  assert.throws(()=>parseImportPayload({format:'json',text:'{}',networkSlug:'network-alpha'}),/items array/);
  assert.throws(()=>parseImportPayload({format:'json',text:'x'.repeat(1_000_001),networkSlug:'network-alpha'}),/1 MB/);
  assert.throws(()=>parseCsv('"unclosed'),/unclosed/);
});
test('network adapter registry permits extensions and rejects duplicates',()=>{
  assert.deepEqual(getAffiliateAdapter('manual-import').importFormats,['csv','json']);
  assert.equal(getAffiliateAdapter('unknown-network'),null);
  assert.throws(()=>registerAffiliateAdapter({key:'manual-import'}),/already registered/);
  assert.throws(()=>registerAffiliateAdapter({key:'Bad Key'}),/URL-safe/);
});
test('network setup requires accepted terms and exact allowed hostnames',()=>{
  assert.throws(()=>validNetworkInput({slug:'valid',name:'Network',adapterKey:'manual-import',allowedHosts:'shop.example',termsVerified:false}),/terms have been reviewed/);
  assert.throws(()=>validNetworkInput({slug:'bad',name:'Network',adapterKey:'manual-import',allowedHosts:'*.example.com',termsVerified:true}),/valid approved/);
  const config=validNetworkInput({slug:'network-a',name:'Network A',adapterKey:'manual-import',allowedHosts:'shop.example, aff.example',termsVerified:true,trackingMode:'none',maxDataAgeHours:'24'});
  assert.deepEqual(config.allowedHosts,['shop.example','aff.example']);
});
test('admin origin checks reject missing and untrusted origins and trust Vercel Preview hosts',()=>{
  assert.equal(approvedOrigin({headers},{VERCEL_ENV:'production'}),true);
  assert.equal(approvedOrigin({headers:{host:'pricemarketpa.com'}},{VERCEL_ENV:'production'}),false);
  assert.equal(approvedOrigin({headers:{...headers,origin:'https://attacker.example'}},{VERCEL_ENV:'production'}),false);
  const preview={VERCEL_ENV:'preview',VERCEL_URL:'pm-pr-branch-abc.vercel.app',VERCEL_BRANCH_URL:'pm-git-branch.vercel.app'};
  assert.equal(approvedOrigin({headers:{origin:'https://pm-pr-branch-abc.vercel.app',host:'pm-pr-branch-abc.vercel.app'}},preview),true);
  assert.equal(approvedOrigin({headers:{origin:'https://attacker.example',host:'attacker.example'}},preview),false);
  assert.equal(allowedOrigin({headers},{VERCEL_ENV:'production'}),true);
});
test('signed admin sessions expire and reject tampering',()=>{
  const session=makeSession('s'.repeat(40),NOW);
  assert.equal(verifySession(session,'s'.repeat(40),NOW+1000),true);
  assert.equal(verifySession(session,'s'.repeat(40),NOW+5*60*60_000),false);
  assert.equal(verifySession(session+'x','s'.repeat(40),NOW),false);
});
test('admin API rejects missing origin and applies server-side password rate limit',async()=>{
  const calls=[];
  const handler=createAdminHandler({env:adminEnv,now:()=>NOW,fetchImpl:async(url,options)=>{calls.push({url,options});return{ok:true,status:200,json:async()=>true};}});
  const badOrigin=response();
  await handler({method:'POST',url:'/api/online-deals-admin',headers:{host:'pricemarketpa.com'},body:{action:'login',password:adminEnv.ONLINE_DEALS_ADMIN_PASSWORD}},badOrigin);
  assert.equal(badOrigin.statusCode,403);
  const wrong=response();
  await handler({method:'POST',url:'/api/online-deals-admin',headers,body:{action:'login',password:'wrong'}},wrong);
  assert.equal(wrong.statusCode,401);
  assert.ok(calls.some(call=>call.url.endsWith('/pm_online_deals_login_limited')));
});
test('public API fails closed without configuration and returns only published feed RPC rows',async()=>{
  const noConfig=createPublicHandler({env:{},fetchImpl:async()=>{throw new Error('must not call');}});
  const unavailable=response();await noConfig({method:'GET',url:'/api/online-deals',headers:{}},unavailable);
  assert.equal(unavailable.statusCode,503);
  let call;
  const handler=createPublicHandler({env:{SUPABASE_URL:adminEnv.SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY:adminEnv.SUPABASE_SERVICE_ROLE_KEY},fetchImpl:async(url,options)=>{call={url,body:JSON.parse(options.body)};return{ok:true,json:async()=>[{id:'published-only'}]};}});
  const res=response();await handler({method:'GET',url:'/api/online-deals?q=mug&sort=discount',headers:{}},res);
  assert.equal(res.statusCode,200);assert.match(call.url,/pm_list_published_online_deals/);
  assert.equal(call.body.p_search,'mug');assert.equal(res.data.deals[0].id,'published-only');
});
test('migration isolates commerce schema and restricts admin RPCs to service_role',()=>{
  const sql=fs.readFileSync(path.join(__dirname,'..','supabase/migrations/20261201000000_online_deals_commerce.sql'),'utf8');
  assert.match(sql,/create schema if not exists commerce/i);
  assert.match(sql,/enable row level security/ig);
  assert.match(sql,/revoke all privileges on all tables in schema commerce from public, anon, authenticated/i);
  assert.match(sql,/grant execute on function public\.pm_list_published_online_deals[\s\S]*?to anon, authenticated, service_role/i);
  assert.match(sql,/grant execute on function public\.pm_transition_online_deal[\s\S]*?to service_role/i);
  assert.match(sql,/pm_enqueue_online_deal_distribution/);
  assert.match(sql,/pm_disable_online_deal_network/);
  assert.match(sql,/create table commerce\.distribution_jobs/);
});
test('public/admin pages include disclosure, noindex admin, responsive CSS, and no invented offers',()=>{
  const publicHtml=fs.readFileSync(path.join(__dirname,'..','online-deals.html'),'utf8');
  const adminHtml=fs.readFileSync(path.join(__dirname,'..','admin-online-deals.html'),'utf8');
  const css=fs.readFileSync(path.join(__dirname,'..','online-deals.css'),'utf8');
  assert.match(publicHtml,/noindex,follow/);assert.match(publicHtml,/Affiliate disclosure/);
  assert.match(adminHtml,/noindex,nofollow/);assert.match(adminHtml,/Pending/);assert.match(adminHtml,/type="password"/);
  assert.match(css,/@media\(max-width:560px\)/);assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
  assert.doesNotMatch(publicHtml,/Example product|Synthetic discount|fake retailer/i);
});
test('homepage links to Online Deals from main navigation, More menu, and footer',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
  assert.ok((html.match(/href="\/online-deals"/g)||[]).length>=3);
});


test('admin sign-in sets a hardened cookie and authenticated queue reads require that session',async()=>{
  const calls=[];
  const handler=createAdminHandler({env:adminEnv,now:()=>NOW,fetchImpl:async(url,options)=>{
    calls.push(url);
    if(url.endsWith('/pm_online_deals_login_limited'))return{ok:true,status:200,json:async()=>true};
    if(url.endsWith('/pm_admin_list_online_deals'))return{ok:true,status:200,json:async()=>[]};
    throw new Error('unexpected RPC');
  }});
  const login=response();
  await handler({method:'POST',url:'/api/online-deals-admin',headers,body:{action:'login',password:adminEnv.ONLINE_DEALS_ADMIN_PASSWORD}},login);
  assert.equal(login.statusCode,200);
  assert.match(login.headers['Set-Cookie'],/HttpOnly; SameSite=Strict; Max-Age=14400; Secure/);
  const cookie=login.headers['Set-Cookie'].split(';')[0];
  const queue=response();
  await handler({method:'GET',url:'/api/online-deals-admin?action=deals',headers:{host:'pricemarketpa.com','sec-fetch-site':'same-origin',cookie}},queue);
  assert.equal(queue.statusCode,200);
  assert.deepEqual(queue.data.deals,[]);
  assert.ok(calls.some(url=>url.endsWith('/pm_admin_list_online_deals')));
});

test('affiliate click collection requires same-site origin, hashes the client IP, and does not redirect',async()=>{
  let rpc;
  const handler=createPublicHandler({env:{SUPABASE_URL:adminEnv.SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY:adminEnv.SUPABASE_SERVICE_ROLE_KEY},fetchImpl:async(url,options)=>{
    rpc={url,body:JSON.parse(options.body)};
    return{ok:true,json:async()=>true};
  }});
  const denied=response();
  await handler({method:'POST',url:'/api/online-deals',headers:{host:'pricemarketpa.com'},body:{action:'click',dealId:'2b830aab-f83f-4e26-a214-58f0a6bd0838',eventId:'b3a8bd24-d65c-44f0-ae14-a63744be1911'}},denied);
  assert.equal(denied.statusCode,403);
  const res=response();
  await handler({method:'POST',url:'/api/online-deals',headers,body:{action:'click',dealId:'2b830aab-f83f-4e26-a214-58f0a6bd0838',eventId:'b3a8bd24-d65c-44f0-ae14-a63744be1911'}},res);
  assert.equal(res.statusCode,202);
  assert.equal(rpc.url.endsWith('/pm_record_online_deal_click'),true);
  assert.match(rpc.body.p_ip_hash,/^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(rpc.body).includes('203.0.113.10'),false);
});

test('no server credential names or synthetic catalog items leak into public browser scripts',()=>{
  const browser=fs.readFileSync(path.join(__dirname,'..','online-deals.js'),'utf8')+
    fs.readFileSync(path.join(__dirname,'..','online-deals.html'),'utf8');
  assert.doesNotMatch(browser,/SUPABASE_SERVICE_ROLE_KEY|ONLINE_DEALS_SESSION_SECRET|ONLINE_DEALS_ADMIN_PASSWORD|RESEND_API_KEY/);
  assert.doesNotMatch(browser,/example offer|sample discount|fixture retailer/i);
});


test('admin import validates authorized rows, inserts Pending, and reports duplicates without publishing',async()=>{
  const session=makeSession(adminEnv.ONLINE_DEALS_SESSION_SECRET,NOW);
  const cookie='pm_online_admin='+encodeURIComponent(session);
  const imported=[];
  const handler=createAdminHandler({env:adminEnv,now:()=>NOW,fetchImpl:async(url,options)=>{
    if(url.endsWith('/pm_get_online_deal_network'))return{ok:true,json:async()=>({id:'c7e264da-6f73-4e02-97d2-d28c12e79438',slug:'network-alpha',enabled:true,terms_verified:true,allowed_hosts:['retailer.example','aff.example'],max_data_age_hours:24,adapter_key:'manual-import'})};
    if(url.endsWith('/pm_import_online_deals')){
      const offers=JSON.parse(options.body).p_offers;imported.push(...offers);
      return{ok:true,json:async()=>offers.map((offer,index)=>({index,id:'c7e264da-6f73-4e02-97d2-d28c12e79439',duplicate:index>0,status:'pending'}))};
    }
    throw new Error('unexpected RPC '+url);
  }});
  const body={action:'import',format:'json',networkSlug:'network-alpha',text:JSON.stringify([valid(),valid({title:'Insulated travel mug'})])};
  const res=response();
  await handler({method:'POST',url:'/api/online-deals-admin',headers:{...headers,cookie},body},res);
  assert.equal(res.statusCode,200);
  assert.deepEqual(res.data.summary,{total:2,pending:1,duplicates:1,rejected:0});
  assert.equal(imported.length,2);
  assert.ok(imported.every(offer=>offer.discountPercent===33.34));
  assert.ok(imported.every(offer=>offer.referencePriceSource));
  assert.ok(imported.every(offer=>offer.status===undefined));
  const rejected=response();
  await handler({method:'POST',url:'/api/online-deals-admin',headers:{...headers,cookie},body:{...body,text:JSON.stringify([valid({title:''})])}},rejected);
  assert.equal(rejected.data.summary.rejected,1);
  assert.match(rejected.data.results[0].error,/Title is required/);
});

test('admin status transitions remain behind a signed session and delegate to constrained RPC',async()=>{
  const session=makeSession(adminEnv.ONLINE_DEALS_SESSION_SECRET,NOW);
  let call;
  const handler=createAdminHandler({env:adminEnv,now:()=>NOW,fetchImpl:async(url,options)=>{call={url,body:JSON.parse(options.body)};return{ok:true,json:async()=>({id:'c7e264da-6f73-4e02-97d2-d28c12e79439',status:'approved'})};}});
  const unauth=response();
  await handler({method:'POST',url:'/api/online-deals-admin',headers,body:{action:'transition',dealId:'c7e264da-6f73-4e02-97d2-d28c12e79439',transition:'publish'}},unauth);
  assert.equal(unauth.statusCode,401);
  const res=response();
  await handler({method:'POST',url:'/api/online-deals-admin',headers:{...headers,cookie:'pm_online_admin='+encodeURIComponent(session)},body:{action:'transition',dealId:'c7e264da-6f73-4e02-97d2-d28c12e79439',transition:'approve',note:'Source and pricing checked'}},res);
  assert.equal(res.statusCode,200);
  assert.ok(call.url.endsWith('/pm_transition_online_deal'));
  assert.equal(call.body.p_action,'approve');
});

test('commerce migration is structurally complete and keeps privileged RPCs private',()=>{
  const migration=fs.readFileSync(path.join(__dirname,'..','supabase','migrations','20261201000000_online_deals_commerce.sql'),'utf8');
  assert.equal((migration.match(/create function /g)||[]).length,13,'expected each commerce RPC/helper once');
  assert.equal(migration.split('$function$').length-1,26,'each function body must have a balanced delimiter');
  assert.equal(migration.includes(String.fromCharCode(92)+'n'),false,'migration must not contain literal escaped newlines');
  assert.equal(migration.includes('as $;'),false,'function bodies must be complete');
  assert.ok(migration.includes("ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{64}$')"));
  assert.ok(migration.includes('price_evidence_url text not null'));
  assert.ok(migration.includes('reference_price_verified boolean not null'));
  assert.ok(migration.includes("or h.host !~ '"));
  assert.ok(migration.includes("[a-z]{2,63}$'"));
  assert.ok(migration.includes("where updated_at < statement_timestamp() - interval '1 day'"));
  for(const table of ['affiliate_networks','online_deals','admin_audit_log','affiliate_click_events','distribution_jobs','admin_login_failures']){
    assert.ok(migration.includes('alter table commerce.'+table+' enable row level security;'));
    assert.ok(migration.includes('alter table commerce.'+table+' force row level security;'));
  }
  assert.ok(migration.includes('revoke all privileges on all tables in schema commerce from public, anon, authenticated;'));
  assert.ok(migration.includes('grant select, insert, update, delete on all tables in schema commerce to service_role;'));
  assert.ok(migration.includes('revoke all on function public.pm_transition_online_deal(uuid, text, text) from public, anon, authenticated;'));
  assert.ok(migration.includes('grant execute on function public.pm_list_published_online_deals(text, text, text, integer) to anon, authenticated, service_role;'));
  const grants=migration.split(String.fromCharCode(10)).filter(line=>line.startsWith('grant execute on function public.'));
  for(const name of ['pm_get_online_deal_network','pm_admin_list_online_deal_networks','pm_add_online_deal_network','pm_disable_online_deal_network','pm_import_online_deals','pm_admin_list_online_deals','pm_transition_online_deal','pm_expire_online_deals','pm_online_deals_login_limited','pm_record_online_deal_click','pm_enqueue_online_deal_distribution']){
    const grant=grants.find(line=>line.startsWith('grant execute on function public.'+name+'('));
    assert.ok(grant?.endsWith('to service_role;'),name+' must only be granted to service_role');
  }
  assert.ok(migration.includes("where d.status = 'published'"));
  assert.ok(migration.includes('d.expires_at > statement_timestamp()'));
  assert.ok(migration.includes('reference_price_source'));
});
