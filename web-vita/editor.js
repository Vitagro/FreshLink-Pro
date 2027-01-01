(()=>{
 const main=document.currentScript.dataset.site==='agro'
 const metrics=document.querySelector('#metricsEditor')
 const launcher=document.createElement('button')
 launcher.type='button';launcher.textContent='Textes et titres · FR / EN'
 launcher.style.cssText='display:block;width:100%;margin:12px 0;background:#124c38;color:white'
 if(metrics)metrics.querySelector('h2').after(launcher)
 if(!main){
  const href='https://vita-agro.com/#textes'
  launcher.onclick=()=>location.assign(href)
  const link=document.createElement('a')
  link.dataset.copyUi='';link.href=href;link.textContent='Textes et titres · FR / EN'
  link.style.cssText='display:block;font:12px system-ui;text-align:center;color:inherit;padding:12px'
  document.querySelector('footer')?.append(link)
  if(location.hash==='#textes')location.replace(href)
  return
 }
 const box=document.createElement('dialog')
 box.id='copyDesk';box.dataset.copyUi=''
 box.innerHTML=`<header><div><small>VITA AGRO CAPITAL</small><h2>Textes et titres</h2></div><button data-close aria-label="Fermer">×</button></header>
 <form><label>Mot de passe administrateur Vita Agro<input type="password" autocomplete="current-password" required></label><button class="primary">Ouvrir l’éditeur</button></form>
 <div data-panel hidden><div class="filters">
 <label>Site<select id="editSite"></select></label>
 <label>Page<select id="editPage"></select></label>
 <label>Rubrique<select id="editGroup"></select></label>
 <label>Rechercher en français ou en anglais<input id="editSearch" type="search" placeholder="Titre, mot, expression…"></label>
 </div>
 <div class="options"><label><input type="checkbox" id="editOnly"> Modifications en attente</label><span data-count></span>
 <a data-public target="_blank" rel="noopener">Voir la page ↗</a></div>
 <div class="edits"></div><div class="actions"><button data-fr>Aperçu FR ↗</button><button data-en>Aperçu EN ↗</button><button data-publish class="primary">Publier</button></div></div>
 <p role="status" aria-live="polite"></p>`
 document.body.append(box)
 const q=s=>box.querySelector(s),site=q('#editSite'),page=q('#editPage'),section=q('#editGroup'),search=q('#editSearch'),only=q('#editOnly'),edits=q('.edits'),publish=q('[data-publish]'),form=q('form'),password=q('[type=password]'),panel=q('[data-panel]'),message=q('[role=status]')
 const sites={agro:'Vita Agro Capital',fresh:'Vita Fresh',tech:'Vita Tech',logi:'Vita Logi',trad:'Vita Trad',stores:'Vita Stores'}
 const pages={index:'Accueil',about:'À propos',contact:'Contact',terms:'Conditions d’utilisation','fournisseur-restaurants':'Restaurants et hôtels'}
 for(const [id,label] of Object.entries(sites))site.add(new Option(label,id))
 function pageOptions(){
  page.replaceChildren()
  for(const [id,label] of Object.entries(pages))if(site.value==='fresh'||!id.startsWith('fournisseur'))page.add(new Option(label,id))
 }
 pageOptions()
 let token='',current='',rows=[],base={},draft={},version=0,dirty=0,busy=false,pending=null
 const lang=['fr','en']
 const url=()=>new URL('https://'+(site.value==='agro'?'':site.value+'.')+'vita-agro.com/'+(page.value==='index'?'':page.value+'.html'))
 const alertText=s=>message.textContent=s
 const confirmLoss=()=>!dirty||confirm('Abandonner les modifications non publiées de cette page ?')
 const normalize=s=>s.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
 const text=(state,r,i)=>state[lang[i]][r[i]]??r[4+i]
 const changed=(r,i)=>text(base,r,i)!==text(draft,r,i)
 function count(){
  dirty=rows.reduce((n,r)=>n+Number(changed(r,0))+Number(changed(r,1)),0)
  publish.disabled=!dirty||busy
  publish.textContent=dirty?'Publier ('+dirty+')':'Publier'
 }
 function setBusy(v){busy=v;panel.inert=v;form.inert=v;q('[data-close]').disabled=v}
 async function request(doc,body){
  const res=await fetch('/copy.php'+(doc?'?doc='+doc:''),{method:'POST',headers:{'Content-Type':'application/json','X-Vita-Text':token},body:JSON.stringify(body)})
  if(!res.ok)throw Error(({401:'Session expirée. Reconnectez-vous pour conserver vos modifications.',403:'Mot de passe refusé.',409:'Une autre publication a eu lieu. Copiez vos modifications avant de recharger.',413:'Contenu trop volumineux.',422:'Vérifiez les champs modifiés et leur longueur.',429:'Veuillez réessayer dans une minute.'})[res.status]||'Service indisponible. Réessayez.')
  return await res.json()
 }
 function draw(){
  const term=normalize(search.value.trim()),fragment=document.createDocumentFragment()
  let matches=0
  for(const r of rows){
   if(section.value&&section.value!==r[2])continue
   if(only.checked&&!changed(r,0)&&!changed(r,1))continue
   if(term&&!normalize([r[2],r[3],r[4],r[5],text(draft,r,0),text(draft,r,1)].join(' ')).includes(term))continue
   ++matches
   const card=document.createElement('article')
   const heading=document.createElement('b')
   heading.textContent=r[2]+'   /   '+r[3]
   card.append(heading)
   for(const i of [0,1]){
    const label=document.createElement('label'),input=document.createElement('textarea'),reset=document.createElement('button')
    input.value=text(draft,r,i);input.lang=lang[i];input.maxLength=4000
    input.rows=Math.min(8,Math.max(2,Math.ceil(input.value.length/48)))
    label.append(i?'English':'Français',input,reset)
    reset.type='button';reset.textContent='Rétablir l’original';reset.title=r[4+i]
    function mark(){reset.disabled=input.value===r[4+i];input.classList.toggle('pending',changed(r,i))}
    function edit(){
     if(input.value===r[4+i])delete draft[lang[i]][r[i]]
     else draft[lang[i]][r[i]]=input.value
     input.setCustomValidity(input.value.trim()?'':'Saisissez un texte ou rétablissez l’original.')
     mark();count();alertText(dirty?'Modifications non publiées.':'')
    }
    input.oninput=edit
    reset.onclick=()=>{input.value=r[4+i];edit()}
    mark();card.append(label)
   }
   fragment.append(card)
  }
  edits.replaceChildren(fragment);edits.scrollTop=0
  q('[data-count]').textContent=matches+' / '+rows.length+' blocs'
  count()
 }
 function populate(doc,data,keep=false){
  current=doc;rows=data.rows;base=data.values;draft=structuredClone(base);version=data.version
  if(!keep){
   section.replaceChildren(new Option('Toutes les rubriques',''))
   for(const group of new Set(rows.map(r=>r[2])))section.add(new Option(group,group))
   search.value='';only.checked=false
  }
  q('[data-public]').href=url().href
  draw()
 }
 async function load(){
  const doc=site.value+'-'+page.value
  setBusy(true);alertText('Chargement…')
  try{
   const data=await request(doc,{action:'read'})
   populate(doc,data)
   alertText('Pour les destinations, ouvrez Liens et coordonnées. Pour les chiffres, ouvrez Indicateurs.')
   panel.hidden=false;form.hidden=true
  }catch(e){
   rollback();alertText(e.message)
   if(!current||e.message.startsWith('Session')){form.hidden=false;panel.hidden=true}
  }finally{setBusy(false);count()}
 }
 function rollback(){if(current){const [s,...p]=current.split('-');site.value=s;pageOptions();page.value=p.join('-')}}
 site.onchange=()=>{if(!confirmLoss())return rollback();pageOptions();load()}
 page.onchange=()=>{if(confirmLoss())load();else rollback()}
 section.onchange=only.onchange=draw
 let timer;search.oninput=()=>{clearTimeout(timer);timer=setTimeout(draw,140)}
 publish.onclick=async()=>{
  if(busy||!dirty)return
  for(const r of rows)for(const i of [0,1])if(!text(draft,r,i).trim()){
   section.value='';search.value='';only.checked=true;draw()
   alertText('Un champ est vide. Saisissez un texte ou rétablissez l’original.');return
  }
  if(!confirm('Publier '+dirty+' modification(s) sur '+sites[site.value]+' · '+pages[page.value]+' ?'))return
  setBusy(true);alertText('Publication…')
  try{
   const data=await request(current,{action:'save',values:draft,version})
   only.checked=false;populate(current,data,true)
   alertText('Page publiée. Le lien « Voir la page » ouvre la version en ligne.')
   if(current==='agro-index')window.dispatchEvent(new Event('vita-copy-saved'))
  }catch(e){
   alertText(e.message)
   if(e.message.startsWith('Session')){form.hidden=false;panel.hidden=true}
  }finally{setBusy(false);count()}
 }
 function preview(l){
  const u=url(),ticket=crypto.randomUUID()
  u.searchParams.set('vitaPreview',ticket);u.searchParams.set('lang',l)
  const values={fr:{},en:{}}
  for(const r of rows)for(const i of [0,1])if(page.value!=='index'||(i===1&&r[6])||Object.hasOwn(draft[lang[i]],r[i]))values[lang[i]][r[i]]=text(draft,r,i)
  const win=window.open(u.href,'_blank')
  pending={win,ticket,origin:u.origin,doc:current,lang:l,values}
  if(!win)alertText('Autorisez l’ouverture d’un nouvel onglet pour voir l’aperçu.')
 }
 window.addEventListener('message',e=>{
  const a=pending
  if(!a||e.origin!==a.origin||e.source!==a.win||e.data?.ticket!==a.ticket||e.data?.ready!==a.doc)return
  e.source.postMessage({ticket:a.ticket,doc:a.doc,lang:a.lang,values:a.values},a.origin);pending=null
 })
 q('[data-fr]').onclick=()=>preview('fr');q('[data-en]').onclick=()=>preview('en')
 form.onsubmit=async e=>{
  e.preventDefault();if(busy)return;setBusy(true);alertText('Vérification…')
  try{
   const response=await request('',{password:password.value})
   token=response.token
   if(!token)throw Error('Connexion impossible.')
   if(current&&dirty){form.hidden=true;panel.hidden=false;alertText('Vous pouvez publier les modifications conservées.')}
   else await load()
  }catch(e){alertText(e.message)}finally{password.value='';setBusy(false);count()}
 }
 function open(){metrics?.close();if(!box.open)box.showModal()}
 launcher.onclick=open
 if(location.hash==='#textes')open()
 window.addEventListener('hashchange',()=>{if(location.hash==='#textes')open()})
 q('[data-close]').onclick=()=>{if(!busy&&confirmLoss())box.close()}
 box.oncancel=e=>{if(busy||!confirmLoss())e.preventDefault()}
 window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}})
 box.onclose=()=>{
  if(token)request('logout',{}).catch(()=>{})
  current=token='';rows=[];base={};draft={};dirty=0;pending=null
  form.hidden=false;form.reset();panel.hidden=true;edits.replaceChildren();alertText('')
  if(location.hash==='#textes')history.replaceState(null,'',location.pathname+location.search)
 }
})()
