(()=>{
 const hero=document.querySelector('#top.hero')
 if(!hero)return
 const site=hero.dataset.business
 const slides=[1,2,3]
 const photo=(name,n)=>'https://vita-agro.com/photos.php?slot='+name+'-'+n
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
  label.textContent='0'+(active+1)+' / 03    —    '+({agro:'Vita Agro Capital',fresh:'Vita Fresh',tech:'Vita Tech',logi:'Vita Logi',trad:'Vita Trad',stores:'Vita Stores'})[site]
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
  img.src=photo(site,slides[target])
 }
 next.onclick=()=>change(1)
 back.onclick=()=>change(-1)
 update()
 new MutationObserver(update).observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
 window.addEventListener('vita-photo',e=>{
  if(e.detail===site+'-'+slides[active])hero.style.setProperty('--scene','url("'+photo(site,slides[active])+'&v='+Date.now()+'")')
  const thumb=document.querySelector('[data-photo-slot="'+e.detail+'"]')
  if(thumb)thumb.src=photo(e.detail.split('-')[0],1)+'&v='+Date.now()
 })
 const grid=document.getElementById('subsGrid')
 if(grid){
  function decorate(){
   for(const item of grid.querySelectorAll('.sub')){
    const name=item.querySelector('h3')?.textContent.split(' ').pop().toLowerCase()
    const id={fresh:13,tech:31,trad:28,logi:5,stores:23}[name]
    if(!id||item.querySelector('.field-thumb'))continue
    const img=new Image()
    img.className='field-thumb';img.alt='';img.loading='lazy';img.dataset.photoSlot=name+'-1';img.src=photo(name,1)
    if(name==='logi'){
     const desc=item.querySelector('.sub-mission')
     if(desc)desc.textContent=document.documentElement.lang==='fr'?'Projet de livraison de fruits et légumes du marché aux commerçants, cafés, hôtels et restaurants en camionnettes hybrides ou électriques.':'Planned fruit and vegetable deliveries from the market to retailers, cafés, hotels and restaurants using hybrid or electric vans.'
    }
    item.prepend(img)
   }
  }
  decorate();new MutationObserver(decorate).observe(grid,{childList:true})
 }
})()
