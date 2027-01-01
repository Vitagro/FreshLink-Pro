import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createDemo} from './engine.mjs';
const scope={tenantId:'synthetic',siteId:'casablanca-demo'};
const manager={...scope,role:'manager'};
export function makeServer(){
 const app=createDemo(scope);
 app.execute(manager,'receive',{sku:'POMME-01',lot:'DEMO-A',location:'A-01',quantity:120},'seed-1');
 app.execute(manager,'receive',{sku:'ORANGE-02',lot:'DEMO-B',location:'B-02',quantity:85},'seed-2');
 const token=randomUUID();
 const html=readFile(new URL('./index.html',import.meta.url),'utf8');
 const assets=new Map([['/app.mjs',['app.mjs','text/javascript; charset=utf-8']],['/style.css',['style.css','text/css; charset=utf-8']]]);
 return createServer(async(req,res)=>{
   res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
   res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');
   const json=(code,x)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(x));};
   const path=req.url;
   try{
    // Local-only demo, not a public authentication system. Reject non-loopback host headers.
    if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host||''))return json(403,{error:'LOCAL_ONLY'});
    if(req.method==='GET'&&path==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(await html);}
    if(req.method==='GET'&&assets.has(path)){const [file,type]=assets.get(path);res.writeHead(200,{'Content-Type':type});return res.end(await readFile(new URL(file,import.meta.url)));}
    if(req.method==='GET'&&path==='/api/state')return json(200,{state:app.view(manager),token});
    if(req.method==='POST'&&path==='/api/command'){
     if(req.headers['x-demo-token']!==token||req.headers.origin!=='http://'+req.headers.host||!req.headers['content-type']?.startsWith('application/json'))return json(403,{error:'FORBIDDEN'});
     let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>16384)return json(413,{error:'PAYLOAD_TOO_LARGE'});}
     const {action,input,key}=JSON.parse(raw);const result=app.execute(manager,action,input,key);return json(200,{result,state:app.view(manager)});
    }
    return json(404,{error:'NOT_FOUND'});
   }catch(e){return json(400,{error:/^[A-Z_]+$/.test(e.message)?e.message:'INVALID_REQUEST'});}
 });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 const port=Number(process.env.PORT||4173);makeServer().listen(port,'127.0.0.1',()=>console.log('Local synthetic demo: http://127.0.0.1:'+port));
}
