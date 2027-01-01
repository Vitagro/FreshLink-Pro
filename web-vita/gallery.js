(()=>{
 const hero=document.querySelector('#top')
 const main=hero?.dataset.business==='agro'
 const btn=document.createElement('button')
 btn.type='button';btn.textContent='Photos des six sites'
 btn.style.cssText='display:block;width:100%;margin:14px 0;background:#124c38;color:white'
 const metrics=document.querySelector('#metricsEditor')
 if(metrics)metrics.querySelector('h2').after(btn)
 if(!main){
  const link=document.createElement('a')
  link.textContent='Administration des photos'
  link.href='https://vita-agro.com/#photos'
  link.style.cssText='display:block;font:12px system-ui;text-align:center;color:inherit;padding:15px'
  document.querySelector('footer')?.append(link)
  btn.onclick=()=>location.assign(link.href)
  if(location.hash==='#photos')location.replace(link.href)
  return
 }
 const dialog=document.createElement('dialog')
 dialog.id='galleryAdmin'
 dialog.innerHTML=`<button type="button" id="photoClose" aria-label="Fermer">×</button><h2>Photos des six sites</h2>
 <form><label>Mot de passe administrateur Vita Agro<input type="password" required autocomplete="current-password"></label><button>Ouvrir la photothèque</button></form>
 <div id="photoTools" hidden>
 <div class="photoChoices"><label>Site<select id="photoSite"></select></label><label>Emplacement<select id="photoNumber"><option value="1">1 · Accueil</option><option value="2">2 · Galerie</option><option value="3">3 · Galerie</option></select></label></div>
 <p id="photoHint"></p><img alt="Aperçu de la photo sélectionnée">
 <label>Choisir une photo sur cet appareil<input type="file" accept="image/jpeg,image/png,image/webp"></label>
 <p>JPG, PNG ou WebP · 20 Mo maximum. Préférez une photo horizontale avec le sujet au centre ou à droite.</p>
 <button id="photoPublish" disabled>Publier la photo</button> <button id="photoDefault">Restaurer la photo d’origine</button>
 </div><p role="status" aria-live="polite"></p>`
 document.body.append(dialog)
 const q=s=>dialog.querySelector(s)
 const form=q('form'),pw=q('[type=password]'),site=q('#photoSite'),number=q('#photoNumber'),status=q('[role=status]'),tools=q('#photoTools'),preview=q('img'),file=q('[type=file]'),publish=q('#photoPublish'),restore=q('#photoDefault')
 for(const [id,name] of Object.entries({agro:'Vita Agro Capital',fresh:'Vita Fresh',tech:'Vita Tech',logi:'Vita Logi',trad:'Vita Trad',stores:'Vita Stores'}))site.add(new Option(name,id))
 const slot=()=>site.value+'-'+number.value
 const url=()=>'/photos.php?slot='+slot()
 let token='',photo=null,local='',run=0,busy=false
 function reset(){
  run++;if(local)URL.revokeObjectURL(local)
  local='';photo=null;file.value='';publish.disabled=true;status.textContent=''
 }
 function show(){
  reset();preview.src=url()+'&v='+Date.now()
  q('#photoHint').textContent=site.value!=='agro'&&number.value==='1'?'Cette photo apparaît aussi dans la rubrique Filiales de Vita Agro.':'La photo sera visible sur '+site.selectedOptions[0].textContent+'.'
 }
 function open(){
  metrics?.close();if(!dialog.open)dialog.showModal()
 }
 btn.onclick=open
 if(location.hash==='#photos')open()
 addEventListener('hashchange',()=>{if(location.hash==='#photos')open()})
 q('#photoClose').onclick=()=>dialog.close()
 dialog.onclose=()=>{
  reset();form.reset();form.hidden=false;tools.hidden=true
  if(token)fetch(url(),{method:'POST',headers:{'X-Vita-Gallery':token},body:new URLSearchParams({action:'logout'})}).catch(()=>{})
  token=''
  if(location.hash==='#photos')history.replaceState(null,'',location.pathname+location.search)
 }
 site.onchange=number.onchange=show
 form.onsubmit=async e=>{
  e.preventDefault();if(busy)return;busy=true;status.textContent='Vérification…'
  try{
   const r=await fetch('/photos.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:pw.value})})
   if(!r.ok)throw Error(r.status===429?'Réessayez dans une minute.':r.status===403?'Mot de passe refusé.':'Service indisponible.')
   const d=await r.json()
   if(!d.ready||!d.token)throw Error('Traitement photo indisponible sur le serveur.')
   if(!dialog.open)return
   token=d.token;form.hidden=true;tools.hidden=false;show()
  }catch(e){status.textContent=e.message}finally{pw.value='';busy=false}
 }
 file.onchange=async()=>{
  const f=file.files[0];show();if(!f)return
  const ticket=run
  try{
   if(f.size>20*1024*1024||!['image/jpeg','image/png','image/webp'].includes(f.type))throw Error('Choisissez une image JPG, PNG ou WebP de moins de 20 Mo.')
   const img=await createImageBitmap(f,{imageOrientation:'from-image'})
   const c=document.createElement('canvas'),ratio=Math.min(1,2200/Math.max(img.width,img.height))
   c.width=Math.round(img.width*ratio);c.height=Math.round(img.height*ratio)
   if(c.width<300||c.height<180)throw Error('Photo trop petite. Choisissez une image de meilleure résolution.')
   const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);img.close()
   const jpg=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.89))
   if(ticket!==run)return
   if(!jpg||jpg.size>5000000)throw Error('Choisissez une photo plus légère.')
   photo=jpg;local=URL.createObjectURL(jpg);preview.src=local
   publish.disabled=false;status.textContent='Aperçu uniquement. Cliquez sur Publier pour mettre la photo en ligne.'
  }catch(e){if(ticket===run)status.textContent=e.message}
 }
 async function save(action){
  if(busy||!token)return
  if(!confirm((action==='restore'?'Restaurer la photo d’origine':'Publier cette photo')+' sur '+site.selectedOptions[0].textContent+' · emplacement '+number.value+' ?'))return
  const data=new FormData();data.set('action',action);if(photo&&action==='replace')data.set('photo',photo,'photo.jpg')
  busy=true;tools.inert=true;status.textContent='Publication…'
  try{
   const r=await fetch(url(),{method:'POST',headers:{'X-Vita-Gallery':token},body:data})
   if(!r.ok)throw Error(({401:'Session expirée. Fermez et reconnectez-vous.',413:'Photo trop volumineuse.',422:'Image illisible ou trop petite.'})[r.status]||'Publication impossible. Réessayez.')
   if(!(await r.json()).ok)throw Error('Publication non confirmée.')
   show();status.textContent='Photo publiée.'
   window.dispatchEvent(new CustomEvent('vita-photo',{detail:slot()}))
  }catch(e){status.textContent=e.message}finally{busy=false;tools.inert=false}
 }
 publish.onclick=()=>save('replace');restore.onclick=()=>save('restore')
})()
