(()=>{
 const pairs={
 doc_title:['Vita Logi | Livraison de fruits et légumes à Casablanca','Vita Logi | Fruit and vegetable delivery in Casablanca'],
 hero_eyebrow:['Vita Logi · Projet de lancement à Casablanca','Vita Logi · Planned launch in Casablanca'],
 hero_title:['Du marché|à votre porte.','From the market|to your door.'],
 hero_lead:['Notre première priorité est de déployer des camionnettes hybrides ou électriques pour transporter les fruits et légumes du marché vers les commerçants, cafés, hôtels et restaurants (CHR).','Our first priority is to deploy hybrid or electric vans to deliver fruit and vegetables from the market to retailers, cafés, hotels and restaurants.'],
 ticker:['Départ|Marché de gros||Livraison|Commerces et CHR||Camionnettes|Hybrides ou électriques','Pickup|Wholesale market||Delivery|Retail and hospitality||Vans|Hybrid or electric'],
 kpi_eyebrow:['Priorités de lancement','Launch priorities'],kpi_h:['Une tournée adaptée au marché du matin','A route built around the morning market'],
 kpi_p:['Nous préparons les premières tournées avec les professionnels de Casablanca.','We are planning our first routes with businesses in Casablanca.'],
 seg_eyebrow:['Notre spécialité','Our focus'],seg_h:['Les fruits et légumes, du marché au point de vente','Fruit and vegetables from market to shop'],
 seg_p:['Au lancement, Vita Logi se concentrera sur le transport urbain des achats du marché.','Vita Logi will start with urban delivery of market purchases.'],
 s1h:['Des camionnettes adaptées à la ville','Vans built for the city'],s1p:['Le choix entre hybride et électrique dépendra de la charge, de la distance et des possibilités de recharge.','Payload, distance and charging options will inform our choice of hybrid or electric vans.'],s1l:['Accès aux rues commerçantes|Capacité en caisses|Autonomie par tournée','Access to shopping streets|Crate capacity|Range per route'],
 s2h:['Enlèvement au marché','Market pickup'],s2p:['Le professionnel achète ses produits. La tournée prévoit une collecte au stand convenu puis un acheminement direct.','Customers buy their produce. The route will collect it at an agreed stall for direct delivery.'],s2l:['Point de rendez-vous|Nombre de caisses|Consignes de manutention','Meeting point|Crate count|Handling instructions'],
 s3h:['Livraison aux commerçants et aux CHR','Retail and hospitality deliveries'],s3p:['Nous prévoyons les arrêts en fonction des horaires des boutiques et des cuisines.','We plan stops around store opening times and kitchen schedules.'],s3l:['Marchands et épiceries|Cafés et restaurants|Hôtels','Retailers and grocers|Cafés and restaurants|Hotels'],
 step_h:['Comment préparer votre tournée','How to plan your route'],step_p:['Quatre informations nous aideront à préparer le trajet.','Four details will help us plan your route.'],
 p1k:['01 · Départ','01 · Pickup'],p1h:['Où récupérer vos achats ?','Where should we collect?'],p1p:['Indiquez le marché, le stand et le contact sur place.','Share the market, stall and local contact.'],
 p2k:['02 · Chargement','02 · Load'],p2h:['Combien de caisses ?','How many crates?'],p2p:['Précisez les produits, le poids et les consignes de transport.','List the produce, weight and handling requirements.'],
 p3k:['03 · Arrivée','03 · Destination'],p3h:['Où livrer ?','Where should we deliver?'],p3p:['Donnez l’adresse de votre commerce et les conditions d’accès.','Tell us the delivery address and access requirements.'],
 p4k:['04 · Horaires','04 · Timing'],p4h:['À quelle heure ?','What time?'],p4p:['Indiquez vos jours d’achat et votre créneau de réception.','Share your buying days and delivery window.'],
 road_h:['Des premières tournées à une flotte de proximité','From pilot routes to a local fleet'],road_p:['Chaque étape dépendra des besoins observés sur le terrain.','Each step depends on demand observed in the field.'],
 inv_r1_items:['Camionnettes hybrides ou électriques|Essais de tournées au départ du marché|Suivi des coûts et de la ponctualité','Hybrid or electric vans|Pilot routes from the market|Cost and punctuality monitoring'],
 contact_title:['Vos achats au marché,|votre tournée.','Your market purchases,|your route.'],contact_p:['Envoyez-nous le marché de départ, le quartier à desservir, le nombre de caisses et les jours souhaités.','Send us your market, destination area, crate count and preferred days.'],
 foot_tag:['Fruits et légumes · Transport urbain','Fruit and vegetables · Urban transport']
 }
 for(const [k,[fr,en]] of Object.entries(pairs)){T.fr[k]=fr;T.en[k]=en}
 const rows=[
 ['Camionnettes hybrides ou électriques','Hybrid or electric vans','Comparer les modèles selon la charge et les trajets urbains.','Compare models for payload and urban routes.'],
 ['Tournées pilotes','Pilot routes','Tester la collecte au marché et la livraison aux commerçants et aux CHR.','Test market pickup and delivery to retailers and hospitality businesses.'],
 ['Extension par quartier','Neighbourhood expansion','Ajouter des tournées selon les volumes et la régularité des demandes.','Add routes based on order frequency and volume.']]
 ROAD.splice(0,ROAD.length,...rows.map(([h_fr,h_en,p_fr,p_en],i)=>({year:'0'+(i+1),h_fr,h_en,p_fr,p_en,s_fr:i?'Prévu':'Priorité',s_en:i?'Planned':'Priority'})))
 KPIS.splice(0,KPIS.length,...[['Marché de gros','Wholesale market','Enlèvement des achats','Collect purchases'],['Fruits et légumes','Fruit and vegetables','Transport en caisses','Crate transport'],['Commerçants','Retailers','Épiceries et marchands','Grocers and shops'],['CHR','Hospitality','Cafés, hôtels et restaurants','Cafés, hotels and restaurants']].map(([lab_fr,lab_en,sub_fr,sub_en],i)=>({id:'launch'+i,num:'0'+(i+1),lab_fr,lab_en,sub_fr,sub_en})))
 apply()
 const sync=()=>{
  const t=T[lang],h=document.querySelector('#heroTitle'),lead=document.querySelector('#top .lead')
  if(lead.textContent!==t.hero_lead)lead.textContent=t.hero_lead
  if(h.textContent!==t.hero_title.replace('|','')){
   const [a,b]=t.hero_title.split('|'),em=document.createElement('em');em.textContent=b;h.replaceChildren(a,document.createElement('br'),em)
  }
 }
 sync();new MutationObserver(sync).observe(document.querySelector('#top .hero-in'),{childList:true,subtree:true})
 for(const l of ['fr','en']){
  const summary=document.querySelector('#vac-invest strong .vac-'+l)
  if(summary)summary.textContent=l==='fr'?'Du marché aux commerces et aux CHR':'Market deliveries for retail and hospitality'
 }
})()
