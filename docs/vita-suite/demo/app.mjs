const $=id=>document.getElementById(id);
const modules={
 'Control Tower':{desc:'Vue consolidée des commandes, stocks et flux.',data:'orders',actions:[]},
 'ERP':{desc:'Création de commandes commerciales fictives et libération vers le WMS.',data:'orders',actions:['order','release']},
 'WMS':{desc:'Réception, lots, réservations FEFO et expédition.',data:'stock',actions:['receive','ship']},
 'WES':{desc:'Planification des missions de préparation selon la capacité.',data:'missions',actions:['schedule']},
 'WCS':{desc:'Simulation uniquement : aucun équipement physique connecté.',data:'missions',actions:['simulate']},
 'Cargo Express':{desc:'Confirmation de livraison simulée, sans appel à Cargo Express réel.',data:'deliveries',actions:['deliver']},
 'Billing':{desc:'Calcul de prestations fictives à 2,50 MAD/unité ; aucune facture réelle.',data:'charges',actions:['bill']},
 'Intégration':{desc:'Événements de démonstration et traçabilité.',data:'events',actions:[]}
};
const fields={
 receive:[['sku','Article'],['lot','Lot'],['location','Emplacement'],['quantity','Quantité','number'],['expiry','Expiration (optionnel)','date']],
 order:[['customer','Client'],['sku','Article','sku'],['quantity','Quantité','number']],
 release:[['orderId','Commande brouillon','draft']],
 schedule:[['capacity','Capacité','number']],
 simulate:[['missionId','Mission planifiée','mission']],
 ship:[['orderId','Commande réservée','reserved'],['manualConfirmed','Confirmer préparation manuelle','boolean']],
 deliver:[['orderId','Commande expédiée','shipped']],
 bill:[['orderId','Commande livrée','delivered']]
};
const labels={receive:'Réceptionner',order:'Créer commande',release:'Libérer et réserver',schedule:'Planifier les missions',simulate:'Simuler préparation',ship:'Expédier',deliver:'Confirmer livraison',bill:'Calculer prestation'};
const columns={orders:['id','customer','sku','quantity','status'],stock:['sku','lot','location','expiry','onHand','reserved'],missions:['id','orderId','units','status'],deliveries:['orderId','reference','source'],charges:['orderId','quantity','totalMinor','currency','status'],events:['type','aggregateId','sequence']};
const translations={id:'ID',customer:'Client',sku:'Article',quantity:'Quantité',status:'Statut',lot:'Lot',location:'Emplacement',expiry:'Expiration',onHand:'Physique',reserved:'Réservé',orderId:'Commande',units:'Unités',reference:'Référence',source:'Source',totalMinor:'Montant MAD',currency:'Devise',type:'Événement',aggregateId:'Objet',sequence:'Séquence'};
let state,token,current='Control Tower',principal;
const permissions={manager:Object.keys(labels),operator:['receive','schedule','simulate','ship'],sales:['order','release'],transport:['deliver'],finance:['bill'],viewer:[]};
function elem(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;}
function table(target,items,keys){target.replaceChildren();if(!items.length){target.append(elem('p','Aucun enregistrement.'));return;}const t=elem('table'),head=elem('thead'),hr=elem('tr');for(const k of keys)hr.append(elem('th',translations[k]||k));head.append(hr);t.append(head);const body=elem('tbody');for(const item of items){const r=elem('tr');for(const k of keys)r.append(elem('td',k==='totalMinor'?(item[k]/100).toFixed(2):String(item[k]??'—')));body.append(r);}t.append(body);target.append(t);}
function render(){const m=modules[current];const actions=m.actions.filter(a=>(permissions[principal?.role||'manager']||[]).includes(a));$('title').textContent=current;$('section-title').textContent=current==='Control Tower'?'Commandes en cours':current;$('description').textContent=m.desc;for(const b of $('nav').children)b.setAttribute('aria-current',b.textContent===current?'page':'false');const stats=[['Stock physique',state.metrics.onHand],['Stock réservé',state.metrics.reserved],['Commandes ouvertes',state.metrics.openOrders],['Prestations simulées',(state.metrics.simulatedChargesMinor/100).toFixed(2)+' MAD']];$('metrics').replaceChildren(...stats.map(([k,v])=>{const d=elem('div');d.className='metric';d.append(elem('small',k),elem('strong',v));return d;}));table($('table'),state[m.data],columns[m.data]);table($('events'),state.events.slice().reverse().slice(0,20),columns.events);$('operations').hidden=!actions.length;$('action').replaceChildren(...actions.map(a=>{const o=elem('option',labels[a]);o.value=a;return o;}));renderFields();}
function renderFields(){const a=$('action').value;$('fields').replaceChildren();for(const [name,label,type='text'] of fields[a]||[]){const l=elem('label',label);let control;if(['text','date','number'].includes(type)){control=elem('input');control.type=type;control.required=type!=='date';if(type==='number'){control.min=1;control.max=10000;control.value=1;}}else {control=elem('select');const opts=type==='boolean'?[['false','Non'],['true','Oui']]:type==='sku'?[...new Set(state.stock.map(r=>r.sku))].map(s=>[s,s]):type==='mission'?state.missions.filter(m=>m.status==='scheduled').map(m=>[m.id,m.id.slice(0,8)+' · '+m.units+' unités']):state.orders.filter(o=>o.status===type).map(o=>[o.id,o.customer+' · '+o.quantity+' '+o.sku]);for(const [v,t] of opts){const o=elem('option',t);o.value=v;control.append(o);}control.required=true;}control.name=name;l.append(control);$('fields').append(l);}}
for(const name of Object.keys(modules)){const b=elem('button',name);b.onclick=()=>{current=name;$('notice').textContent='';render();};$('nav').append(b);}
$('action').onchange=renderFields;
$('command').onsubmit=async e=>{e.preventDefault();const action=$('action').value,input={};for(const [k,v] of new FormData(e.target)){input[k]=['quantity','capacity'].includes(k)?Number(v):k==='manualConfirmed'?v==='true':v;}const button=e.target.querySelector('button');button.disabled=true;try{const r=await fetch('/api/command',{method:'POST',headers:{'Content-Type':'application/json','X-Demo-Token':token},body:JSON.stringify({action,input,key:crypto.randomUUID()})});const j=await r.json();if(!r.ok)throw Error(j.error);state=j.state;render();$('notice').className='';$('notice').textContent='Opération enregistrée.';}catch(err){$('notice').className='error';$('notice').textContent='Opération refusée : '+err.message;}finally{button.disabled=false;}};
try{const r=await fetch('/api/state');if(!r.ok)throw Error('API indisponible');({state,token,principal}=await r.json());render();}catch(e){$('description').textContent='Impossible de charger la démonstration.';}
