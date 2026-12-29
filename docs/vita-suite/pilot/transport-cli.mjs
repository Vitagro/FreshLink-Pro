import {readFileSync} from 'node:fs';
import {openPilot} from './store.mjs';
import {makeInbox,relayOnce} from './transport.mjs';

// Local synthetic pilot only. Keep database and config paths outside Git.
process.umask(0o077);
const required=name=>{const value=process.env[name];if(!value)throw Error(name+' required');return value;};
const mode=process.argv[2];
if(mode==='inbox'){
  const port=Number(required('VITA_INBOX_PORT'));
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid port');
  const inbox=makeInbox({filename:required('VITA_INBOX_DB'),tenantId:required('VITA_TENANT'),
    siteId:required('VITA_SITE'),destination:required('VITA_DESTINATION'),secret:required('VITA_RECEIVER_SECRET')});
  inbox.server.listen(port,'127.0.0.1',()=>console.log('Synthetic inbox listening on loopback port '+port));
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await inbox.close();process.exitCode=0;});
}else if(mode==='drain'){
  const destinations=JSON.parse(readFileSync(required('VITA_DESTINATIONS_FILE'),'utf8'));
  const db=openPilot(required('VITA_DB_PATH'));
  let token;
  try {
    token=db.login(required('VITA_USER_LOGIN'),required('VITA_USER_PASSWORD'));
    delete process.env.VITA_USER_PASSWORD;
    for(let i=0;i<1000;i++){
      const result=await relayOnce(db,token,destinations);
      if(!result)break;
      console.log(JSON.stringify(result));
    }
  }finally{if(token)db.logout(token);db.close();}
}else throw Error('Usage: node transport-cli.mjs inbox|drain');
