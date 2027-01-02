(()=>{
 const site=document.currentScript.dataset.vitaSite
 const brand={agro:'Vita Agro Capital',fresh:'Vita Fresh',shop:'Vita Fresh Shop',tech:'Vita Tech',logi:'Vita Logi',trad:'Vita Trad',stores:'Vita Stores'}[site]
 if(!brand||document.querySelector('vita-guide,#chat-fab'))return
 const host=document.createElement('vita-guide')
 host.dataset.copyUi=''
 document.body.append(host)
 const root=host.attachShadow({mode:'open'})
 root.innerHTML=`<style>
 :host{all:initial;position:fixed;z-index:154;left:14px;bottom:calc(16px + env(safe-area-inset-bottom,0px));font:15px/1.48 system-ui,sans-serif;color:#14352d;text-align:left}
 *{box-sizing:border-box}[hidden]{display:none!important}button,input,a{font:inherit}button,a{cursor:pointer}button{border:0;background:none;color:inherit}
 .open{border-radius:32px;background:#104937;color:white;display:flex;align-items:center;gap:9px;font-weight:650;padding:12px 17px;box-shadow:0 5px 22px #06291e38;border:1px solid #ffffff60}
 section{width:min(390px,calc(100vw - 28px));height:min(570px,calc(100dvh - 36px));overflow:hidden;display:flex;flex-direction:column;background:#f5f7f3;border:1px solid #c6d9ce;border-radius:20px;box-shadow:0 20px 80px #05281d42}
 header{display:flex;align-items:center;gap:12px;padding:17px;background:#113e32;color:#fff}header b{display:block;font-size:16px}header span{font-size:12px;color:#d5e7db}header button{margin-inline-start:auto;font-size:26px;width:37px}
 main{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:14px}
 article{background:white;border:1px solid #dce6dc;border-radius:15px 15px 15px 3px;padding:12px 14px;margin:0 0 10px;max-width:94%;white-space:pre-wrap;overflow-wrap:anywhere}
 .mine{background:#184c3e;color:white;width:fit-content;margin-inline-start:auto;border-radius:15px 15px 3px 15px}
 a{display:block;color:#135740;font-weight:650;text-decoration:underline;text-underline-offset:3px;margin-top:9px}
 nav{display:flex;gap:6px;flex-wrap:wrap;padding:7px 12px;max-height:112px;overflow:auto}
 nav button{border-radius:22px;font-size:13px;border:1px solid #b5d1bd;padding:7px 11px;background:#fff;font-weight:550}nav button:hover{background:#e0edde}
 form{display:flex;gap:6px;background:white;padding:12px;border-top:1px solid #dce6dc}
 input{min-width:0;flex:1;font-size:16px;border:none;color:#163a31;padding:6px}
 form button{border-radius:50%;background:#195640;color:#fff;width:42px;height:42px;font-size:21px}
 </style>
 <button class="open" aria-controls="guide" aria-expanded="false"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 11.5a8.5 8.5 0 0 1-12 8L3 21l1.5-5A8.5 8.5 0 1 1 20 11.5Z"/><path d="M8 10h8M8 14h5"/></svg><span></span></button>
 <section id="guide" role="dialog" aria-labelledby="name" hidden><header><div><b id="name"></b><span></span></div><button>×</button></header>
 <main role="log" aria-live="polite"></main><nav></nav><form><input maxlength="500" required dir="auto" autocomplete="off"><button type="submit">↑</button></form></section>`
 const q=s=>root.querySelector(s),open=q('.open'),panel=q('section'),feed=q('main'),field=q('input'),close=q('header button')
 let lang=0
 const t=(...list)=>list[lang]||list[0]
 const shop='https://shop.vita-agro.com/'
 const home=id=>document.getElementById(id)?'#'+id:'/'+(lang===1?'?lang=en':'')+'#'+id
 const path=p=>'/'+p+'.html'+(lang===1&&site!=='shop'?'?lang=en':'')
 function contact(){
  const links=[[t('Contacter l’équipe','Contact the team','تواصل مع الفريق'),path('contact')]]
  for(const [sel,name] of [['.vita-social-links a[href^="https://wa.me/"]','WhatsApp'],['#contact a[href^="mailto:"], main a[href^="mailto:"], footer a[href^="mailto:"]','E-mail'],['a[href^="tel:+"]',t('Appeler','Call','اتصل')]]){
   const el=[...document.querySelectorAll(sel)].find(a=>a.getAttribute('href').length>5&&a.style.display!=='none')
   if(el)links.push([name,el.href])
  }
  return links
 }
 const items={
 agro:[
  [/filiale|subsidiar|metier|activit|business|groupe|شرك/,'filiales',['Filiales','Subsidiaries','الشركات'],['Vita Fresh distribue les produits frais. Vita Logi prépare les tournées, Vita Tech développe les logiciels, Vita Trad travaille sur le négoce international et Vita Stores sur les commerces de quartier.','Vita Fresh distributes produce, Vita Logi plans transport, Vita Tech builds software, Vita Trad develops trade and Vita Stores focuses on local shops.','المجموعة كتجمع توزيع الخضر والفواكه، النقل، البرمجيات، التجارة الدولية والمتاجر.']],
  [/invest|dossier|financ|capital|parten|partner|استثمار/,'financement',['Investir','Invest','الاستثمار'],['Pour demander le dossier investisseur, précisez votre organisation, le métier qui vous intéresse et le type de partenariat recherché.','To request investor materials, share your organisation, the business you are interested in and your proposed partnership.','لطلب ملف الاستثمار، عرف بالمؤسسة ديالك ونوع الشراكة اللي باغي.']],
  [/chiffre|volume|tonne|indicateur|perform|metric|figure|ارقام/,'live',['Chiffres','Figures','الأرقام'],['Voici les indicateurs de Vita Fresh. Les valeurs manuelles prennent le relais lorsque les relevés ERP sont anciens.','See Vita Fresh figures. Manual figures can be used when ERP data is stale.','شوف الأرقام المنشورة ديال فيتا فريش.']]],
 fresh:[
  [/devis|grossiste|gros|restaurant|hotel|cafe|chr|profe|quote|wholesale|مطعم|الجملة|عرض/,'contact',['Devis professionnel','Business quote','عرض الثمن'],['Pour un devis, indiquez la ville, les produits, le calibre, les quantités et la fréquence. Exemple : 10 kg de tomates à salade chaque lundi pour un restaurant à Casablanca.','Send your city, produce list, sizes, quantities and delivery schedule. For example, 10 kg of salad tomatoes every Monday.','باش تاخد عرض الثمن، صيفط المدينة، المنتوجات، الكمية ومواعيد التوصيل.']],
  [/achet|command|produit|boutique|prix|tarif|catalog|order|buy|price|fruit|legume|خضر|تسوق|ثمن/,shop,['Acheter en ligne','Shop online','تسوق'],['La boutique affiche les variétés, les prix et les unités. Pour les besoins réguliers d’un commerce, demandez un devis professionnel.','The shop lists varieties, prices and units. For regular business deliveries, request a quote.','فالمتجر تلقى الأنواع والثمن والوحدة ديال البيع.']]],
 logi:[
  [/camion|hybrid|electri|flotte|vehicule|van|fleet|سيار/,'feuille-de-route',['Camionnettes','Vans','السيارات'],['La priorité est de déployer des camionnettes hybrides ou électriques. Le choix dépendra des trajets, de la charge et des possibilités de recharge.','The plan prioritises hybrid or electric vans, depending on distance, payload and charging access.','الأولوية لسيارات نفعية هجينة أو كهربائية حسب المسافة والحمولة وإمكانية الشحن.']],
  [/tournee|trajet|transport|livr|marche|logist|devis|route|deliver|shipping|market|نقل|توصيل/,'contact',['Organiser une tournée','Plan a route','تنظيم التوصيل'],['Vita Logi prépare des tournées de fruits et légumes du marché aux commerçants, cafés, hôtels et restaurants. Pour étudier votre trajet, précisez le marché, le quartier, le nombre de caisses et le créneau.','Vita Logi is planning produce deliveries from markets to retailers, cafés, hotels and restaurants. Share your market, area, crate count and time window.','المشروع كيوجد لنقل الخضر والفواكه من السوق للتجار والمقاهي والفنادق والمطاعم. حدد السوق والحي وعدد الصناديق والوقت.']]],
 tech:[
  [/demo|devis|presentation|essai|quote|تجربة/,'contact',['Démonstration','Request a demo','تجربة'],['Pour une démonstration, décrivez votre activité, les tâches à simplifier, le nombre d’utilisateurs et les sites concernés. Utilisez des données fictives.','Tell us about your work, tasks, users and locations. Use sample data for a demonstration.','حدد النشاط، المهام وعدد المستخدمين بلا معلومات خاصة.']],
  [/logiciel|erp|freshlink|catalog|appli|tarif|prix|abonn|licen|software|price|stock|برنامج|ثمن/,'apps',['Logiciels et prix','Software and prices','البرامج والأثمنة'],['Le catalogue permet de filtrer par métier et de comparer les abonnements et les licences. Pour la distribution, commencez par FreshLink Pro.','Filter the catalog by business and compare subscriptions and licenses. For distribution, start with FreshLink Pro.','اختار المجال ديالك وقارن بين الاشتراك والرخصة. للتوزيع شوف FreshLink Pro.']]],
 trad:[
  [/prix|tarif|devis|volum|offre|quote|price|ثمن/,'contact',['Demande de prix','Price request','طلب الثمن'],['Pour comparer les offres, demandez le même calibre, le même poids net par colis et le même conditionnement. Indiquez le volume et la destination.','Compare offers with the same size, net weight and packaging. Include your volume and destination.','قارن نفس الحجم والوزن والتلفيف، وحدد الكمية والوجهة.']],
  [/import|export|sourc|negoc|commerce|fourniss|supplier|trade|تصدير|استيراد/,'activites',['Import et export','Import and export','استيراد وتصدير'],['Vita Trad travaille sur le négoce de fruits, légumes et herbes. Indiquez le pays de départ, la destination, la variété et la période souhaitée.','Vita Trad focuses on fruit, vegetables and herbs. Include origin, destination, variety and the requested period.','حدد بلد الانطلاق، الوجهة، الصنف والفترة المطلوبة.']]],
 stores:[
  [/local|emplacement|surface|location|premises|parten|محل/,'contact',['Proposer un local','Offer a location','اقتراح محل'],['Pour proposer un local, indiquez la ville, le quartier, la surface, la façade et les accès pour les livraisons.','For a proposed shop, tell us the city, area, floor space, frontage and delivery access.','حدد المدينة والحي والمساحة والواجهة وإمكانية دخول سيارات التوصيل.']],
  [/magasin|boutique|concept|ouvert|horaire|adresse|store|shop|open|متجر|عنوان/,'activites',['Magasins','Stores','المتاجر'],['Vita Stores développe un projet de commerces de proximité. Avant de vous déplacer, demandez confirmation de l’adresse et des horaires à l’équipe.','Vita Stores is developing neighbourhood shops. Confirm the address and opening hours with the team before visiting.','المشروع ديال متاجر القرب فمرحلة التطوير. تواصل مع الفريق للتأكد من العنوان والتوقيت.']]],
 shop:[
  [/produit|prix|catalog|legume|fruit|herbe|acheter|price|buy|ثمن|منتج/,shop+'#catalogue',['Catalogue','Catalog','المنتجات'],['Consultez le catalogue de Vita Fresh pour retrouver les prix et conditionnements actuels.','Check the Vita Fresh catalog for current prices and packaging.','شوف الأثمنة والوحدات فالكتالوج.']],
  [/commande|panier|order|basket|طلب/,shop+'#commander',['Commander','Order','الطلب'],['Ajoutez vos produits au panier, vérifiez les unités puis renseignez vos coordonnées dans le formulaire de commande.','Add products to your basket, check units and complete the order form.','زيد المنتوجات للسلة وتأكد من الكميات وعمر استمارة الطلب.']]]
 }[site]
 function add(text,links=[],mine=false){
  const block=document.createElement('article');block.dir='auto';block.textContent=text
  if(mine)block.className='mine'
  for(const [title,url] of links){
   const a=document.createElement('a');a.textContent=title+' ↗';a.href=url
   if(!['https:','mailto:','tel:'].includes(a.protocol))continue
   a.onclick=hide;block.append(a)
  }
  feed.append(block);feed.scrollTop=feed.scrollHeight
 }
 const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f]/g,'').replace(/[إآأ]/g,'ا')
 function answer(input,chosen){
  const text=input.trim();if(!text)return
  const s=norm(text)
  if(/[\u0600-\u06ff]/.test(s))lang=2
  else if(!chosen){
   if(/\b(hello|hi|what|where|why|can|how|your|want|need|price|order|delivery|thanks)\b/.test(s))lang=1
   else if(/\b(bonjour|merci|votre|vous|quel|comment|devis|livraison|salut|commander)\b/.test(s))lang=0
  }
  add(text,[],true)
  const item=chosen||items.find(entry=>entry[0].test(s))
  if(/suivi.*commande|ou est ma commande|track.*order|my order|تتبع/.test(s))add(t('Pour le suivi, contactez la boutique avec votre référence en privé. Je n’ai pas accès à votre commande.','Contact the shop privately with your order reference. I cannot see your order.','صيفط رقم الطلبية للفريق فالخاص.'),[[t('Contacter la boutique','Shop support','تواصل مع المتجر'),shop+'contact.html']])
  else if(/whats|numero|telephone|email|e-mail|appeler|contact|joindre|phone|واتساب|اتصال/.test(s))add(t('Voici les moyens de joindre l’équipe de ','Reach the team at ','تواصل مع فريق ')+brand+'.',contact())
  else if(item){
   const url=item[1],links=[[t('Voir la rubrique','View details','التفاصيل'),url.startsWith('https:')?url:home(url)]]
   if(['contact','financement'].includes(url))links.push(...contact().slice(0,2))
   add(t(...item[3]),links)
  }else if(/invest|partenariat|partnership|استثمار/.test(s))add(t('Présentez votre projet et précisez le métier qui vous intéresse. L’équipe pourra étudier votre proposition.','Describe your project and the business you are interested in.','عرف بالمشروع والمجال اللي كيهمك.'),[[t('Espace investisseurs','Investors','الاستثمار'),'https://vita-agro.com/#financement'],...contact().slice(0,1)])
  else if(/livrai|توصيل|delivery/.test(s)&&['fresh','shop'].includes(site))add(t('Précisez la ville, le quartier et les volumes. Le créneau et les frais doivent être confirmés pour chaque commande.','Share your city, area and quantities. Delivery times and fees require confirmation.','حدد المدينة والحي والكمية، والفريق يأكد الوقت والثمن.'),contact())
  else if(/^(bonjour|hello|salut|salam|hi|مرحبا|سلام|merci|thanks|شكرا)/.test(s))welcome()
  else{
   const terms=s.split(/[^\p{L}0-9]+/u).filter(w=>w.length>3&&!['votre','avec','vous','pour','what','your','this','comment','quel','quels','dans','quelle','aimerais','souhaite'].includes(w))
   const found=[...document.querySelectorAll('section h2,section h3,main h2')].find(h=>terms.some(w=>norm(h.textContent).includes(w)))
   const area=found?.closest('section[id]')
   if(area)add(t('Cette rubrique peut vous aider : ','This section may help: ','شوف هاد الفقرة: ')+found.textContent.trim(),[[t('Consulter','View','التفاصيل'),'#'+area.id]])
   else add(t('Je n’ai pas reconnu le sujet. Choisissez une question ci-dessous ou précisez votre besoin à l’équipe.','Choose a topic below or send your question to the team.','اختار موضوع من لتحت أو سول الفريق.'),[[t('À propos','About','معلومات'),path('about')],...contact().slice(0,1)])
  }
  choices()
 }
 function choices(){
  const nav=q('nav');nav.replaceChildren()
  for(const item of items){
   const btn=document.createElement('button');btn.textContent=t(...item[2])
   btn.onclick=()=>answer(btn.textContent,item);nav.append(btn)
  }
  const team=document.createElement('button');team.textContent=t('Contact','Contact','اتصال');team.onclick=()=>answer(team.textContent);nav.append(team)
  field.placeholder=t('Votre question…','Your question…','سؤالك…');field.setAttribute('aria-label',field.placeholder)
  q('form button').setAttribute('aria-label',t('Envoyer','Send','إرسال'))
  close.setAttribute('aria-label',t('Fermer','Close','إغلاق'))
 }
 function welcome(){
  add(t('Bonjour ! Je suis Nour, le guide de ','Hello! I’m Nour, your guide to ','مرحبا، أنا نور من ')+brand+'. '+t('Voici mes rubriques : ','Ask me about ','نقدر نعاونك فـ ')+items.map(a=>t(...a[2])).join(' · ')+'.')
 }
 function hide(){panel.hidden=true;open.hidden=false;open.setAttribute('aria-expanded','false');open.focus({preventScroll:true})}
 function language(){lang=document.documentElement.lang.startsWith('en')?1:0;q('.open span').textContent=t('Besoin d’aide ?','Need help?');q('header span').textContent=t('Guide automatique','Automated guide');choices()}
 q('#name').textContent='Nour · '+brand
 language()
 new MutationObserver(language).observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
 open.onclick=()=>{open.hidden=true;panel.hidden=false;open.setAttribute('aria-expanded','true');if(!feed.childElementCount)welcome();field.focus({preventScroll:true})}
 close.onclick=hide
 panel.onkeydown=e=>{if(e.key==='Escape')hide()}
 q('form').onsubmit=e=>{e.preventDefault();const text=field.value;field.value='';answer(text);field.focus({preventScroll:true})}
})()
