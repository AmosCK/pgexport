(function () {
  const STORAGE_KEY = 'pgx:auth';
  const api = { configured:false, session:null, profile:null, user:null, supabaseUrl:'', publishableKey:'', localMode:true };
  const readSession = () => { try { return JSON.parse(localStorage.getItem(STORAGE_KEY)||'null'); } catch { return null; } };
  const storeSession = value => { api.session=value; if(value)localStorage.setItem(STORAGE_KEY,JSON.stringify(value));else localStorage.removeItem(STORAGE_KEY); };
  async function request(path, options={}) {
    const headers = {'apikey':api.publishableKey, ...(options.headers||{})};
    if(api.session?.access_token) headers.Authorization='Bearer '+api.session.access_token;
    const target=path.startsWith('/api/')?path:api.supabaseUrl+path;
    let response;
    try { response=await fetch(target,{...options,headers}); }
    catch (error) {
      if (error instanceof TypeError) throw new Error(`Cannot reach the authentication service at ${api.supabaseUrl || 'the configured Supabase URL'}. Check the portal's SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY settings, then confirm the site domain is allowed in Supabase Auth.`);
      throw error;
    }
    if(response.status===401 && api.session?.refresh_token){
      const refreshed=await fetch(api.supabaseUrl+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:api.publishableKey,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:api.session.refresh_token})});
      if(refreshed.ok){storeSession(await refreshed.json());headers.Authorization='Bearer '+api.session.access_token;response=await fetch(target,{...options,headers});}
    }
    if(!response.ok){const error=await response.json().catch(()=>({message:response.statusText}));throw new Error(error.msg||error.message||`Request failed (${response.status})`);}
    return response.status===204?null:response.json();
  }
  async function loadProfile(){
    if(!api.session?.user?.id)return null;
    const rows=await request(`/rest/v1/profiles?select=user_id,full_name,role,status&user_id=eq.${encodeURIComponent(api.session.user.id)}`);
    api.profile=rows[0]||null;api.user=api.session.user;
    if(api.profile?.status==='disabled'){storeSession(null);api.profile=null;api.user=null;throw new Error('This account is disabled. Contact your portal administrator.');}
    if(api.profile?.status==='pending')throw new Error('Your account is awaiting approval or has not been matched to a customer profile. Contact your portal administrator.');
    return api.profile;
  }
  function authScreen(message=''){
    const recovery=new URLSearchParams(location.hash.slice(1));
    const recoverySession=recovery.get('type')==='recovery'&&recovery.get('access_token')?{access_token:recovery.get('access_token'),refresh_token:recovery.get('refresh_token'),token_type:'bearer'}:null;
    if(recoverySession){storeSession(recoverySession);history.replaceState(null,'',location.pathname+location.search);}
    const resetMode=Boolean(recoverySession);
    document.body.insertAdjacentHTML('beforeend',`<div class="auth-screen" id="auth-screen"><div class="auth-box"><div class="brand"><div class="brand-mark">P</div><div><strong>PG Bison</strong><span>EXPORT PORTAL</span></div></div><div class="eyebrow">SECURE PORTAL ACCESS</div><h1>${resetMode?'Choose a new password':'Welcome back'}</h1><p class="auth-description">${resetMode?'Set a new password for your account.':'Sign in to your export workspace. Customer registrations are linked to an existing customer profile.'}</p><div class="auth-tabs" ${resetMode?'hidden':''}><button class="selected" data-auth-tab="signin">Sign in</button><button data-auth-tab="signup">Create account</button></div><form id="auth-form"><label ${resetMode?'hidden':''}>Full name <input id="auth-name" class="input" autocomplete="name" placeholder="Your full name" style="display:none"></label><label ${resetMode?'hidden':''}>Email address <input id="auth-email" class="input" type="email" autocomplete="email" required placeholder="you@company.com"></label><label ${resetMode?'hidden':''}>Password <input id="auth-password" class="input" type="password" autocomplete="current-password" required minlength="8" placeholder="At least 8 characters"></label><label id="new-password-label" ${resetMode?'':'hidden'}>New password <input id="new-password" class="input" type="password" autocomplete="new-password" minlength="8" placeholder="At least 8 characters" ${resetMode?'required':''}></label><div class="auth-error" id="auth-error">${escAuth(message)}</div><button class="btn btn-primary" id="auth-submit" type="submit">${resetMode?'Save new password':'Sign in'}</button></form><button class="btn btn-quiet" id="forgot-password" type="button" ${resetMode?'hidden':''}>Forgot password?</button><div class="auth-foot">Your account is protected by Supabase authentication.</div></div></div>`);
    let mode='signin';
    document.querySelectorAll('[data-auth-tab]').forEach(btn=>btn.addEventListener('click',()=>{mode=btn.dataset.authTab;document.querySelectorAll('[data-auth-tab]').forEach(x=>x.classList.toggle('selected',x===btn));document.querySelector('#auth-name').style.display=mode==='signup'?'block':'none';document.querySelector('#auth-name').required=mode==='signup';document.querySelector('#auth-submit').textContent=mode==='signup'?'Create account':'Sign in';document.querySelector('#auth-error').textContent='';}));
    document.querySelector('#auth-form').addEventListener('submit',async e=>{e.preventDefault();const button=document.querySelector('#auth-submit'),error=document.querySelector('#auth-error');button.disabled=true;button.textContent='Please wait…';error.textContent='';try{if(resetMode){await request('/auth/v1/user',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:document.querySelector('#new-password').value})});storeSession(null);error.style.color='var(--green)';error.textContent='Password updated. You can now sign in with your new password.';button.textContent='Password updated';button.disabled=true;return;}const email=document.querySelector('#auth-email').value.trim(),password=document.querySelector('#auth-password').value;let result;if(mode==='signup'){result=await request('/auth/v1/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,data:{full_name:document.querySelector('#auth-name').value.trim()}})});if(!result.access_token){error.textContent='Check your email to confirm your account, then sign in.';button.disabled=false;button.textContent='Create account';return;}}else result=await request('/auth/v1/token?grant_type=password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});storeSession(result);await loadProfile();if(!api.profile)throw new Error('Your account profile is still being created. Try again shortly.');document.querySelector('#auth-screen').remove();document.dispatchEvent(new CustomEvent('portal-auth-ready'));}catch(err){if(!resetMode){storeSession(null);api.user=null;api.profile=null;}error.style.color='var(--red)';error.textContent=err.message;button.disabled=false;button.textContent=resetMode?'Save new password':mode==='signup'?'Create account':'Sign in';}});
    document.querySelector('#forgot-password').addEventListener('click',async()=>{const email=document.querySelector('#auth-email').value.trim(),error=document.querySelector('#auth-error');if(!email){error.textContent='Enter your account email address first.';document.querySelector('#auth-email').focus();return;}error.textContent='';try{const redirect=encodeURIComponent(location.origin+location.pathname);await request(`/auth/v1/recover?redirect_to=${redirect}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})});error.style.color='var(--green)';error.textContent='If that account exists, a password reset link has been sent.';}catch(err){error.style.color='var(--red)';error.textContent=err.message;}});
  }
  function escAuth(text){return String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  api.request=request;
  api.data={
    customerProfileId:null,
    async load(fallbackProducts){
      const staff=['admin','internal'].includes(api.profile?.role);
      const [productRows,customerRows,quoteRows,settingsRows,ownCustomer]=await Promise.all([
        request('/api/products'),
        staff?request('/rest/v1/customer_profiles?select=*&order=full_name.asc',{headers:{Range:'0-999'}}):Promise.resolve([]),
        request('/rest/v1/export_quotes?select=*&order=updated_at.desc',{headers:{Range:'0-999'}}),
        request('/rest/v1/portal_settings?select=config&id=eq.main'),
        staff?Promise.resolve([]):request(`/rest/v1/customer_profiles?select=*&auth_user_id=eq.${encodeURIComponent(api.user.id)}`)
      ]);
      const own=ownCustomer[0]||null;api.data.customerProfileId=own?.id||null;
      const mapCustomer=c=>({id:c.id,fullName:c.full_name,email:c.email,phone:c.phone,city:c.city,country:c.country,currency:c.currency});
      return {
        products:productRows.length?productRows:fallbackProducts,
        customers:staff?customerRows.map(mapCustomer):(own?[mapCustomer(own)]:[]),customerProfileId:own?.id||null,
        quotes:quoteRows.map(q=>({id:q.id,ref:q.reference,customerId:q.customer_id,customerName:customerRows.find(c=>c.id===q.customer_id)?.full_name||own?.full_name||'',destination:q.destination,itemCount:q.quote_data?.lines?.length||0,total:Number(q.total),currency:q.currency,weight:Number(q.weight_kg),volume:Number(q.volume_m3),vehicle:q.vehicle,charges:q.quote_data?.charges||[],documents:q.quote_data?.documents||[],notes:q.quote_data?.notes||'',lines:q.quote_data?.lines||[],status:q.status,updatedAt:new Date(q.updated_at).getTime(),createdBy:q.created_by})),
        config:settingsRows[0]?.config||null
      };
    },
    async saveQuote(q){
      const row={id:q.id,reference:q.ref,customer_id:q.customerId||null,status:q.status,destination:q.destination||'',currency:q.currency,total:q.total,weight_kg:q.weight,volume_m3:q.volume,vehicle:q.vehicle,quote_data:{lines:q.lines,charges:q.charges,documents:q.documents,notes:q.notes},updated_at:new Date().toISOString()};
      if(q.createdBy){await request(`/rest/v1/export_quotes?id=eq.${encodeURIComponent(q.id)}`,{method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify(row)});}
      else{row.created_by=api.user.id;await request('/rest/v1/export_quotes?on_conflict=id',{method:'POST',headers:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(row)});}
    },
    async saveCustomer(c){
      const row={id:c.id,full_name:c.fullName,email:c.email,phone:c.phone,city:c.city,country:c.country,currency:c.currency,created_by:api.user.id};
      await request('/rest/v1/customer_profiles?on_conflict=id',{method:'POST',headers:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(row)});
    },
    async deleteCustomer(id){await request(`/rest/v1/customer_profiles?id=eq.${encodeURIComponent(id)}`,{method:'DELETE'});},
    async saveSettings(config){await request('/rest/v1/portal_settings?on_conflict=id',{method:'POST',headers:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({id:'main',config,updated_by:api.user.id,updated_at:new Date().toISOString()})});}
    ,async uploadDocument(quoteId,file){
      const safeName=file.name.replace(/[^a-zA-Z0-9._()-]/g,'_').slice(-120)||'document';
      const path=`${quoteId}/${crypto.randomUUID()}-${safeName}`;
      const response=await fetch(`${api.supabaseUrl}/storage/v1/object/quote-documents/${path.split('/').map(encodeURIComponent).join('/')}`,{method:'POST',headers:{apikey:api.publishableKey,Authorization:'Bearer '+api.session.access_token,'Content-Type':file.type||'application/octet-stream','x-upsert':'false'},body:file});
      if(!response.ok){const result=await response.json().catch(()=>({message:response.statusText}));throw new Error(result.message||'Document upload failed');}
      return {name:file.name,path};
    },
    async downloadDocument(path,name){
      const response=await fetch(`${api.supabaseUrl}/storage/v1/object/authenticated/quote-documents/${path.split('/').map(encodeURIComponent).join('/')}`,{headers:{apikey:api.publishableKey,Authorization:'Bearer '+api.session.access_token}});
      if(!response.ok)throw new Error('Document download failed');const blob=await response.blob(),link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=name||'quote-document';link.click();URL.revokeObjectURL(link.href);
    }
  };
  api.signOut=async()=>{try{if(api.configured&&api.session)await request('/auth/v1/logout',{method:'POST'});}catch{}storeSession(null);location.reload();};
  api.ready=(async()=>{try{const response=await fetch('/api/config',{cache:'no-store'});if(response.ok){const cfg=await response.json();if(cfg.configured){api.configured=true;api.localMode=false;api.supabaseUrl=cfg.supabaseUrl.replace(/\/$/,'');api.publishableKey=cfg.supabasePublishableKey;storeSession(readSession());if(api.session){try{await loadProfile()}catch{storeSession(null);api.user=null;api.profile=null}}if(!api.user)authScreen();return api;}}}catch{}api.localMode=true;api.configured=false;return api;})();
  window.portalAuth=api;
})();
