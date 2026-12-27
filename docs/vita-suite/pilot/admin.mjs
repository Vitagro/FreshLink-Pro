// Local operator CLI. Password comes from a short-lived environment variable; never logged.
import {openPilot} from './store.mjs';
process.umask(0o077);
const [login,tenantId,siteId,role]=process.argv.slice(2);
if(!process.env.VITA_DB_PATH||!process.env.VITA_USER_PASSWORD)throw Error('VITA_DB_PATH and VITA_USER_PASSWORD are required');
const store=openPilot(process.env.VITA_DB_PATH);
try{const userId=store.createUser({login,tenantId,siteId,role,password:process.env.VITA_USER_PASSWORD});console.log('Created user ID:',userId);}finally{store.close();}
