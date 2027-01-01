type Line = {unite?:string; quantite?:number|string; qteLivree?:number|string};
export type RecordRow = {
 id:string; date:string; statut:string; clientId:string; commandeId?:string;
 lignes?:Line[]; isSimulation?:string; annuleeOrigine?:string; statutLivraison?:string;
};
export function daysBefore(day:string,n:number){
 return new Date(Date.parse(day+'T00:00:00Z')-86400000*n).toISOString().slice(0,10);
}
export function deliveryStats(rows:RecordRow[], slips:RecordRow[], today:string){
 const start=daysBefore(today,29);
 const valid=(r:RecordRow)=>r.date>=start && r.date<=today &&
   String(r.isSimulation)!=='true' && String(r.annuleeOrigine)!=='true';
 const confirmed=new Map<string,RecordRow[]>();
 for(const b of slips){
   if(!valid(b)||!b.commandeId||b.statutLivraison!=='livre')continue;
   const group=confirmed.get(b.commandeId)??[];
   group.push(b);
   confirmed.set(b.commandeId,group);
 }
 const clients=new Set<string>(), days=new Set<string>();
 let kg=0, delivered=0, closed=0, incomplete=false;
 for(const order of new Map(rows.map(r=>[r.id,r] as const)).values()){
   if(!valid(order)||!['livre','retour','refuse'].includes(order.statut))continue;
   closed++;
   if(order.statut!=='livre')continue;
   delivered++;
   if(order.clientId)clients.add(order.clientId);else incomplete=true;
   days.add(order.date);
   // A reissued slip must never count twice. Prefer the matching delivery.
   const matches=(confirmed.get(order.id)??[]).filter(b=>b.clientId===order.clientId);
   const sameDay=matches.filter(b=>b.date===order.date);
   const slip=sameDay.length===1?sameDay[0]:matches.length===1?matches[0]:undefined;
   const lines=slip?.lignes?.length?slip.lignes:order.lignes;
   if(!Array.isArray(lines)||!lines.length){incomplete=true;continue}
   for(const l of lines){
     if(String(l.unite).trim().toLowerCase()!=='kg')continue;
     const raw=l.qteLivree??l.quantite;
     const value=Number(String(raw).replace(',','.'));
     if(!Number.isFinite(value)||value<0||String(raw).trim()===''){incomplete=true;continue}
     kg+=value;
   }
 }
 const lastDelivery=[...days].sort().pop()??null;
 const stale=!lastDelivery||lastDelivery<daysBefore(today,2);
 const tonnes=(n:number)=>Math.round(n)/1000+' t';
 return {period:{start,end:today},lastDelivery,stale,incomplete,
   fresh:!stale&&!incomplete&&delivered>0?{
     daily:tonnes(kg/days.size),monthly:tonnes(kg),clients:String(clients.size),
     otif:Math.round(1000*delivered/closed)/10+'%'
   }:null};
}
