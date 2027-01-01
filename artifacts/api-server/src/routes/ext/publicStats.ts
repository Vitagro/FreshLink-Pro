import { Router } from "express";
import { SB_URL, SB_SERVICE_KEY, sbServiceHeaders } from "../../lib/ext/supabaseEnv.js";
import { daysBefore, deliveryStats, type RecordRow } from "../../lib/ext/deliveryStats.js";

const router = Router();
const filters = "and=(or(payload->>isSimulation.is.null,payload->>isSimulation.neq.true),or(payload->>annuleeOrigine.is.null,payload->>annuleeOrigine.neq.true))";
async function read(path:string){
 const response=await fetch(SB_URL+"/rest/v1/"+path,{headers:sbServiceHeaders(),signal:AbortSignal.timeout(6000)});
 if(!response.ok)throw new Error("ERP read failed");
 return await response.json() as RecordRow[];
}
async function pages(table:string,start:string,end:string,extra:string){
 const select="id,date:payload->>date,clientId:payload->>clientId,statut:payload->>statut,lignes:payload->lignes";
 const query=table+"?select="+select+extra+"&"+filters+"&payload->>date=gte."+start+"&payload->>date=lte."+end+"&order=id.asc";
 const rows:RecordRow[]=[];
 for(let page=0;page<100;page++){
   const part=await read(query+"&limit=500&offset="+rows.length);
   rows.push(...part);
   if(part.length<500)return rows;
 }
 throw new Error("Incomplete period");
}
router.get("/",async (_req,res)=>{
 res.set("Cache-Control","no-store");
 try{
   if(!SB_SERVICE_KEY)throw new Error();
   const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Africa/Casablanca"}).format(new Date());
   const start=daysBefore(today,29);
   const [orders,slips]=await Promise.all([
     pages("fl_commandes",start,today,"&payload->>statut=in.(livre,refuse,retour)"),
     pages("fl_bons_livraison",start,today,",commandeId:payload->>commandeId,statutLivraison:payload->>statutLivraison&payload->>statutLivraison=eq.livre")
   ]);
   const stats=deliveryStats(orders,slips,today);
   if(!stats.lastDelivery){
     const latest=await read("fl_commandes?select=date:payload->>date&"+filters+"&payload->>statut=eq.livre&payload->>date=lte."+today+"&order=payload->>date.desc.nullslast&limit=1");
     const date=latest[0]?.date;
     if(date&&/^\d{4}-\d{2}-\d{2}$/.test(date))stats.lastDelivery=date;
   }
   res.json({ok:true,version:2,...stats,generatedAt:new Date().toISOString()});
 }catch{
   res.status(502).json({ok:false,error:"Indicateurs indisponibles"});
 }
});
export default router;
