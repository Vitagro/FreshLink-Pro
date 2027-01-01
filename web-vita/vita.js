(()=>{
const q=s=>document.querySelector(s), agro=!!q('#freshGrid'), grid=q('#freshGrid,#kpiGrid'), live=q('#live')
const labels={daily:['Livraisons par jour','Daily deliveries',' t'],monthly:['Volume mensuel','Monthly volume',' t'],clients:['Clients actifs','Active clients',''],otif:['Taux de service','Service rate',' %']}
let data
function format(id,v){return v.toLocaleString(S.lang==='fr'?'fr-FR':'en-GB')+labels[id][2]}
function paint(){
 const fr=S.lang==='fr', t=(a,b)=>fr?a:b
 const title=agro?t(['Du champ','au marché.'],['From farm','to market.']):t(['Le frais pour','votre métier.'],['Fresh produce','for your business.'])
 q('#heroTitle').innerHTML=title[0]+'<br><em>'+title[1]+'</em>'
 q('#top .lead').textContent=agro?t('À Casablanca, Vita Agro Capital développe cinq métiers autour des produits frais. Vita Fresh assure la distribution et FreshLink suit les commandes et les livraisons.','Based in Casablanca, Vita Agro Capital develops five businesses around fresh food. Vita Fresh distributes produce and FreshLink tracks orders and deliveries.'):t('Fruits, légumes et herbes pour les restaurants, hôtels et commerces au Maroc. Envoyez votre liste et vos volumes pour recevoir une offre adaptée.','Fruit, vegetables and herbs for restaurants, hotels and retailers in Morocco. Send us your list and quantities for a tailored quote.')
 const cta=q('#top .hero-actions')
 cta.innerHTML='<a href="'+(agro?'#vac-invest':'mailto:vitafresh@vita-agro.com?subject='+encodeURIComponent(t('Devis • Produits frais','Fresh produce quote'))+'&body='+encodeURIComponent(t('Ville, produits, quantités et fréquence souhaitée :','City, products, quantities and frequency:')))+'">'+(agro?t('Espace investisseurs','For investors'):t('Demander un devis','Request a quote'))+' ↗</a><a href="#live">'+t('Voir les chiffres','View figures')+' ↓</a>'
 if(agro)cta.firstChild.onclick=()=>q('#vac-invest details').open=true
 q('[data-i18n=live_eyebrow]').textContent='VITA FRESH  /  '+t('DISTRIBUTION','DISTRIBUTION')
 q('[data-i18n=live_h]').textContent=t('La distribution en chiffres','Distribution at a glance')
 q('[data-i18n=live_p]').textContent=t('Volumes livrés et qualité de service de Vita Fresh au Maroc.','Delivery volumes and service performance for Vita Fresh in Morocco.')
 grid.replaceChildren()
 live.hidden=!data||!Object.keys(data.public).length
 live.style.display=live.hidden?'none':'block'
 if(!data)return
 for(const [id,[v,source]] of Object.entries(data.public)){
  const block=document.createElement('article');block.dataset.metric=id
  const stamp=new Date(data.time*1000).toLocaleString(fr?'fr-FR':'en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
  const since=data.since?new Date(data.since+'-01T12:00:00Z').toLocaleDateString(fr?'fr-FR':'en-GB',{month:'long',year:'numeric',timeZone:'UTC'}):''
  const caption=id==='daily'&&since?t('Depuis ','Since ')+since:''
  const info={manual:caption||'Vita Fresh',erp:'FreshLink · '+stamp,cached:t('Dernier relevé · ','Last reading · ')+stamp,fallback:t('Valeur manuelle · ERP indisponible','Manual · ERP unavailable')}
  const autoLabels={daily:t('Moyenne par jour livré','Average per delivery day'),monthly:t('Volume sur 30 jours','30-day volume'),clients:t('Clients livrés sur 30 jours','Customers served in 30 days'),otif:t('Commandes livrées / clôturées','Delivered / closed orders')}
  const auto=source==='erp'||source==='cached'
  for(const [tag,text] of [['strong',format(id,v)],['b',auto?autoLabels[id]:labels[id][fr?0:1]],['small',auto&&caption?caption+' · '+info[source]:info[source]]]){
   const el=document.createElement(tag);el.textContent=text;block.append(el)
  }
  grid.append(block)
 }
}
async function refresh(){
 try{const r=await fetch('/figures.php',{cache:'no-store'});if(r.ok)data=await r.json()}catch{}
 paint()
}
const old=applyI18n
applyI18n=function(){old();paint()}
window.addEventListener('load',paint)
document.querySelectorAll('[data-lang]').forEach(b=>b.addEventListener('click',()=>setTimeout(paint,80)))
paint();refresh();setInterval(refresh,300000)
const box=document.createElement('dialog')
box.id='metricsEditor'
box.innerHTML='<form><button type="button" id="leaveMetrics" aria-label="Fermer">×</button><h2>Indicateurs Vita Fresh</h2><p>Publication commune à vita-agro.com et fresh.vita-agro.com</p><label>Mot de passe administrateur <input type="password" autocomplete="current-password" required></label><div id="fields"></div><p role="status"></p><button class="publish">Charger les chiffres et l’aperçu ERP</button><button type="button" id="classic">Autres réglages locaux</button></form>'
document.body.append(box)
const form=box.querySelector('form'),fields=q('#fields'),msg=box.querySelector('[role=status]'),btn=box.querySelector('.publish'),pw=box.querySelector('input')
let config
const classic=q('#admFab').onclick
q('#admFab').onclick=()=>box.showModal()
q('#leaveMetrics').onclick=()=>box.close()
q('#classic').onclick=()=>{box.close();classic()}
box.onclose=()=>{config=null;fields.replaceChildren();form.reset();msg.textContent='';btn.textContent='Charger les chiffres et l’aperçu ERP'}
if(location.hash==='#indicateurs')box.showModal()
form.onsubmit=async e=>{
 e.preventDefault()
 const body={password:pw.value,action:config?'save':'view'}
 if(config){
  Object.assign(body,{version:config.version,since:q('#sinceMonth').value,manual:{},auto:[],hidden:[]})
  for(const id in labels){
   body.manual[id]=q('#num'+id).valueAsNumber
   if(q('#auto'+id).checked)body.auto.push(id)
   if(!q('#show'+id).checked)body.hidden.push(id)
  }
  if(!confirm('Publier ces chiffres sur les deux sites ?'))return
 }
 btn.disabled=true;msg.textContent='Chargement…'
 try{
  const r=await fetch('/figures.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  if(!r.ok)throw Error(({403:'Accès refusé.',429:'Réessayez dans une minute.',409:'Modification concurrente. Fermez et rechargez.',422:'Vérifiez les nombres.',503:'Service indisponible. Vérifiez la connexion ERP.'})[r.status]||'Erreur du serveur.')
  const result=await r.json()
  if(!box.open)return
  data=result;paint();config=result.config
  const p=result.preview
  fields.innerHTML='<fieldset><legend>Mention sous les livraisons quotidiennes</legend><label>Depuis / Since <input type="month" min="2000-01" max="2099-12" id="sinceMonth"></label><button type="button" id="clearSince">Masquer la mention</button></fieldset><p>FreshLink · 30 jours glissants · actualisation toutes les 5 min. Si la dernière livraison remonte à plus de 2 jours, les valeurs manuelles sont affichées.</p><p id="syncState"></p>'+Object.keys(labels).map(id=>'<fieldset><legend>'+labels[id][0]+labels[id][2]+'</legend><label>Manuel <input type="number" id="num'+id+'" min="0" max="'+(id==='otif'?100:99999999)+'" step="'+(id==='clients'?1:0.001)+'" required value="'+config.manual[id]+'"></label><label><input type="checkbox" id="auto'+id+'" '+(config.auto.includes(id)?'checked':'')+'> Auto ERP · '+(p.stale?'manuel (ancien)':p.error?'indisponible':format(id,p.values[id]))+'</label><label><input type="checkbox" id="show'+id+'" '+(config.hidden.includes(id)?'':'checked')+'> Visible</label></fieldset>').join('')
  q('#sinceMonth').value=config.since
  q('#clearSince').onclick=()=>q('#sinceMonth').value=''
  q('#syncState').textContent=p.error?'ERP indisponible':('Dernière livraison : '+(p.lastDelivery?p.lastDelivery.split('-').reverse().join('/'):'aucune')+(p.stale?' · Données anciennes, chiffres manuels conservés.':''))
  msg.textContent=body.action==='save'?'Publié sur les deux sites.':'Vérifiez les valeurs ERP avant de cocher Auto.'
  btn.textContent='Publier sur les deux sites'
 }catch(err){msg.textContent=err.message}finally{btn.disabled=false}
}
})()
