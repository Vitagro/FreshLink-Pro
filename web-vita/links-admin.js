(()=>{
 const main=document.currentScript.dataset.site==='agro'
 const metrics=document.querySelector('#metricsEditor')
 const launch=document.createElement('button')
 launch.type='button';launch.textContent='Liens et coordonnées'
 launch.style.cssText='display:block;width:100%;margin:12px 0;background:#124c38;color:white'
 metrics?.querySelector('h2').after(launch)
 if(!main){
  const url='https://vita-agro.com/#liens'
  const entry=document.createElement('a')
  entry.dataset.copyUi='';entry.href=url;entry.textContent='Liens et coordonnées'
  entry.style.cssText='display:block;font:12px system-ui;text-align:center;color:inherit;padding:12px'
  document.querySelector('footer')?.append(entry)
  launch.onclick=()=>location.assign(url)
  if(location.hash==='#liens')location.replace(url)
  return
 }
 const box=document.createElement('dialog')
 box.id='linkDesk';box.dataset.copyUi=''
 box.innerHTML=`<header><div><small>VITA AGRO CAPITAL</small><h2>Liens et coordonnées</h2></div><button data-close aria-label="Fermer">×</button></header>
 <form><label>Mot de passe administrateur Vita Agro<input type="password" required autocomplete="current-password"></label><button class="primary">Ouvrir les réglages</button></form>
 <div data-panel hidden>
 <div class="tabs"><label>Site<select id="destSite"></select></label><button data-mode="contacts">Coordonnées</button><button data-mode="buttons">Liens des boutons</button></div>
 <div class="list"><div data-info></div><div data-buttons hidden>
 <div class="filters"><label>Page<select id="destPage"></select></label><label>Rechercher<input type="search" id="destSearch" placeholder="Bouton, e-mail, lien…"></label></div>
 <p>Une destination française s’applique aussi en anglais, sauf si vous précisez un autre lien. Laissez les deux champs vides pour suivre les réglages du site.</p>
 <p>Formats acceptés : https://…, /contact.html, #contact, tel:+212…, mailto:nom@exemple.ma ou https://wa.me/212…</p><div data-rows></div></div></div>
 <div class="actions"><button data-fr>Aperçu FR ↗</button><button data-en>Aperçu EN ↗</button><button class="primary" data-save>Publier</button></div></div>
 <p role="status" aria-live="polite"></p>`
 document.body.append(box)
 const q=s=>box.querySelector(s),site=q('#destSite'),page=q('#destPage'),search=q('#destSearch'),info=q('[data-info]'),buttons=q('[data-buttons]'),rows=q('[data-rows]'),panel=q('[data-panel]'),form=q('form'),password=q('input[type=password]'),save=q('[data-save]'),msg=q('[role=status]')
 const api=window.VitaDestinations
 const names={agro:'Vita Agro Capital',fresh:'Vita Fresh',tech:'Vita Tech',logi:'Vita Logi',trad:'Vita Trad',stores:'Vita Stores'}
 const pages={index:'Accueil',about:'À propos',contact:'Contact',terms:'Conditions d’utilisation','fournisseur-restaurants':'Restaurants et hôtels'}
 for(const [id,label] of Object.entries(names))site.add(new Option(label,id))
 let token='',current='',base='',draft={},version=0,defaults={},catalog={},dirty=false,busy=false,pending=null
 const status=s=>msg.textContent=s
 function lock(v){busy=v;panel.inert=v;form.inert=v;q('[data-close]').disabled=v}
 function change(){
  dirty=JSON.stringify(draft)!==base
  save.disabled=!dirty
  status(dirty?'Modifications non publiées pour '+names[current]+'.':'')
 }
 async function call(doc,data){
  const r=await fetch('/copy.php'+(doc?'?doc='+doc:''),{method:'POST',headers:{'Content-Type':'application/json','X-Vita-Text':token},body:JSON.stringify(data)})
  if(!r.ok){
   if(r.status===401){form.hidden=false;panel.hidden=true}
   throw Error(({401:'Session expirée. Reconnectez-vous pour reprendre.',403:'Accès refusé.',409:'Ce site a été modifié ailleurs. Copiez vos changements avant de recharger.',422:'Adresse, lien ou numéro invalide. Vérifiez les champs.',429:'Réessayez dans une minute.'})[r.status]||'Service indisponible. Réessayez.')
  }
  return r.json()
 }
 function node(tag,text){const el=document.createElement(tag);el.textContent=text;return el}
 const labels={email:'E-mail principal',secondary:'E-mail du groupe',cc:'Copie du formulaire Vita Tech',phone:'Téléphone',mobile:'Deuxième téléphone',whatsapp:'Numéro WhatsApp',messageFr:'Message WhatsApp · FR',messageEn:'Message WhatsApp · EN',...api.networks}
 function normalized(key,val){
  val=val.trim()
  if(['phone','mobile','whatsapp'].includes(key)&&val){
   if(/^0[5-7]/.test(val))val='+212'+val.slice(1)
   if(/^00/.test(val))val='+'+val.slice(2)
   if(/^\d/.test(val))val='+'+val
  }
  return val
 }
 function valid(key,v){
  if(!v)return !['email','secondary'].includes(key)
  if(['phone','mobile','whatsapp'].includes(key))return /^\+[0-9 ()-]+$/.test(v)&&/^[1-9]\d{6,14}$/.test(v.replace(/\D/g,''))
  if(['email','secondary','cc'].includes(key))return /^[^\s@?#%&]+@[^\s@]+\.[^\s@]+$/.test(v)
  if(key.startsWith('message'))return v.length<=300
  if(/[\s\\]|%0[ad]/i.test(v))return false
  if(key==='link'&&(/^\/(?!\/)/.test(v)||/^#[a-zA-Z0-9_-]+$/.test(v)||/^tel:\+[1-9]\d{6,14}$/.test(v)||(v.startsWith('mailto:')&&valid('email',v.slice(7)))))return true
  try{const u=new URL(v);return /^https:\/\//i.test(v)&&!u.username&&!u.password}catch{return false}
 }
 function input(label,key,value,placeholder,handler){
  const wrap=node('label',label),field=document.createElement('input')
  field.value=value;field.placeholder=placeholder;field.dataset.item=key;field.maxLength=key.startsWith('message')?300:2048
  field.oninput=()=>{
   const val=normalized(key,field.value)
   field.setCustomValidity(valid(key,val)?'':'Vérifiez le format de ce champ.')
   handler(val);change()
  }
  field.onchange=()=>{field.value=normalized(key,field.value)}
  wrap.append(field);return wrap
 }
 function contacts(){
  info.replaceChildren()
  for(const [title,note,keys] of [
   ['Téléphone et e-mails','Le premier numéro remplace les liens d’appel existants. Le second apparaît en bas de page. Les demandes conservent leur objet et leur message.',['phone','mobile','email','secondary','cc']],
   ['WhatsApp','Indiquez le numéro avec son indicatif, par exemple +212 6… Les messages sont facultatifs. Laissez le numéro vide pour masquer WhatsApp.',['whatsapp','messageFr','messageEn']],
   ['Réseaux sociaux','Collez les adresses complètes de vos profils. Un champ vide masque le réseau. Les nouveaux liens apparaissent en bas de page.',Object.keys(api.networks)]
  ]){
   const group=document.createElement('section');group.append(node('h3',title),node('p',note))
   const grid=node('div','');grid.className='pairs'
   for(const k of keys){
    if(!(k in defaults))continue
    const field=input(k==='secondary'&&current==='agro'?'E-mail Vita Fresh':labels[k],k,draft.contacts[k]??defaults[k],k in api.networks?'https://…':k.startsWith('message')?'Facultatif':'+212…',v=>{
     if(v===defaults[k])delete draft.contacts[k];else draft.contacts[k]=v
    })
    grid.append(field)
   }
   group.append(grid);info.append(group)
  }
  const reset=node('button','Rétablir les coordonnées d’origine')
  reset.onclick=()=>{if(confirm('Rétablir les coordonnées de ce site dans le brouillon ?')){draft.contacts={};contacts();change()}}
  info.append(reset)
 }
 function draw(){
  rows.replaceChildren()
  const term=search.value.trim().toLowerCase()
  for(const [id,r] of Object.entries(catalog)){
   if(!id.startsWith(page.value+'|')||!r.join(' ').toLowerCase().includes(term))continue
   const card=document.createElement('article')
   card.append(node('h3',r[0]),node('small',r[1]))
   const hint=node('p','Origine · '+r[2]);hint.className='origin';card.append(hint)
   const pair=node('div','');pair.className='pairs'
   for(const [l,label] of [['fr','Destination FR'],['en','Destination EN · facultatif']]){
    pair.append(input(label,'link',draft.buttons[id]?.[l]||'',l==='fr'?'Automatique':'Identique au français',v=>{
     const item=draft.buttons[id]??={}
     if(v)item[l]=v;else delete item[l]
     if(!Object.keys(item).length)delete draft.buttons[id]
    }))
   }
   card.append(pair)
   const reset=node('button','Rétablir le lien')
   reset.onclick=()=>{delete draft.buttons[id];for(const f of card.querySelectorAll('input')){f.value='';f.setCustomValidity('')}change()}
   card.append(reset);rows.append(card)
  }
  if(!rows.childElementCount)rows.append(node('p','Aucun lien trouvé sur cette page.'))
 }
 function validDraft(){
  for(const [key,v] of Object.entries(draft.contacts))if(!valid(key,v)){mode('contacts');q('[data-item="'+key+'"]').reportValidity();status('Vérifiez le champ '+labels[key]+'.');return false}
  for(const [id,vals] of Object.entries(draft.buttons))if(Object.values(vals).some(v=>!valid('link',v))){
   page.value=id.split('|')[0];search.value=catalog[id][0];mode('buttons');status('Lien invalide pour « '+catalog[id][0]+' ».');return false
  }
  return true
 }
 function mode(which){
  info.hidden=which!=='contacts';buttons.hidden=!info.hidden
  for(const b of box.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===which))
  if(!buttons.hidden)draw()
  q('.list').scrollTop=0
 }
 for(const b of box.querySelectorAll('[data-mode]'))b.onclick=()=>mode(b.dataset.mode)
 page.onchange=()=>{search.value='';draw()}
 search.oninput=draw
 function populate(id,data,first){
  current=id;version=data.version;catalog=data.catalog;defaults=api.defaults(id)
  draft={contacts:data.contacts,buttons:data.buttons};base=JSON.stringify(draft)
  contacts()
  if(first){
   page.replaceChildren();search.value=''
   for(const [k,v] of Object.entries(pages))if(id==='fresh'||k!=='fournisseur-restaurants')page.add(new Option(v,k))
   mode('contacts')
  }else draw()
  panel.hidden=false;form.hidden=true;change()
 }
 async function load(){
  lock(true);status('Chargement…')
  try{const id=site.value;populate(id,await call('links-'+id,{action:'read'}),true)}
  catch(e){site.value=current||'agro';status(e.message)}finally{lock(false)}
 }
 function canLeave(){return !dirty||confirm('Abandonner les modifications non publiées ?')}
 site.onchange=()=>{if(!canLeave()){site.value=current;return}load()}
 form.onsubmit=async e=>{
  e.preventDefault();if(busy)return;lock(true);status('Vérification…')
  try{
   token=(await call('',{password:password.value})).token
   if(!token)throw Error('Connexion impossible.')
   if(dirty){form.hidden=true;panel.hidden=false;change()}else await load()
  }catch(e){status(e.message)}finally{password.value='';lock(false)}
 }
 save.onclick=async()=>{
  if(busy||!dirty||!validDraft()||!confirm('Publier les liens et coordonnées sur '+names[current]+' en français et en anglais ?'))return
  lock(true);status('Publication…')
  try{
   const data=await call('links-'+current,{action:'save',version,...draft})
   populate(current,data,false);status('Modifications publiées sur '+names[current]+'.')
   if(current==='agro')window.dispatchEvent(new Event('vita-copy-saved'))
  }catch(e){status(e.message)}finally{lock(false)}
 }
 function preview(lang){
  if(!validDraft())return
  const pg=buttons.hidden?'index':page.value
  const u=new URL('https://'+(current==='agro'?'':current+'.')+'vita-agro.com/'+(pg==='index'?'':pg+'.html'))
  const ticket=crypto.randomUUID()
  u.searchParams.set('vitaPreview',ticket);u.searchParams.set('lang',lang)
  const win=window.open(u.href,'_blank')
  pending={win,origin:u.origin,doc:current+'-'+pg,lang,ticket,links:structuredClone(draft)}
  if(!win)status('Autorisez l’ouverture de la fenêtre d’aperçu.')
 }
 q('[data-fr]').onclick=()=>preview('fr');q('[data-en]').onclick=()=>preview('en')
 addEventListener('message',e=>{
  const a=pending
  if(!a||e.origin!==a.origin||e.source!==a.win||e.data?.ticket!==a.ticket||e.data.ready!==a.doc)return
  e.source.postMessage({ticket:a.ticket,doc:a.doc,lang:a.lang,links:a.links},a.origin);pending=null
 })
 function open(){metrics?.close();if(!box.open)box.showModal()}
 launch.onclick=open
 if(location.hash==='#liens')open()
 addEventListener('hashchange',()=>{if(location.hash==='#liens')open()})
 q('[data-close]').onclick=()=>{if(!busy&&canLeave())box.close()}
 box.oncancel=e=>{if(busy||!canLeave())e.preventDefault()}
 addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}})
 box.onclose=()=>{
  if(token)call('logout',{}).catch(()=>{})
  token=current='';dirty=false;pending=null;form.reset();form.hidden=false;panel.hidden=true;status('')
  if(location.hash==='#liens')history.replaceState(null,'',location.pathname+location.search)
 }
})()
