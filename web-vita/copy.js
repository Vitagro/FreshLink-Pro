(()=>{
 const script=document.currentScript,site=script.dataset.site,page=script.dataset.page
 const home=page==='index',central='https://vita-agro.com'
 const name=site+'-'+page, source=central+'/copy.php?doc='+name
 const root=document.documentElement
 const groups={top:'Accueil',live:'Indicateurs',filiales:'Filiales',modele:'Modèle',ambition:'Ambition',financement:'Investisseurs',contact:'Contact',clients:'Clients',why:'Avantages',chiffres:'Repères',activites:'Activités',process:'Étapes',marche:'Marché','feuille-de-route':'Feuille de route',investisseurs:'Investisseurs',groupe:'Groupe',apps:'Logiciels',model:'Modèle',avis:'Avis','vac-invest':'Présentation investisseurs'}
 const ignored='script,style,svg,template,noscript,dialog:not(#vtDialog),#admOverlay,#admFab,.lang,.field-nav,[data-copy-ui],.hero-logo,#year,#vtCount,#vtSide small,#live article strong,#live article small,.live-stamp,option[value="fr"],option[value="en"]'
 const saved=new WeakMap(),appIds=new WeakMap()
 function appId(el){
  if(!appIds.has(el)){
   const ref=el.querySelector('h3')?.textContent||''
   let code=17;for(const c of ref)code=(Math.imul(code,31)+c.codePointAt(0))>>>0
   appIds.set(el,code.toString(36))
  }
  return appIds.get(el)
 }
 function trace(el){
  const steps=[]
  while(el&&el!==document.body){
   if(el.id){steps.unshift('#'+el.id);break}
   if(el.classList.contains('app')&&el.closest('#apps')){steps.unshift('app-'+appId(el));break}
   if(el.dataset.metric){
    steps.unshift('article'+['daily','monthly','clients','otif'].indexOf(el.dataset.metric))
    el=el.parentElement;continue
   }
   let n=0
   for(let e=el.previousElementSibling;e;e=e.previousElementSibling)if(e.tagName===el.tagName&&!e.hasAttribute('data-copy-ui'))n++
   steps.unshift(el.tagName.toLowerCase()+n)
   el=el.parentElement
  }
  return steps.join('.')
 }
 const language=()=>root.lang.startsWith('en')?'en':'fr'
 function collect(callback){
  const lang=language()
  function visit(node,el,attr,key,kind,group){
   const current=attr?el.getAttribute(attr):node.data
   if(!current||!current.trim())return
   if(!saved.has(node))saved.set(node,{})
   const bag=saved.get(node),id=attr||'text'
   let rec=bag[id]
   if(!rec||rec.out!==current)rec=bag[id]={value:current,out:current}
   const text=rec.value.trim()
   if(!/[\p{L}\p{N}]/u.test(text))return
   callback({key,group,kind,text},v=>{
    let next=v===undefined?rec.value:rec.value.replace(text,()=>v)
    if(!attr&&contacts)next=contacts.label(el,next)
    if(current!==next){if(attr)el.setAttribute(attr,next);else node.data=next}
    rec.out=next
   })
  }
  const title=document.querySelector('title')
  if(title?.firstChild)visit(title.firstChild,title,null,'title','Titre de l’onglet','Référencement')
  const meta=document.querySelector('meta[name=description]')
  if(meta)visit(meta,meta,'content','description','Description','Référencement')
  const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
  for(let n=walk.nextNode();n;n=walk.nextNode()){
   if(!n.data.trim())continue
   const el=n.parentElement
   if(el.closest(ignored)||el.closest(lang==='en'?'.vac-fr':'.vac-en'))continue
   const region=el.closest('section,header,footer,main,#vac-invest,nav,.gstrip,.ticker')
   const group=groups[region?.id]||({HEADER:'En-tête',FOOTER:'Pied de page',NAV:'Navigation',MAIN:'Contenu'})[region?.tagName]||(region?.matches('.ticker')?'Bandeau':'Présentation')
   const kind=el.closest('h1,h2,h3,h4,h5,h6')?.tagName|| (el.closest('a')?'Lien':el.closest('button,summary')?'Bouton':el.closest('label,option')?'Formulaire':'Texte')
   const idx=Array.from(el.childNodes).indexOf(n)
   visit(n,el,null,trace(el)+':'+idx,kind,group)
  }
  for(const el of document.querySelectorAll('[placeholder]'))if(!el.closest(ignored))visit(el,el,'placeholder',trace(el)+'@hint','Aide à la saisie','Formulaires')
 }
 if(window.__catalogBuild){
  window.__getCatalog=()=>{const a=[];collect(r=>a.push(r));return a};return
 }
 const contacts=window.VitaDestinations?.init(site,page,trace)
 let contactState={},linkPreview=null
 let config={},preview=null,started=false,scheduled=false
 let langWanted=new URLSearchParams(location.search).get('lang')
 if(!home){
  if(langWanted!=='en'&&langWanted!=='fr')langWanted='fr'
  root.lang=langWanted
  const switcher=document.createElement('div')
  switcher.dataset.copyUi='';switcher.style.cssText='display:flex;justify-content:flex-end;gap:12px;max-width:1000px;margin:8px auto;padding:0 20px;font:600 14px system-ui'
  for(const l of ['fr','en']){
   const a=document.createElement('a'),url=new URL(location.href)
   url.searchParams.set('lang',l);a.href=url;a.textContent=l.toUpperCase()
   a.style.cssText='color:#174e39;padding:6px 10px;border-radius:6px;text-decoration:none;'+(l===langWanted?'background:#e0eddf':'')
   switcher.append(a)
  }
  document.body.prepend(switcher)
  if(langWanted==='en')for(const a of document.querySelectorAll('a[href]'))if(!a.closest('[data-copy-ui]')&&a.origin===location.origin&&(/\.html$/.test(a.pathname)||a.pathname==='/')){
   const u=new URL(a.href);u.searchParams.set('lang','en');a.href=u
  }
 }
 if(site==='tech'&&home)document.addEventListener('click',e=>{
  const app=e.target.closest('.app')
  if(!app||!e.target.closest('button.vt-action'))return
  const dlg=document.getElementById('vtDialog')
  if(!dlg?.open)return
  const h=app.querySelector('h3'),desc=app.querySelector('p')
  const heading=dlg.querySelector('h2'),p=dlg.querySelector('p')
  if(h&&heading)heading.textContent=h.textContent+heading.textContent.replace(/^.*?(?= · )/,'')
  if(p&&desc)p.textContent=desc.textContent
 })
 const observer=new MutationObserver(schedule)
 function apply(){
  scheduled=false
  observer.disconnect()
  const lang=language(), values=(preview||config)[lang]||{}
  contacts?.apply(linkPreview||contactState)
  collect((r,set)=>set(Object.hasOwn(values,r.key)?values[r.key]:undefined))
  observer.observe(document.body,{childList:true,subtree:true,characterData:true})
  observer.observe(root,{attributes:true,attributeFilter:['lang']})
  const t=document.querySelector('title');if(t)observer.observe(t,{subtree:true,childList:true,characterData:true})
 }
 function schedule(){if(!scheduled){scheduled=true;setTimeout(apply,35)}}
 function choose(lang){
  if(lang==='fr'||lang==='en'){
   if(home&&language()!==lang){
    const key={agro:'vac_site_v1',fresh:'vf_site_v1',logi:'vlogi_lang',trad:'vtrad_lang',stores:'vstores_lang'}[site]
    let previous
    try{if(key&&(preview||linkPreview))previous=localStorage.getItem(key)}catch{}
    document.querySelector('[data-lang="'+lang+'"]')?.click()
    if(previous!==undefined)try{if(previous===null)localStorage.removeItem(key);else localStorage.setItem(key,previous)}catch{}
   }
   if(!home)root.lang=lang
  }
 }
 const demo=new URLSearchParams(location.search).get('vitaPreview')
 if(demo&&window.opener){
  const note=document.createElement('div')
  note.dataset.copyUi='';note.textContent='Aperçu privé · Modifications non publiées'
  note.style.cssText='position:fixed;z-index:99999;bottom:12px;left:12px;background:#103d32;color:white;padding:12px;font:14px system-ui;border-radius:10px'
  document.body.append(note)
  window.addEventListener('message',e=>{
   if(e.source!==window.opener||!['https://vita-agro.com','https://www.vita-agro.com'].includes(e.origin)||e.data?.ticket!==demo||e.data.doc!==name)return
   if(e.data.links)linkPreview=e.data.links;else preview=e.data.values
   choose(e.data.lang);apply()
  })
  for(const origin of [central,'https://www.vita-agro.com'])window.opener.postMessage({ticket:demo,ready:name},origin)
 }
 if(home&&langWanted&&!demo)choose(langWanted)
 async function refresh(){
  try{
   const r=await fetch(source,{cache:'no-store',credentials:'omit'})
   if(!r.ok)return
   const data=await r.json();config=data.values;contactState=data.links||{}
   if(!started&&home&&!preview&&!data.links&&!Object.keys(config.fr).length&&!Object.keys(config.en).length)return
   started=true;apply()
  }catch{}
 }
 window.addEventListener('vita-copy-saved',refresh)
 refresh();window.addEventListener('pageshow',e=>{if(e.persisted)refresh()})
})()
