(function(){
  'use strict';
  const grid=document.getElementById('onlineGrid');
  const message=document.getElementById('onlineMessage');
  const empty=document.getElementById('onlineEmpty');
  const search=document.getElementById('onlineSearch');
  const category=document.getElementById('onlineCategory');
  const sort=document.getElementById('onlineSort');
  const count=document.getElementById('onlineCount');
  let offers=[];
  let timer;
  function node(tag,className,value){
    const element=document.createElement(tag);
    if(className)element.className=className;
    if(value!=null)element.textContent=String(value);
    return element;
  }
  function safeImage(value){
    try{const url=new URL(value);return url.protocol==='https:'?url.href:'';}catch{return '';}
  }
  function money(value,currency){
    const amount=Number(value);
    if(!Number.isFinite(amount))return 'Price unavailable';
    try{return new Intl.NumberFormat('en-US',{style:'currency',currency:currency||'USD'}).format(amount);}catch{return '$'+amount.toFixed(2);}
  }
  function date(value){
    const parsed=new Date(value);
    return Number.isNaN(parsed.getTime())?'Expiration unavailable':parsed.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
  }
  function renderCard(offer){
    const card=node('article','online-card');
    const image=node('div','online-card-image');
    const src=safeImage(offer.image_url);
    if(src){
      const img=node('img');img.src=src;img.alt=offer.image_alt||('Product image for '+offer.title);img.loading='lazy';img.decoding='async';image.appendChild(img);
    }else image.appendChild(node('span','online-card-placeholder','PM'));
    card.appendChild(image);
    const body=node('div','online-card-body');
    const meta=node('div','online-card-meta');
    meta.append(node('span','',offer.retailer),node('span','',offer.category));
    body.appendChild(meta);
    body.appendChild(node('h3','',offer.title));
    if(offer.description)body.appendChild(node('p','online-card-description',offer.description));
    const prices=node('div','online-prices');
    prices.appendChild(node('strong','online-current-price',money(offer.current_price,offer.currency)));
    prices.appendChild(node('span','online-reference-price','Ref. '+money(offer.reference_price,offer.currency)));
    const discount=Number(offer.discount_percent);
    if(Number.isFinite(discount)&&discount>0&&discount<100)prices.appendChild(node('span','online-discount',Math.round(discount)+'% off'));
    body.appendChild(prices);
    body.appendChild(node('p','online-verified','Price verified '+date(offer.verified_at)+' · reference source: '+(offer.reference_price_source||'authorized feed')));
    body.appendChild(node('p','online-expiry','Offer ends '+date(offer.expires_at)));
    body.appendChild(node('p','online-disclosure',offer.disclosure||'Affiliate disclosure: Price Market may earn from qualifying purchases.'));
    const buy=node('div','online-buy');
    let href='';
    try{const url=new URL(offer.affiliate_url);if(url.protocol==='https:')href=url.href;}catch{}
    if(href){
      const link=node('a','btn primary','View offer');
      link.href=href;link.target='_blank';link.rel='sponsored noopener noreferrer';link.setAttribute('aria-label','View '+offer.title+' offer from '+offer.retailer+' (opens in a new tab)');
      link.addEventListener('click',function(){
        if(!window.crypto||!crypto.randomUUID)return;
        const payload={action:'click',dealId:offer.id,eventId:crypto.randomUUID()};
        fetch('/api/online-deals',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),keepalive:true}).catch(function(){});
      });
      buy.appendChild(link);
    }
    body.appendChild(buy);card.appendChild(body);
    return card;
  }
  function render(){
    const query=search.value.trim().toLowerCase(),selected=category.value;
    const filtered=offers.filter(offer=>(!selected||offer.category===selected)&&(!query||[offer.title,offer.retailer,offer.description,offer.category].join(' ').toLowerCase().includes(query)));
    if(sort.value==='discount')filtered.sort((a,b)=>Number(b.discount_percent)-Number(a.discount_percent));
    else if(sort.value==='price-low')filtered.sort((a,b)=>Number(a.current_price)-Number(b.current_price));
    else filtered.sort((a,b)=>Date.parse(b.created_at||b.verified_at)-Date.parse(a.created_at||a.verified_at));
    grid.replaceChildren(...filtered.map(renderCard));
    count.textContent=filtered.length+' '+(filtered.length===1?'offer':'offers');
    const noOffers=filtered.length===0;
    grid.hidden=noOffers;empty.hidden=!noOffers;message.hidden=true;
  }
  async function load(){
    message.hidden=false;message.removeAttribute('data-error');message.textContent='Loading approved offers…';grid.hidden=true;empty.hidden=true;
    const params=new URLSearchParams({q:search.value.trim(),category:category.value,sort:sort.value});
    try{
      const response=await fetch('/api/online-deals?'+params.toString(),{headers:{Accept:'application/json'}});
      if(!response.ok)throw new Error('feed');
      const data=await response.json();offers=Array.isArray(data.deals)?data.deals:[];
      render();
    }catch{
      count.textContent='';
      message.dataset.error='true';
      message.textContent='Online Deals are temporarily unavailable. No unverified offers are shown.';
    }
  }
  function refresh(){clearTimeout(timer);timer=setTimeout(load,160);}
  search.addEventListener('input',refresh);category.addEventListener('change',load);sort.addEventListener('change',load);
  document.getElementById('onlineReset').addEventListener('click',function(){search.value='';category.value='';sort.value='newest';load();});
  load();
})();
