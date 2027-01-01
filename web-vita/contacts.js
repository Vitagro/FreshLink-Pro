(()=>{
const defaults=site=>({
 email:(site==='agro'?'contact':'vita'+site)+'@vita-agro.com',
 secondary:(site==='agro'?'vitafresh':'contact')+'@vita-agro.com',
 ...(site==='tech'?{cc:'support@vita-agro.com'}:{}),
 phone:'+212 647 33 34 56',mobile:'',whatsapp:'',messageFr:'',messageEn:'',
 linkedin:'https://www.linkedin.com/'+({tech:'company/vitatechno/',fresh:'company/vita-fresh/',logi:'company/vita-logi/'}[site]||'in/v-a-c/'),
 facebook:'',instagram:'',youtube:'',tiktok:'',x:'',extra:''
})
const networks={linkedin:'LinkedIn',facebook:'Facebook',instagram:'Instagram',youtube:'YouTube',tiktok:'TikTok',x:'X',extra:'Site web'}
const digits=s=>s.replace(/\D/g,'')
const tel=s=>'tel:+'+digits(s)
const wa=(n,m)=>'https://wa.me/'+digits(n)+(m?'?text='+encodeURIComponent(m):'')
function override(dest,old){
 if(!dest)return old
 if(dest.startsWith('mailto:')&&old.startsWith('mailto:')&&old.includes('?'))return dest+old.slice(old.indexOf('?'))
 return dest
}
function init(site,page,key){
 const def=defaults(site),initial=new WeakMap()
 let links={},prefs=def,bar,signature=''
 const en=()=>document.documentElement.lang==='en'
 function address(raw){
  if(raw.startsWith('mailto:')){
   const email=raw.slice(7).split('?')[0]
   if(email===def.email)return override('mailto:'+prefs.email,raw)
   if(email===def.secondary)return override('mailto:'+prefs.secondary,raw)
  }
  if(raw===tel(def.phone))return prefs.phone?tel(prefs.phone):''
  if(raw===def.linkedin)return prefs.linkedin
  return raw
 }
 function label(el,value){
  const a=el.closest('a')
  if(!a||!initial.has(a))return value
  const raw=initial.get(a).href,final=a.getAttribute('href')||''
  if(raw.startsWith('mailto:')&&final.startsWith('mailto:')){
   const email=final.slice(7).split('?')[0]
   return value.replace(raw.slice(7).split('?')[0],()=>email)
  }
  if(raw.startsWith('tel:')&&final.startsWith('tel:')){
   const num=prefs.phone&&final===tel(prefs.phone)?prefs.phone:final.slice(4)
   return value.replace(/\+212[\s\u00a0]*647[\s\u00a0]*33[\s\u00a0]*34[\s\u00a0]*56/g,()=>num)
  }
  return value
 }
 function renderBar(){
  const hash=JSON.stringify([prefs,en()])
  if(hash===signature)return
  signature=hash
  bar?.remove()
  bar=document.createElement('nav')
  bar.dataset.copyUi='';bar.className='vita-social-links'
  bar.setAttribute('aria-label',en()?'Contact and social media':'Contact et réseaux sociaux')
  bar.style.cssText='display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:10px;padding:20px 5%;margin:0;background:#10382f;color:white;position:static;width:100%;box-sizing:border-box'
  function add(href,text){
   const a=document.createElement('a');a.href=href;a.textContent=text
   if(href.startsWith('https:')){a.target='_blank';a.rel='noopener noreferrer'}
   a.style.cssText='display:inline-block;border:1px solid #ffffff50;border-radius:30px;padding:10px 16px;font:600 14px/1.4 system-ui;text-decoration:none;color:#fff;overflow-wrap:anywhere;max-width:100%;box-sizing:border-box'
   bar.append(a)
  }
  if(prefs.mobile)add(tel(prefs.mobile),prefs.mobile)
  if(prefs.whatsapp)add(wa(prefs.whatsapp,en()?prefs.messageEn:prefs.messageFr),'WhatsApp')
  for(const [k,name] of Object.entries(networks))if(prefs[k]&&prefs[k]!==def[k]&&!(k==='linkedin'&&Array.from(document.links).some(a=>a.getAttribute('href')===prefs[k])))add(prefs[k],k==='extra'&&en()?'Website':name)
  if(bar.childElementCount){
   const foot=document.querySelector('body > footer')
   if(foot)foot.before(bar);else document.body.append(bar)
  }
 }
 function apply(state){
  links=state?.buttons||{}
  prefs={...def,...state?.contacts}
  for(const a of document.querySelectorAll('body a[href]')){
   if(a.closest('[data-copy-ui],#admOverlay,#galleryAdmin,#metricsEditor,#copyDesk,#linkDesk')||a.href.endsWith('#photos'))continue
   const attr=a.getAttribute('href')
   let info=initial.get(a)
   if(!info||attr!==info.out){
    info={href:attr,out:attr,display:a.style.display,priority:a.style.getPropertyPriority('display')}
    initial.set(a,info)
   }
   const pair=links[page+'|'+key(a)]
   const choice=pair?.[en()?'en':'fr']||pair?.fr
   const dest=choice?override(choice,info.href):address(info.href)
   if(!dest){a.style.setProperty('display','none','important');info.off=true;continue}
   if(info.off){a.style.setProperty('display',info.display,info.priority);info.off=false}
   if(attr!==dest)a.setAttribute('href',dest)
   info.out=dest
   if(a.target==='_blank'&&!a.relList.contains('noopener'))a.relList.add('noopener')
  }
  renderBar()
 }
 if(site==='tech')window.vitaFormTarget=()=> 'mailto:'+prefs.email+'?'+(prefs.cc?'cc='+encodeURIComponent(prefs.cc)+'&':'')
 return {apply,label}
}
window.VitaDestinations={init,defaults,wa,networks}
})()
