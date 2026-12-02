(function(){
  'use strict';
  const loginPanel=document.getElementById('adminLogin'),workspace=document.getElementById('adminWorkspace'),message=document.getElementById('adminMessage');
  const api='/api/online-deals-admin';
  function say(text,isError){message.textContent=text||'';message.dataset.error=isError?'true':'false';}
  async function request(action,payload,method){
    const response=await fetch(api+(method==='GET'?'?action='+encodeURIComponent(action):''),{
      method:method||'POST',credentials:'same-origin',headers:method==='GET'?{}:{'Content-Type':'application/json'},
      body:method==='GET'?undefined:JSON.stringify(Object.assign({action},payload||{}))
    });
    let data={};try{data=await response.json();}catch{}
    if(!response.ok)throw new Error(data.error||'Request failed.');
    return data;
  }
  function showWorkspace(active){loginPanel.hidden=active;workspace.hidden=!active;if(active){loadNetworks();loadDeals();}}
  async function loadNetworks(){
    try{
      const data=await request('networks',null,'GET'),items=Array.isArray(data.networks)?data.networks:[];
      const select=document.getElementById('importNetwork');
      select.replaceChildren();
      for(const network of items){if(network.enabled&&network.terms_verified){const option=document.createElement('option');option.value=network.slug;option.textContent=network.name+' ('+network.slug+')';select.appendChild(option);}}
      const list=document.getElementById('networkList');list.replaceChildren();
      if(!items.length)list.textContent='No approved sources configured yet.';
      items.forEach(network=>{
        const row=document.createElement('div');row.className='online-network-row';
        const p=document.createElement('p');p.textContent=network.name+' · '+network.allowed_hosts.join(', ')+' · tracking '+network.tracking_mode+' · '+(network.terms_verified?'terms confirmed':'terms not confirmed')+' · '+(network.enabled?'enabled':'disabled');row.appendChild(p);
        if(network.enabled){const button=element('button','btn small ghost','Disable source');button.type='button';button.addEventListener('click',async()=>{button.disabled=true;try{await request('network-state',{networkSlug:network.slug,enabled:false});say('Network disabled. Published offers from this source will leave the public feed.');await loadNetworks();}catch(error){say(error.message,true);button.disabled=false;}});row.appendChild(button);}
        list.appendChild(row);
      });
    }catch(error){say(error.message,true);}
  }
  function element(tag,className,value){const el=document.createElement(tag);if(className)el.className=className;if(value!=null)el.textContent=String(value);return el;}
  function renderDeals(items){
    const root=document.getElementById('adminDeals');root.replaceChildren();
    if(!items.length){root.appendChild(element('p','online-admin-small','No offers in this status.'));return;}
    for(const offer of items){
      const card=element('article','online-admin-deal');
      const title=element('h3','',offer.title+' — '+offer.retailer);card.appendChild(title);
      const meta=element('p','',offer.status+' · '+offer.category+' · '+offer.network_slug+' · '+offer.discount_percent+'% off');card.appendChild(meta);
      const price=element('p','','
      if(offer.review_note)card.appendChild(element('p','online-admin-small','Review note: '+offer.review_note));
      const note=document.createElement('label');note.textContent='Review note';const input=document.createElement('input');input.maxLength=500;input.placeholder='Optional note';note.appendChild(input);card.appendChild(note);
      const actions=element('div','online-admin-actions');
      const add=(label,action)=>{
        const button=element('button','btn small '+(action==='reject'?'ghost':'primary'),label);button.type='button';
        button.addEventListener('click',async()=>{button.disabled=true;try{await request('transition',{dealId:offer.id,transition:action,note:input.value});say('Offer status updated.');await loadDeals();}catch(error){say(error.message,true);button.disabled=false;}});
        actions.appendChild(button);
      };
      if(offer.status==='pending'){add('Approve','approve');add('Reject','reject');}
      if(offer.status==='approved'){add('Publish','publish');add('Reject','reject');}
      if(['pending','approved','published'].includes(offer.status)){add('Expire','expire');}
      card.appendChild(actions);root.appendChild(card);
    }
  }
  async function loadDeals(){
    try{const status=document.getElementById('adminStatus').value;const params=new URLSearchParams({action:'deals'});if(status)params.set('status',status);
      const response=await fetch(api+'?'+params.toString(),{credentials:'same-origin'});const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not load offers.');
      renderDeals(Array.isArray(data.deals)?data.deals:[]);
    }catch(error){say(error.message,true);}
  }
  document.getElementById('adminLoginForm').addEventListener('submit',async event=>{
    event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;
    try{await request('login',{password:new FormData(event.currentTarget).get('password')});event.currentTarget.reset();say('Signed in.');showWorkspace(true);}
    catch(error){say(error.message,true);}finally{button.disabled=false;}
  });
  document.getElementById('networkForm').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget,values=Object.fromEntries(new FormData(form));
    values.maxDataAgeHours=Number(values.maxDataAgeHours);values.termsVerified=form.elements.termsVerified.checked;
    try{await request('network',values);form.reset();form.elements.maxDataAgeHours.value='24';form.elements.adapterKey.value='manual-import';say('Approved source saved.');await loadNetworks();}
    catch(error){say(error.message,true);}
  });
  document.getElementById('importForm').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget,file=form.elements.file.files[0];if(!file)return;
    if(file.size>1_000_000){say('Import file must be 1 MB or smaller.',true);return;}
    const format=file.name.toLowerCase().endsWith('.csv')?'csv':file.name.toLowerCase().endsWith('.json')?'json':'';
    if(!format){say('Choose a .csv or .json file.',true);return;}
    try{
      const result=await request('import',{format,networkSlug:form.elements.networkSlug.value,text:await file.text()});
      form.reset();say('Import complete: '+result.summary.pending+' pending, '+result.summary.duplicates+' duplicates, '+result.summary.rejected+' rejected.');
      const output=document.getElementById('importResults');output.replaceChildren();
      result.results.forEach(row=>{const p=document.createElement('p');p.textContent=row.result.toUpperCase()+': '+row.title+(row.error?' — '+row.error:'');output.appendChild(p);});
      await loadDeals();
    }
    catch(error){say(error.message,true);}
  });
  document.getElementById('adminStatus').addEventListener('change',loadDeals);
  document.getElementById('reloadDeals').addEventListener('click',loadDeals);
  document.getElementById('expireDue').addEventListener('click',async()=>{try{const result=await request('expire-due',{});say(result.expired+' expired offers moved out of active review/published status.');await loadDeals();}catch(error){say(error.message,true);}});
  document.getElementById('adminLogout').addEventListener('click',async()=>{try{await request('logout',{});}finally{showWorkspace(false);say('Signed out.');}});
  request('session',null,'GET').then(()=>showWorkspace(true)).catch(()=>showWorkspace(false));
})();
+Number(offer.current_price).toFixed(2)+' (reference 
      if(offer.review_note)card.appendChild(element('p','online-admin-small','Review note: '+offer.review_note));
      const note=document.createElement('label');note.textContent='Review note';const input=document.createElement('input');input.maxLength=500;input.placeholder='Optional note';note.appendChild(input);card.appendChild(note);
      const actions=element('div','online-admin-actions');
      const add=(label,action)=>{
        const button=element('button','btn small '+(action==='reject'?'ghost':'primary'),label);button.type='button';
        button.addEventListener('click',async()=>{button.disabled=true;try{await request('transition',{dealId:offer.id,transition:action,note:input.value});say('Offer status updated.');await loadDeals();}catch(error){say(error.message,true);button.disabled=false;}});
        actions.appendChild(button);
      };
      if(offer.status==='pending'){add('Approve','approve');add('Reject','reject');}
      if(offer.status==='approved'){add('Publish','publish');add('Reject','reject');}
      if(['pending','approved','published'].includes(offer.status)){add('Expire','expire');}
      card.appendChild(actions);root.appendChild(card);
    }
  }
  async function loadDeals(){
    try{const status=document.getElementById('adminStatus').value;const params=new URLSearchParams({action:'deals'});if(status)params.set('status',status);
      const response=await fetch(api+'?'+params.toString(),{credentials:'same-origin'});const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not load offers.');
      renderDeals(Array.isArray(data.deals)?data.deals:[]);
    }catch(error){say(error.message,true);}
  }
  document.getElementById('adminLoginForm').addEventListener('submit',async event=>{
    event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;
    try{await request('login',{password:new FormData(event.currentTarget).get('password')});event.currentTarget.reset();say('Signed in.');showWorkspace(true);}
    catch(error){say(error.message,true);}finally{button.disabled=false;}
  });
  document.getElementById('networkForm').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget,values=Object.fromEntries(new FormData(form));
    values.maxDataAgeHours=Number(values.maxDataAgeHours);values.termsVerified=form.elements.termsVerified.checked;
    try{await request('network',values);form.reset();form.elements.maxDataAgeHours.value='24';form.elements.adapterKey.value='manual-import';say('Approved source saved.');await loadNetworks();}
    catch(error){say(error.message,true);}
  });
  document.getElementById('importForm').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget,file=form.elements.file.files[0];if(!file)return;
    if(file.size>1_000_000){say('Import file must be 1 MB or smaller.',true);return;}
    const format=file.name.toLowerCase().endsWith('.csv')?'csv':file.name.toLowerCase().endsWith('.json')?'json':'';
    if(!format){say('Choose a .csv or .json file.',true);return;}
    try{
      const result=await request('import',{format,networkSlug:form.elements.networkSlug.value,text:await file.text()});
      form.reset();say('Import complete: '+result.summary.pending+' pending, '+result.summary.duplicates+' duplicates, '+result.summary.rejected+' rejected.');
      const output=document.getElementById('importResults');output.replaceChildren();
      result.results.forEach(row=>{const p=document.createElement('p');p.textContent=row.result.toUpperCase()+': '+row.title+(row.error?' — '+row.error:'');output.appendChild(p);});
      await loadDeals();
    }
    catch(error){say(error.message,true);}
  });
  document.getElementById('adminStatus').addEventListener('change',loadDeals);
  document.getElementById('reloadDeals').addEventListener('click',loadDeals);
  document.getElementById('expireDue').addEventListener('click',async()=>{try{const result=await request('expire-due',{});say(result.expired+' expired offers moved out of active review/published status.');await loadDeals();}catch(error){say(error.message,true);}});
  document.getElementById('adminLogout').addEventListener('click',async()=>{try{await request('logout',{});}finally{showWorkspace(false);say('Signed out.');}});
  request('session',null,'GET').then(()=>showWorkspace(true)).catch(()=>showWorkspace(false));
})();
+Number(offer.reference_price).toFixed(2)+') · reference source: '+(offer.reference_price_source||'not supplied'));card.appendChild(price);
      card.appendChild(element('p','online-admin-small','Price evidence URL: '+(offer.price_evidence_url||'not supplied')));
      card.appendChild(element('p','online-admin-small','Verified '+new Date(offer.verified_at).toLocaleString()+' · expires '+new Date(offer.expires_at).toLocaleString()));
      if(offer.review_note)card.appendChild(element('p','online-admin-small','Review note: '+offer.review_note));
      const note=document.createElement('label');note.textContent='Review note';const input=document.createElement('input');input.maxLength=500;input.placeholder='Optional note';note.appendChild(input);card.appendChild(note);
      const actions=element('div','online-admin-actions');
      const add=(label,action)=>{
        const button=element('button','btn small '+(action==='reject'?'ghost':'primary'),label);button.type='button';
        button.addEventListener('click',async()=>{button.disabled=true;try{await request('transition',{dealId:offer.id,transition:action,note:input.value});say('Offer status updated.');await loadDeals();}catch(error){say(error.message,true);button.disabled=false;}});
        actions.appendChild(button);
      };
      if(offer.status==='pending'){add('Approve','approve');add('Reject','reject');}
      if(offer.status==='approved'){add('Publish','publish');add('Reject','reject');}
      if(['pending','approved','published'].includes(offer.status)){add('Expire','expire');}
      card.appendChild(actions);root.appendChild(card);
    }
  }
  async function loadDeals(){
    try{const status=document.getElementById('adminStatus').value;const params=new URLSearchParams({action:'deals'});if(status)params.set('status',status);
      const response=await fetch(api+'?'+params.toString(),{credentials:'same-origin'});const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not load offers.');
      renderDeals(Array.isArray(data.deals)?data.deals:[]);
    }catch(error){say(error.message,true);}
  }
  document.getElementById('adminLoginForm').addEventListener('submit',async event=>{
    event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;
    try{await request('login',{password:new FormData(event.currentTarget).get('password')});event.currentTarget.reset();say('Signed in.');showWorkspace(true);}
    catch(error){say(error.message,true);}finally{button.disabled=false;}
  });
  document.getElementById('networkForm').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget,values=Object.fromEntries(new FormData(form));
    values.maxDataAgeHours=Number(values.maxDataAgeHours);values.termsVerified=form.elements.termsVerified.checked;
    try{await request('network',values);form.reset();form.elements.maxDataAgeHours.value='24';form.elements.adapterKey.value='manual-import';say('Approved source saved.');await loadNetworks();}
    catch(error){say(error.message,true);}
  });
  document.getElementById('importForm').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget,file=form.elements.file.files[0];if(!file)return;
    if(file.size>1_000_000){say('Import file must be 1 MB or smaller.',true);return;}
    const format=file.name.toLowerCase().endsWith('.csv')?'csv':file.name.toLowerCase().endsWith('.json')?'json':'';
    if(!format){say('Choose a .csv or .json file.',true);return;}
    try{
      const result=await request('import',{format,networkSlug:form.elements.networkSlug.value,text:await file.text()});
      form.reset();say('Import complete: '+result.summary.pending+' pending, '+result.summary.duplicates+' duplicates, '+result.summary.rejected+' rejected.');
      const output=document.getElementById('importResults');output.replaceChildren();
      result.results.forEach(row=>{const p=document.createElement('p');p.textContent=row.result.toUpperCase()+': '+row.title+(row.error?' — '+row.error:'');output.appendChild(p);});
      await loadDeals();
    }
    catch(error){say(error.message,true);}
  });
  document.getElementById('adminStatus').addEventListener('change',loadDeals);
  document.getElementById('reloadDeals').addEventListener('click',loadDeals);
  document.getElementById('expireDue').addEventListener('click',async()=>{try{const result=await request('expire-due',{});say(result.expired+' expired offers moved out of active review/published status.');await loadDeals();}catch(error){say(error.message,true);}});
  document.getElementById('adminLogout').addEventListener('click',async()=>{try{await request('logout',{});}finally{showWorkspace(false);say('Signed out.');}});
  request('session',null,'GET').then(()=>showWorkspace(true)).catch(()=>showWorkspace(false));
})();
