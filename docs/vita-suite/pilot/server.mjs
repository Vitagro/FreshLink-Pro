import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {openPilot} from './store.mjs';
const csrf = token => createHash('sha256').update('vita-csrf:'+token).digest('hex');
const loginPage='<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Vita Suite — Connexion</title><link rel="stylesheet" href="/style.css"></head><body class="login"><main><article><h1>Vita Supply Chain Suite</h1><p>Préproduction locale · Données synthétiques uniquement</p><form method="post" action="/login"><label>Identifiant<input name="login" autocomplete="username" required></label><label>Mot de passe<input type="password" name="password" autocomplete="current-password" required></label><button>Connexion</button></form></article></main></body></html>';
const assets=new Map([['/app.mjs',['app.mjs','text/javascript; charset=utf-8']],['/style.css',['style.css','text/css; charset=utf-8']]]);
const readDemo=f=>readFile(new URL('../demo/'+f,import.meta.url),'utf8');
export function makePilotServer(store){
 return createServer(async(req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');
  const json=(code,x)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(x));};
  const html=(code,x)=>{res.writeHead(code,{'Content-Type':'text/html; charset=utf-8'});res.end(x);};
  const redirect=()=>{res.writeHead(303,{Location:'/'});res.end();};
  const path=req.url;
  const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('vita_session='))?.slice('vita_session='.length);
  const readBody=async()=>{let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>16384)throw Error('PAYLOAD_TOO_LARGE');}return raw;};
  try{
   if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host||''))return json(403,{error:'LOCAL_ONLY'});
   if(req.method==='POST'&&req.headers.origin!=='http://'+req.headers.host)return json(403,{error:'FORBIDDEN'});
   if(req.method==='GET'&&assets.has(path)){const [f,type]=assets.get(path);let body=await readDemo(f);if(f==='style.css')body+='\nbody.login{display:block;max-width:500px;margin:12vh auto;padding:16px}';res.writeHead(200,{'Content-Type':type});return res.end(body);}
   if(req.method==='POST'&&path==='/login'){
    if(!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))return json(415,{error:'INVALID_CONTENT_TYPE'});
    const form=new URLSearchParams(await readBody());const session=store.login(form.get('login'),form.get('password'));
    // Loopback HTTP only. Secure cookies + HTTPS are mandatory before internet exposure.
    res.setHeader('Set-Cookie','vita_session='+session+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800');return redirect();
   }
   if(req.method==='POST'&&path==='/logout'){store.logout(token);res.setHeader('Set-Cookie','vita_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return redirect();}
   if(req.method==='GET'&&path==='/'){
    try{store.session(token);}catch{return html(200,loginPage);}
    const page=(await readDemo('index.html')).replace('Casablanca · Entrepôt démo','Site autorisé · Pilote local').replace('Environnement isolé','<form method="post" action="/logout"><button>Déconnexion</button></form>Environnement isolé');
    return html(200,page);
   }
   const principal=store.session(token);
   if(req.method==='GET'&&path==='/api/state')return json(200,{state:store.view(token),token:csrf(token),principal});
   if(req.method==='GET'&&path==='/api/outbox')return json(200,{events:store.events(token)});
   if(req.method==='GET'&&path==='/api/deliveries')return json(200,{deliveries:store.deliveryStatus(token)});
   if(req.method==='POST'&&path==='/api/command'){
    if(req.headers['x-demo-token']!==csrf(token)||!req.headers['content-type']?.startsWith('application/json'))return json(403,{error:'FORBIDDEN'});
    const {action,input,key}=JSON.parse(await readBody());const result=store.execute(token,action,input,key);return json(200,{result,state:store.view(token)});
   }
   return json(404,{error:'NOT_FOUND'});
  }catch(e){const code=/^[A-Z_]+$/.test(e.message)?e.message:'INVALID_REQUEST';return json(code==='UNAUTHENTICATED'||code==='INVALID_CREDENTIALS'?401:code==='FORBIDDEN'?403:code==='TRY_LATER'?429:400,{error:code});}
 });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 process.umask(0o077);
 if(!process.env.VITA_DB_PATH)throw Error('VITA_DB_PATH required');
 const store=openPilot(process.env.VITA_DB_PATH);
 const port=Number(process.env.PORT||4174);makePilotServer(store).listen(port,'127.0.0.1',()=>console.log('Vita pilot: http://127.0.0.1:'+port));
}
