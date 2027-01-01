(()=>{
 const hero=document.querySelector('#top.hero')
 if(!hero)return
 const site=hero.dataset.business
 const slides={
  agro:[16,10,5],fresh:[13,11,25],tech:[31,20,30],
  logi:[5,27,28],trad:[28,18,3],stores:[23,3,11]
 }[site]
 const captions={
  16:['Cultures','Farming'],10:['Récolte','Harvest'],5:['Transport routier','Road transport'],
  13:['Produits de saison','Seasonal produce'],11:['Sélection','Selection'],25:['Restauration','Food service'],
  31:['Travail en équipe','Teamwork'],20:['Analyse des données','Data analysis'],30:['Conception','Design'],
  28:['Commerce international','International trade'],18:['Vergers','Orchards'],3:['Fruits frais','Fresh fruit'],
  27:['Logistique','Logistics'],32:['Commerce de proximité','Local shops'],23:['Fruits et légumes','Fruit and vegetables']
 }
 const div=document.createElement('div')
 div.className='field-nav wrap'
 div.innerHTML='<span class="field-label" aria-live="polite"></span><div class="field-buttons"><button type="button">←</button><button type="button">→</button></div>'
 hero.append(div)
 const [back,next]=div.querySelectorAll('button')
 const label=div.firstChild
 let active=0,version=0
 function update(){
  const english=document.documentElement.lang.startsWith('en')
  back.ariaLabel=english?'Previous photo':'Photo précédente'
  next.ariaLabel=english?'Next photo':'Photo suivante'
  label.textContent='0'+(active+1)+' / 03    —    '+captions[slides[active]][+english]
 }
 function change(step){
  const ticket=++version, target=(active+step+slides.length)%slides.length
  const img=new Image()
  img.onload=()=>{
   if(ticket!==version)return
   hero.style.setProperty('--scene','url("'+img.src+'")')
   active=target;update()
  }
  img.onerror=()=>{label.textContent=document.documentElement.lang==='en'?'Image unavailable':'Photo indisponible'}
  img.src='/field-'+slides[target]+'.webp'
 }
 next.onclick=()=>change(1)
 back.onclick=()=>change(-1)
 update()
 new MutationObserver(update).observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
 const grid=document.getElementById('subsGrid')
 if(grid){
  function decorate(){
   for(const item of grid.querySelectorAll('.sub')){
    const name=item.querySelector('h3')?.textContent.split(' ').pop().toLowerCase()
    const id={fresh:13,tech:31,trad:28,logi:5,stores:23}[name]
    if(!id||item.querySelector('.field-thumb'))continue
    const img=new Image()
    img.className='field-thumb';img.alt='';img.loading='lazy';img.src='/field-'+id+'.webp'
    item.prepend(img)
   }
  }
  decorate();new MutationObserver(decorate).observe(grid,{childList:true})
 }
})()
