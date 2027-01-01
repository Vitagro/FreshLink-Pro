<?php
declare(strict_types=1);
/**
 * Vita Operations: shared-hosting operational edition; separate from Go services.
 * Requires PHP 8.1+ and PDO_SQLITE. Never connects to FreshLink production.
 */
date_default_timezone_set('UTC');
const RELEASE='2027.01.01-ops.2';
const SETUP_HASH='__SETUP_HASH__';
function e(mixed $v):string{return htmlspecialchars((string)$v, ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');}
function keygen():string{return bin2hex(random_bytes(16));}
function db():PDO{
    $dir=dirname(__DIR__,2).'/.vita-operations';
    if(defined('VITA_DB_DIR'))$dir=VITA_DB_DIR;
    if(!is_dir($dir) && !mkdir($dir,0700,true) && !is_dir($dir))throw new RuntimeException('Espace de données inaccessible');
    $real=realpath($dir);$public=realpath(dirname(__DIR__));
    if(!$real || ($public && str_starts_with($real.'/', $public.'/')))throw new RuntimeException('Données hors racine web obligatoires');
    $d=new PDO('sqlite:'.$real.'/operations.sqlite',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
    $d->exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=8000; PRAGMA journal_mode=WAL');
    @chmod($real.'/operations.sqlite',0600);
    $version=(int)$d->query('PRAGMA user_version')->fetchColumn();if($version>2)throw new RuntimeException('Version de base plus récente');
    if($version<2){$d->exec('BEGIN IMMEDIATE');try{if((int)$d->query('PRAGMA user_version')->fetchColumn()<2){
    $d->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN('admin','operator','viewer')),active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)));
CREATE TABLE IF NOT EXISTS login_attempts(ip TEXT PRIMARY KEY,failures INTEGER NOT NULL,until_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sites(id INTEGER PRIMARY KEY,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,profile TEXT NOT NULL CHECK(profile IN('dry','fresh')));
CREATE TABLE IF NOT EXISTS locations(id INTEGER PRIMARY KEY,site INTEGER NOT NULL REFERENCES sites(id),code TEXT NOT NULL,zone TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN('storage','receiving','dock','crossdock')),UNIQUE(site,code));
CREATE TABLE IF NOT EXISTS skus(id INTEGER PRIMARY KEY,code TEXT UNIQUE NOT NULL,name TEXT NOT NULL,uom TEXT NOT NULL CHECK(uom IN('unit','case','pallet')),strategy TEXT NOT NULL CHECK(strategy IN('FEFO','FIFO','LIFO')));
CREATE TABLE IF NOT EXISTS stock(id INTEGER PRIMARY KEY,site INTEGER NOT NULL REFERENCES sites(id),location INTEGER NOT NULL REFERENCES locations(id),sku INTEGER NOT NULL REFERENCES skus(id),lot TEXT NOT NULL,expiry TEXT NOT NULL DEFAULT '',lpn TEXT NOT NULL UNIQUE,received TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,qty INTEGER NOT NULL CHECK(qty>=0),reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved>=0),blocked INTEGER NOT NULL DEFAULT 0 CHECK(blocked>=0),CHECK(reserved+blocked<=qty));
CREATE TRIGGER IF NOT EXISTS stock_site_insert BEFORE INSERT ON stock WHEN (SELECT site FROM locations WHERE id=NEW.location)<>NEW.site BEGIN SELECT RAISE(ABORT,'location site mismatch');END;
CREATE TRIGGER IF NOT EXISTS stock_site_update BEFORE UPDATE ON stock WHEN (SELECT site FROM locations WHERE id=NEW.location)<>NEW.site BEGIN SELECT RAISE(ABORT,'location site mismatch');END;
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,ref TEXT UNIQUE NOT NULL,site INTEGER NOT NULL REFERENCES sites(id),customer TEXT NOT NULL,sku INTEGER NOT NULL REFERENCES skus(id),qty INTEGER NOT NULL CHECK(qty>0),priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 3),cutoff TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','allocated','picking','picked','shipped','short')),created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS order_lines(order_id INTEGER NOT NULL REFERENCES orders(id),sku INTEGER NOT NULL REFERENCES skus(id),qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 100000000),PRIMARY KEY(order_id,sku));
INSERT OR IGNORE INTO order_lines(order_id,sku,qty) SELECT id,sku,qty FROM orders WHERE NOT EXISTS(SELECT 1 FROM order_lines WHERE order_id=orders.id);
CREATE TRIGGER IF NOT EXISTS order_first_line AFTER INSERT ON orders BEGIN INSERT INTO order_lines(order_id,sku,qty) VALUES(NEW.id,NEW.sku,NEW.qty);END;
CREATE TABLE IF NOT EXISTS erp_receipts(site INTEGER NOT NULL REFERENCES sites(id),request_id TEXT NOT NULL,body_hash TEXT NOT NULL,order_id INTEGER NOT NULL REFERENCES orders(id),created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(site,request_id));
CREATE TABLE IF NOT EXISTS docks(id INTEGER PRIMARY KEY,site INTEGER NOT NULL REFERENCES sites(id),location INTEGER NOT NULL UNIQUE REFERENCES locations(id),enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1)));
CREATE TABLE IF NOT EXISTS dock_bookings(id INTEGER PRIMARY KEY,site INTEGER NOT NULL REFERENCES sites(id),dock INTEGER NOT NULL REFERENCES docks(id),direction TEXT NOT NULL CHECK(direction IN('inbound','outbound')),reference TEXT NOT NULL,order_id INTEGER REFERENCES orders(id),starts TEXT NOT NULL,ends TEXT NOT NULL CHECK(ends>starts),state TEXT NOT NULL DEFAULT 'planned' CHECK(state IN('planned','arrived','closed','cancelled')),created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,CHECK((direction='inbound' AND order_id IS NULL) OR (direction='outbound' AND order_id IS NOT NULL)));
CREATE UNIQUE INDEX IF NOT EXISTS active_outbound_dock ON dock_bookings(order_id) WHERE direction='outbound' AND state IN('planned','arrived');
CREATE INDEX IF NOT EXISTS dock_schedule ON dock_bookings(dock,starts,ends,state);
CREATE TABLE IF NOT EXISTS vehicles(id INTEGER PRIMARY KEY,registration TEXT NOT NULL UNIQUE,capacity_kg INTEGER NOT NULL CHECK(capacity_kg>0));
CREATE TABLE IF NOT EXISTS trips(id INTEGER PRIMARY KEY,site INTEGER NOT NULL REFERENCES sites(id),vehicle INTEGER NOT NULL REFERENCES vehicles(id),ref TEXT NOT NULL UNIQUE,driver TEXT NOT NULL,destination TEXT NOT NULL,planned TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'planned' CHECK(state IN('planned','departed','delivered','cancelled')));
CREATE UNIQUE INDEX IF NOT EXISTS active_vehicle_trip ON trips(vehicle) WHERE state='departed';
CREATE TABLE IF NOT EXISTS trip_orders(trip_id INTEGER NOT NULL REFERENCES trips(id),order_id INTEGER NOT NULL REFERENCES orders(id),weight_kg INTEGER NOT NULL CHECK(weight_kg>0),PRIMARY KEY(trip_id,order_id),UNIQUE(order_id));
CREATE TABLE IF NOT EXISTS waves(id INTEGER PRIMARY KEY,site INTEGER NOT NULL REFERENCES sites(id),created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY,order_id INTEGER NOT NULL REFERENCES orders(id),wave INTEGER NOT NULL REFERENCES waves(id),stock_id INTEGER NOT NULL REFERENCES stock(id),qty INTEGER NOT NULL CHECK(qty>0),operator TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'ready' CHECK(status IN('ready','in_progress','done','cancelled')),created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS equipment(id INTEGER PRIMARY KEY,site INTEGER NOT NULL REFERENCES sites(id),code TEXT NOT NULL,kind TEXT NOT NULL,source TEXT NOT NULL,target TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'ready' CHECK(state IN('ready','jam','offline','busy')),UNIQUE(site,code),CHECK(source<>target));
CREATE TABLE IF NOT EXISTS commands(id INTEGER PRIMARY KEY,site INTEGER NOT NULL REFERENCES sites(id),lpn TEXT NOT NULL,source TEXT NOT NULL,target TEXT NOT NULL,node TEXT NOT NULL,equipment INTEGER REFERENCES equipment(id),status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN('queued','sent','done','blocked','dead')),attempts INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS wcs_dispatches(id INTEGER PRIMARY KEY,command_id INTEGER NOT NULL REFERENCES commands(id),equipment INTEGER NOT NULL REFERENCES equipment(id),token TEXT NOT NULL UNIQUE,sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,status TEXT NOT NULL DEFAULT 'sent' CHECK(status IN('sent','ack','nack','timeout','interrupted')));
CREATE UNIQUE INDEX IF NOT EXISTS wcs_one_pending ON wcs_dispatches(command_id) WHERE status='sent';
CREATE UNIQUE INDEX IF NOT EXISTS wcs_one_equipment ON wcs_dispatches(equipment) WHERE status='sent';
INSERT OR IGNORE INTO wcs_dispatches(command_id,equipment,token) SELECT id,equipment,lower(hex(randomblob(16))) FROM commands c WHERE status='sent' AND equipment IS NOT NULL AND NOT EXISTS(SELECT 1 FROM wcs_dispatches x WHERE x.command_id=c.id AND x.status='sent');
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY,ts TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,actor INTEGER NOT NULL REFERENCES users(id),site INTEGER REFERENCES sites(id),stock_id INTEGER REFERENCES stock(id),kind TEXT NOT NULL,qty INTEGER NOT NULL,detail TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT,'immutable ledger');END;
CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT,'immutable ledger');END;
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,ts TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,actor INTEGER NOT NULL REFERENCES users(id),type TEXT NOT NULL,entity TEXT NOT NULL,detail TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'immutable events');END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'immutable events');END;
CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,actor INTEGER NOT NULL,ts TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS stock_alloc ON stock(site,sku,expiry,received);
CREATE INDEX IF NOT EXISTS order_queue ON orders(site,status,priority,cutoff);
CREATE INDEX IF NOT EXISTS task_queue ON tasks(status,wave);
CREATE INDEX IF NOT EXISTS command_queue ON commands(site,status);
SQL);
    $d->exec('PRAGMA user_version=2');}$d->exec('COMMIT');}catch(Throwable $x){$d->exec('ROLLBACK');throw $x;}}
    return $d;
}
function q(PDO $d,string $sql,array $args=[]):PDOStatement{$s=$d->prepare($sql);foreach(array_values($args) as $i=>$v){$type=is_int($v)?PDO::PARAM_INT:($v===null?PDO::PARAM_NULL:(is_bool($v)?PDO::PARAM_BOOL:PDO::PARAM_STR));$s->bindValue($i+1,$v,$type);}$s->execute();return $s;}
function one(PDO $d,string $sql,array $args=[]):array{$r=q($d,$sql,$args)->fetch();if(!$r)throw new DomainException('Enregistrement introuvable');return $r;}
function tx(PDO $d,callable $f):mixed{$d->exec('BEGIN IMMEDIATE');try{$r=$f();$d->exec('COMMIT');return $r;}catch(Throwable $x){$d->exec('ROLLBACK');throw $x;}}
function val(string $k,int $max=120):string{$s=trim((string)($_POST[$k]??''));if($s===''||strlen($s)>$max)throw new DomainException('Champ invalide : '.$k);return $s;}
function opt(string $k,int $max=120):string{$s=trim((string)($_POST[$k]??''));if(strlen($s)>$max)throw new DomainException('Champ trop long : '.$k);return $s;}
function number(string $k,int $min=1,int $max=100000000):int{$n=filter_var($_POST[$k]??null,FILTER_VALIDATE_INT);if($n===false||$n<$min||$n>$max)throw new DomainException('Nombre invalide : '.$k);return $n;}
function choice(string $k,array $choices):string{$s=val($k);if(!in_array($s,$choices,true))throw new DomainException('Choix invalide : '.$k);return $s;}
function datevalue(string $k,bool $optional=false):string{$s=opt($k,25);if($optional&&$s==='')return '';if(!preg_match('/^\d{4}-\d{2}-\d{2}$/D',$s)||!checkdate((int)substr($s,5,2),(int)substr($s,8,2),(int)substr($s,0,4)))throw new DomainException('Date invalide');return $s;}
function audit(PDO $d,int $u,string $type,string $entity,string $detail):void{q($d,'INSERT INTO events(actor,type,entity,detail) VALUES(?,?,?,?)',[$u,$type,$entity,$detail]);}
function ledger(PDO $d,int $u,array $s,string $kind,int $qty,string $detail):void{q($d,'INSERT INTO ledger(actor,site,stock_id,kind,qty,detail) VALUES(?,?,?,?,?,?)',[$u,$s['site'],$s['id'],$kind,$qty,$detail]);}
function datetimevalue(string $s): string {
    $t=DateTimeImmutable::createFromFormat('!Y-m-d\TH:i',$s);
    if(!$t||$t->format('Y-m-d\TH:i')!==$s)throw new DomainException('Date/heure UTC invalide (AAAA-MM-JJTHH:MM)');
    return $t->format('Y-m-d H:i:s');
}
function cleanstr(mixed $v,int $max):string {
    if(!is_string($v))throw new DomainException('Champ texte invalide');
    $s=trim($v);if($s===''||strlen($s)>$max)throw new DomainException('Champ texte vide ou trop long');return $s;
}
function positive_int(mixed $v,int $max=100000000):int {
    if(!is_int($v)&&!is_string($v))throw new DomainException('Quantité invalide');
    $n=filter_var($v,FILTER_VALIDATE_INT);if($n===false||$n<1||$n>$max)throw new DomainException('Quantité invalide');return $n;
}
// All callers must execute in a BEGIN IMMEDIATE transaction.
function create_order(PDO $d,int $uid,int $site,string $ref,string $customer,int $priority,string $cutoff,array $lines):int {
    if(count($lines)<1||count($lines)>200||$priority<1||$priority>3)throw new DomainException('1 à 200 articles et priorité 1–3 requis');
    $ref=strtoupper(cleanstr($ref,50));$customer=cleanstr($customer,120);$cutoff=datetimevalue($cutoff);
    one($d,'SELECT id FROM sites WHERE id=?',[$site]);
    $normalized=[];
    foreach($lines as $line){
        if(!is_array($line)||!isset($line['sku'],$line['qty']))throw new DomainException('Ligne invalide');
        $sku=positive_int($line['sku']);$qty=positive_int($line['qty']);
        if(isset($normalized[$sku]))throw new DomainException('SKU en double : regrouper les quantités');
        one($d,'SELECT id FROM skus WHERE id=?',[$sku]);$normalized[$sku]=$qty;
    }
    $first=array_key_first($normalized);
    q($d,'INSERT INTO orders(ref,site,customer,sku,qty,priority,cutoff) VALUES(?,?,?,?,?,?,?)',[$ref,$site,$customer,$first,$normalized[$first],$priority,$cutoff]);
    $id=(int)$d->lastInsertId();
    foreach($normalized as $sku=>$qty)q($d,'INSERT INTO order_lines(order_id,sku,qty) VALUES(?,?,?) ON CONFLICT(order_id,sku) DO UPDATE SET qty=excluded.qty',[$id,$sku,$qty]);
    audit($d,$uid,'order.created',$ref,count($normalized).' article(s)');return $id;
}
function order_lines_from_text(PDO $d,string $text):array{
    $lines=[];foreach(preg_split('/\r\n|\r|\n/',$text) as $raw){
        if(trim($raw)==='')continue;$parts=explode(';',$raw);if(count($parts)!==2)throw new DomainException('Format de ligne : SKU;quantité');
        $s=one($d,'SELECT id FROM skus WHERE code=?',[strtoupper(cleanstr($parts[0],40))]);
        $lines[]=['sku'=>(int)$s['id'],'qty'=>positive_int(trim($parts[1]))];
    }return $lines;
}
function remaining_lines(PDO $d,int $order):array{
    $all=q($d,"SELECT ol.sku,ol.qty,k.strategy,COALESCE((SELECT SUM(t.qty) FROM tasks t JOIN stock b ON b.id=t.stock_id WHERE t.order_id=ol.order_id AND b.sku=ol.sku AND t.status='done'),0) AS picked FROM order_lines ol JOIN skus k ON k.id=ol.sku WHERE ol.order_id=? ORDER BY ol.sku",[$order])->fetchAll();
    return $all;
}
function alloc(PDO $d,int $uid,int $site,int $limit):array{
    one($d,'SELECT id FROM sites WHERE id=?',[$site]);
    q($d,'INSERT INTO waves(site) VALUES(?)',[$site]);$wave=(int)$d->lastInsertId();$allocated=0;$short=0;
    $orders=q($d,"SELECT o.* FROM orders o WHERE o.site=? AND o.status IN('open','short') ORDER BY CASE WHEN o.cutoff<=datetime('now') THEN 0 ELSE 1 END,priority DESC,cutoff,id LIMIT ?",[$site,$limit])->fetchAll();
    foreach($orders as $o){
        if(q($d,"SELECT id FROM tasks WHERE order_id=? AND status IN('ready','in_progress')",[$o['id']])->fetch())throw new RuntimeException('Invariant: missions ouvertes pour commande non allouée');
        $plan=[];$missing=[];$lines=remaining_lines($d,(int)$o['id']);if(!$lines)throw new RuntimeException('Invariant: commande sans ligne');
        foreach($lines as $line){
            $remaining=(int)$line['qty']-(int)$line['picked'];
            if($remaining<0)throw new RuntimeException('Invariant: prélèvement supérieur à la demande');
            if(!$remaining)continue;
            $sort=match($line['strategy']){'FEFO'=>"CASE WHEN expiry='' THEN 1 ELSE 0 END,expiry,received,id",'LIFO'=>'received DESC,id DESC',default=>'received,id'};
            $stocks=q($d,"SELECT * FROM stock WHERE site=? AND sku=? AND qty-reserved-blocked>0 AND (expiry='' OR expiry>=date('now')) ORDER BY ".$sort,[$site,$line['sku']])->fetchAll();
            foreach($stocks as $s){$n=min($remaining,(int)$s['qty']-(int)$s['reserved']-(int)$s['blocked']);if($n<1)continue;$plan[]=[$s,$n];$remaining-=$n;if(!$remaining)break;}
            if($remaining)$missing[]='SKU '.$line['sku'].' : '.$remaining;
        }
        // No write for any line until every line can be covered.
        if($missing){q($d,"UPDATE orders SET status='short' WHERE id=?",[$o['id']]);audit($d,$uid,'stock.short',$o['ref'],implode('; ',$missing));$short++;continue;}
        foreach($plan as [$s,$n]){
            $updated=q($d,'UPDATE stock SET reserved=reserved+? WHERE id=? AND qty-reserved-blocked>=?',[$n,$s['id'],$n])->rowCount();if($updated!==1)throw new RuntimeException('Stock simultanément modifié');
            q($d,'INSERT INTO tasks(order_id,wave,stock_id,qty) VALUES(?,?,?,?)',[$o['id'],$wave,$s['id'],$n]);ledger($d,$uid,$s,'reserve',$n,'Ordre '.$o['ref']);
        }
        q($d,"UPDATE orders SET status=? WHERE id=?",[$plan?'allocated':'picked',$o['id']]);audit($d,$uid,'order.allocated',$o['ref'],'Vague '.$wave);$allocated++;
    }
    if(!q($d,'SELECT id FROM tasks WHERE wave=?',[$wave])->fetch())q($d,'DELETE FROM waves WHERE id=?',[$wave]);
    return [$allocated,$short];
}
function route(PDO $d,int $site,string $from,string $target,bool $includeBusy=false):?array{
    if($from===$target)return [];
    $edges=q($d,"SELECT * FROM equipment WHERE site=? AND ".($includeBusy?"state IN('ready','busy')":"state='ready'")." ORDER BY code,id",[$site])->fetchAll();
    $queue=[[$from,[]]];$seen=[$from=>true];for($i=0;$i<count($queue);$i++){[$n,$path]=$queue[$i];foreach($edges as $edge){if($edge['source']!==$n||isset($seen[$edge['target']]))continue;$p=[...$path,$edge];if($edge['target']===$target)return $p;$seen[$edge['target']]=true;$queue[]=[$edge['target'],$p];}}return null;
}
function dispatch(PDO $d,int $uid,int $site):array{
    $sent=0;$blocked=0;$dead=0;
    foreach(q($d,"SELECT x.*,c.attempts,c.lpn FROM wcs_dispatches x JOIN commands c ON c.id=x.command_id WHERE c.site=? AND x.status='sent' AND c.status='sent' AND x.sent_at<=datetime('now','-60 seconds')",[$site])->fetchAll() as $x){
        $n=(int)$x['attempts']+1;q($d,"UPDATE wcs_dispatches SET status='timeout' WHERE id=?",[$x['id']]);q($d,"UPDATE commands SET status=?,equipment=NULL,attempts=? WHERE id=?",[$n>=5?'dead':'queued',$n,$x['command_id']]);q($d,"UPDATE equipment SET state='ready' WHERE id=? AND state='busy'",[$x['equipment']]);audit($d,$uid,'wcs.timeout',$x['lpn'],'Tentative expirée '.$x['id']);
        if($n>=5)$dead++;
    }
    $commands=q($d,"SELECT * FROM commands WHERE site=? AND status IN('queued','blocked') ORDER BY id LIMIT 100",[$site])->fetchAll();
    foreach($commands as $c){
       $p=route($d,$site,$c['node'],$c['target']);
       if($p===[]){q($d,"UPDATE commands SET status='done',equipment=NULL WHERE id=?",[$c['id']]);continue;}
       if($p===null){if(route($d,$site,$c['node'],$c['target'],true)!==null){q($d,"UPDATE commands SET status='blocked' WHERE id=?",[$c['id']]);$blocked++;continue;}$n=(int)$c['attempts']+1;$state=$n>=5?'dead':'blocked';q($d,'UPDATE commands SET attempts=?,status=? WHERE id=?',[$n,$state,$c['id']]);$state==='dead'?$dead++:$blocked++;audit($d,$uid,'wcs.'.$state,$c['lpn'],'Aucune route depuis '.$c['node']);continue;}
       $edge=$p[0];q($d,"UPDATE equipment SET state='busy' WHERE id=? AND state='ready'",[$edge['id']]);q($d,"UPDATE commands SET status='sent',equipment=? WHERE id=?",[$edge['id'],$c['id']]);q($d,'INSERT INTO wcs_dispatches(command_id,equipment,token) VALUES(?,?,?)',[$c['id'],$edge['id'],keygen()]);audit($d,$uid,'wcs.sent',$c['lpn'],$edge['code']);$sent++;
    }
    return [$sent,$blocked,$dead];
}
function action(PDO $d,array $u,string $act):string{
    if($u['role']==='viewer')throw new DomainException('Accès lecture seule');
    $uid=(int)$u['id'];
    if(in_array($act,['site','location','sku','equipment','user','dock','vehicle'],true)&&$u['role']!=='admin')throw new DomainException('Droits administrateur requis');
    return tx($d,function()use($d,$uid,$act){
        $rid=val('request',64);if(!preg_match('/^[a-f0-9]{32}$/D',$rid))throw new DomainException('Identifiant de requête invalide');
        if(q($d,'SELECT id FROM requests WHERE id=?',[$rid])->fetch())return 'Opération déjà traitée (idempotente).';
        q($d,'INSERT INTO requests(id,actor) VALUES(?,?)',[$rid,$uid]);
        switch($act){
        case 'site':$code=strtoupper(val('code',30));q($d,'INSERT INTO sites(code,name,profile) VALUES(?,?,?)',[$code,val('name'),choice('profile',['dry','fresh'])]);break;
        case 'location':$site=number('site');q($d,'INSERT INTO locations(site,code,zone,kind) VALUES(?,?,?,?)',[$site,strtoupper(val('code',30)),val('zone',40),choice('kind',['storage','receiving','dock','crossdock'])]);break;
        case 'sku':q($d,'INSERT INTO skus(code,name,uom,strategy) VALUES(?,?,?,?)',[strtoupper(val('code',40)),val('name'),choice('uom',['unit','case','pallet']),choice('strategy',['FIFO','FEFO','LIFO'])]);break;
        case 'receive':$site=number('site');$loc=number('location');$sku=number('sku');$s=one($d,'SELECT * FROM sites WHERE id=?',[$site]);$expiry=datevalue('expiry',true);if($s['profile']==='fresh'&&$expiry==='')throw new DomainException('DLC/DLUO obligatoire pour un hub frais');$qty=number('qty');$lpn=strtoupper(val('lpn',50));q($d,'INSERT INTO stock(site,location,sku,lot,expiry,lpn,qty,blocked) VALUES(?,?,?,?,?,?,?,?)',[$site,$loc,$sku,val('lot',50),$expiry,$lpn,$qty,($expiry!==''&&$expiry<date('Y-m-d'))?$qty:0]);$stock=one($d,'SELECT * FROM stock WHERE lpn=?',[$lpn]);ledger($d,$uid,$stock,'receive',$qty,$lpn);break;
        case 'count':$s=one($d,'SELECT * FROM stock WHERE id=?',[number('stock')]);$n=number('qty',0);if($n<(int)$s['reserved']+(int)$s['blocked'])throw new DomainException('Comptage inférieur aux quantités réservées/bloquées ; traiter exception');q($d,'UPDATE stock SET qty=? WHERE id=?',[$n,$s['id']]);ledger($d,$uid,$s,'cycle_count',$n-(int)$s['qty'],val('reason'));break;
        case 'quality':$s=one($d,'SELECT * FROM stock WHERE id=?',[number('stock')]);$n=number('qty',0);if($n>(int)$s['qty']-(int)$s['reserved'])throw new DomainException('Blocage supérieur au stock non réservé');if($s['expiry']!==''&&$s['expiry']<date('Y-m-d')&&$n<(int)$s['qty'])throw new DomainException('Lot expiré : libération interdite');q($d,'UPDATE stock SET blocked=? WHERE id=?',[$n,$s['id']]);ledger($d,$uid,$s,'quality',$n-(int)$s['blocked'],val('reason'));break;
        case 'move':$s=one($d,'SELECT * FROM stock WHERE id=?',[number('stock')]);$l=one($d,'SELECT * FROM locations WHERE id=?',[number('location')]);if($s['site']!==$l['site']||$s['reserved']>0)throw new DomainException('Déplacement inter-site ou stock réservé interdit');q($d,'UPDATE stock SET location=? WHERE id=?',[$l['id'],$s['id']]);ledger($d,$uid,$s,'move',0,'Emplacement '.$s['location'].' → '.$l['code']);break;
        case 'order':create_order($d,$uid,number('site'),val('ref',50),val('customer'),number('priority',1,3),val('cutoff',20),[['sku'=>number('sku'),'qty'=>number('qty')]]);break;
        case 'order_multi':create_order($d,$uid,number('site'),val('ref',50),val('customer'),number('priority',1,3),val('cutoff',20),order_lines_from_text($d,val('lines',12000)));break;
        case 'wave':[$a,$s]=alloc($d,$uid,number('site'),number('limit',1,500));return "$a commande(s) allouée(s), $s en rupture.";
        case 'claim':$task=one($d,"SELECT * FROM tasks WHERE id=? AND status='ready'",[number('task')]);q($d,"UPDATE tasks SET operator=?,status='in_progress' WHERE id=?",[val('operator',50),$task['id']]);q($d,"UPDATE orders SET status='picking' WHERE id=? AND status='allocated'",[$task['order_id']]);break;
        case 'pick':$task=one($d,"SELECT * FROM tasks WHERE id=? AND status='in_progress'",[number('task')]);$s=one($d,'SELECT * FROM stock WHERE id=?',[$task['stock_id']]);if(strtoupper(val('lpn',50))!==$s['lpn'])throw new DomainException('Scan LPN incorrect');if($s['expiry']!==''&&$s['expiry']<date('Y-m-d'))throw new DomainException('Lot expiré : déclarer une exception');q($d,"UPDATE tasks SET status='done' WHERE id=?",[$task['id']]);if(!q($d,"SELECT id FROM tasks WHERE order_id=? AND status IN('ready','in_progress')",[$task['order_id']])->fetch())q($d,"UPDATE orders SET status='picked' WHERE id=?",[$task['order_id']]);break;
        case 'exception':$task=one($d,"SELECT * FROM tasks WHERE id=? AND status IN('ready','in_progress')",[number('task')]);$o=one($d,'SELECT * FROM orders WHERE id=?',[$task['order_id']]);foreach(q($d,"SELECT * FROM tasks WHERE order_id=? AND status IN('ready','in_progress')",[$o['id']])->fetchAll() as $a){$s=one($d,'SELECT * FROM stock WHERE id=?',[$a['stock_id']]);q($d,'UPDATE stock SET reserved=reserved-? WHERE id=?',[$a['qty'],$s['id']]);ledger($d,$uid,$s,'release',(int)$a['qty'],val('reason'));q($d,"UPDATE tasks SET status='cancelled' WHERE id=?",[$a['id']]);}q($d,"UPDATE orders SET status='short' WHERE id=?",[$o['id']]);break;
        case 'unpick':$task=one($d,"SELECT t.* FROM tasks t JOIN orders o ON o.id=t.order_id WHERE t.id=? AND t.status='done' AND o.status IN('short','picked')",[number('task')]);$s=one($d,'SELECT * FROM stock WHERE id=?',[$task['stock_id']]);if(strtoupper(val('lpn',50))!==$s['lpn'])throw new DomainException('Scan retour LPN incorrect');$reason=val('reason');q($d,'UPDATE stock SET reserved=reserved-? WHERE id=?',[$task['qty'],$s['id']]);q($d,"UPDATE tasks SET status='cancelled' WHERE id=?",[$task['id']]);q($d,"UPDATE orders SET status='short' WHERE id=?",[$task['order_id']]);ledger($d,$uid,$s,'unpick',(int)$task['qty'],$reason);break;
        case 'ship':$o=one($d,"SELECT * FROM orders WHERE id=? AND status='picked'",[number('order')]);
            $lines=remaining_lines($d,(int)$o['id']);if(!$lines)throw new DomainException('Commande sans ligne');foreach($lines as $l)if((int)$l['qty']!==(int)$l['picked'])throw new DomainException('Commande non intégralement prélevée');
            $booking=q($d,"SELECT * FROM dock_bookings WHERE order_id=? AND state IN('planned','arrived')",[$o['id']])->fetch();
            if($booking&&$booking['state']!=='arrived')throw new DomainException('Confirmer l’arrivée au quai avant expédition');
            foreach(q($d,"SELECT * FROM tasks WHERE order_id=? AND status='done'",[$o['id']])->fetchAll() as $a){$s=one($d,'SELECT * FROM stock WHERE id=?',[$a['stock_id']]);if($s['expiry']!==''&&$s['expiry']<date('Y-m-d'))throw new DomainException('Lot expiré : retour du prélèvement requis');q($d,'UPDATE stock SET qty=qty-?,reserved=reserved-? WHERE id=?',[$a['qty'],$a['qty'],$s['id']]);ledger($d,$uid,$s,'ship',-(int)$a['qty'],$o['ref']);}q($d,"UPDATE orders SET status='shipped' WHERE id=?",[$o['id']]);if($booking){q($d,"UPDATE dock_bookings SET state='closed' WHERE id=?",[$booking['id']]);audit($d,$uid,'dock.closed',$o['ref'],'Expédition confirmée');}audit($d,$uid,'order.shipped',$o['ref'],'Expédition validée');break;
        case 'dock':$l=one($d,"SELECT * FROM locations WHERE id=? AND kind='dock'",[number('location')]);q($d,'INSERT INTO docks(site,location) VALUES(?,?)',[$l['site'],$l['id']]);break;
        case 'dock_book':$dock=one($d,'SELECT * FROM docks WHERE id=? AND enabled=1',[number('dock')]);$dir=choice('direction',['inbound','outbound']);$from=datetimevalue(val('starts',20));$to=datetimevalue(val('ends',20));if($from>=$to)throw new DomainException('Fin après début');$ref=val('reference',80);$oid=null;if($dir==='outbound'){$o=one($d,"SELECT * FROM orders WHERE id=? AND status NOT IN('shipped')",[number('order')]);if((int)$o['site']!==(int)$dock['site'])throw new DomainException('Commande d’un autre site');$oid=$o['id'];$ref=$o['ref'];}
            if(q($d,"SELECT id FROM dock_bookings WHERE dock=? AND state IN('planned','arrived') AND starts<? AND ends>?",[$dock['id'],$to,$from])->fetch())throw new DomainException('Créneau déjà occupé');
            q($d,'INSERT INTO dock_bookings(site,dock,direction,reference,order_id,starts,ends) VALUES(?,?,?,?,?,?,?)',[$dock['site'],$dock['id'],$dir,$ref,$oid,$from,$to]);break;
        case 'dock_arrive':$b=one($d,"SELECT * FROM dock_bookings WHERE id=? AND state='planned'",[number('booking')]);if(q($d,"SELECT id FROM dock_bookings WHERE dock=? AND state='arrived'",[$b['dock']])->fetch())throw new DomainException('Quai déjà occupé physiquement');q($d,"UPDATE dock_bookings SET state='arrived' WHERE id=?",[$b['id']]);break;
        case 'dock_finish':$b=one($d,"SELECT * FROM dock_bookings WHERE id=? AND state='arrived' AND direction='inbound'",[number('booking')]);q($d,"UPDATE dock_bookings SET state='closed' WHERE id=?",[$b['id']]);break;
        case 'dock_cancel':$b=one($d,"SELECT * FROM dock_bookings WHERE id=? AND state='planned'",[number('booking')]);q($d,"UPDATE dock_bookings SET state='cancelled' WHERE id=?",[$b['id']]);break;
        case 'vehicle':q($d,'INSERT INTO vehicles(registration,capacity_kg) VALUES(?,?)',[strtoupper(val('registration',30)),number('capacity_kg',1,100000)]);break;
        case 'trip':q($d,'INSERT INTO trips(site,vehicle,ref,driver,destination,planned) VALUES(?,?,?,?,?,?)',[number('site'),number('vehicle'),strtoupper(val('ref',50)),val('driver',80),val('destination'),datetimevalue(val('planned',20))]);break;
        case 'trip_add':$t=one($d,"SELECT t.*,v.capacity_kg FROM trips t JOIN vehicles v ON v.id=t.vehicle WHERE t.id=? AND t.state='planned'",[number('trip')]);$o=one($d,"SELECT * FROM orders WHERE id=? AND status IN('picked','shipped')",[number('order')]);if((int)$o['site']!==(int)$t['site'])throw new DomainException('Commande d’un autre site');$kg=number('weight_kg',1,100000);$used=(int)q($d,'SELECT COALESCE(SUM(weight_kg),0) FROM trip_orders WHERE trip_id=?',[$t['id']])->fetchColumn();if($used+$kg>(int)$t['capacity_kg'])throw new DomainException('Charge utile dépassée');q($d,'INSERT INTO trip_orders(trip_id,order_id,weight_kg) VALUES(?,?,?)',[$t['id'],$o['id'],$kg]);break;
        case 'trip_depart':$t=one($d,"SELECT * FROM trips WHERE id=? AND state='planned'",[number('trip')]);if(!q($d,'SELECT order_id FROM trip_orders WHERE trip_id=?',[$t['id']])->fetch())throw new DomainException('Aucune commande chargée');if(q($d,"SELECT o.id FROM trip_orders a JOIN orders o ON o.id=a.order_id WHERE a.trip_id=? AND o.status<>'shipped'",[$t['id']])->fetch())throw new DomainException('Confirmer toutes les expéditions WMS');q($d,"UPDATE trips SET state='departed' WHERE id=?",[$t['id']]);break;
        case 'trip_deliver':$t=one($d,"SELECT * FROM trips WHERE id=? AND state='departed'",[number('trip')]);audit($d,$uid,'trip.delivered',$t['ref'],val('proof',120));q($d,"UPDATE trips SET state='delivered' WHERE id=?",[$t['id']]);break;
        case 'trip_cancel':$t=one($d,"SELECT * FROM trips WHERE id=? AND state='planned'",[number('trip')]);foreach(q($d,'SELECT order_id FROM trip_orders WHERE trip_id=?',[$t['id']])->fetchAll() as $old)audit($d,$uid,'trip.order_released',$t['ref'],'Commande '.$old['order_id'].' libérée');q($d,'DELETE FROM trip_orders WHERE trip_id=?',[$t['id']]);q($d,"UPDATE trips SET state='cancelled' WHERE id=?",[$t['id']]);break;
        case 'equipment':q($d,'INSERT INTO equipment(site,code,kind,source,target) VALUES(?,?,?,?,?)',[number('site'),strtoupper(val('code',30)),choice('kind',['convoyeur','trieur','navette','ascenseur','imprimante','RFID']),strtoupper(val('source',30)),strtoupper(val('target',30))]);break;
        case 'fault':$eq=one($d,'SELECT * FROM equipment WHERE id=?',[number('equipment')]);$state=choice('state',['ready','jam','offline']);if($eq['state']==='busy'&&$state==='ready')throw new DomainException('Acquitter le mouvement avant de libérer');q($d,'UPDATE equipment SET state=? WHERE id=?',[$state,$eq['id']]);if($state!=='ready'){q($d,"UPDATE wcs_dispatches SET status='interrupted' WHERE equipment=? AND status='sent'",[$eq['id']]);q($d,"UPDATE commands SET status='queued',equipment=NULL WHERE equipment=? AND status='sent'",[$eq['id']]);}break;
        case 'command':$site=number('site');$lpn=strtoupper(val('lpn',50));$from=strtoupper(val('source',30));$to=strtoupper(val('target',30));if($from===$to)throw new DomainException('Origine et destination identiques');if(q($d,"SELECT id FROM commands WHERE site=? AND lpn=? AND status IN('queued','sent','blocked')",[$site,$lpn])->fetch())throw new DomainException('LPN déjà en mouvement');q($d,'INSERT INTO commands(site,lpn,source,target,node) VALUES(?,?,?,?,?)',[$site,$lpn,$from,$to,$from]);break;
        case 'dispatch':[$a,$b,$c]=dispatch($d,$uid,number('site'));return "$a ordre(s) envoyé(s), $b bloqué(s), $c en file d’échec.";
        case 'ack':$token=val('attempt_token',32);$c=one($d,"SELECT c.*,e.target AS next_node,x.id AS attempt_id FROM commands c JOIN equipment e ON e.id=c.equipment JOIN wcs_dispatches x ON x.command_id=c.id AND x.equipment=e.id AND x.status='sent' WHERE x.token=? AND c.status='sent' AND e.state='busy'",[$token]);$ack=choice('result',['ACK','NACK']);if($ack==='ACK'){$state=$c['next_node']===$c['target']?'done':'queued';q($d,'UPDATE commands SET node=?,status=?,equipment=NULL WHERE id=?',[$c['next_node'],$state,$c['id']]);}else{$n=(int)$c['attempts']+1;q($d,'UPDATE commands SET status=?,attempts=?,equipment=NULL WHERE id=?',[$n>=5?'dead':'queued',$n,$c['id']]);}q($d,'UPDATE wcs_dispatches SET status=? WHERE id=?',[strtolower($ack),$c['attempt_id']]);q($d,"UPDATE equipment SET state='ready' WHERE id=?",[$c['equipment']]);audit($d,$uid,'wcs.'.$ack,$c['lpn'],(string)$c['id']);break;
        case 'retry':q($d,"UPDATE commands SET status='queued',attempts=0 WHERE id=? AND status='dead'",[number('command')]);break;
        case 'user':$email=filter_var(strtolower(val('email',150)),FILTER_VALIDATE_EMAIL);if(!$email)throw new DomainException('Email invalide');$pw=val('password',128);if(strlen($pw)<12)throw new DomainException('Mot de passe : 12 caractères minimum');q($d,'INSERT INTO users(email,pass,role) VALUES(?,?,?)',[$email,password_hash($pw,PASSWORD_DEFAULT),choice('role',['operator','viewer','admin'])]);break;
        default:throw new DomainException('Opération inconnue');
        }
        audit($d,$uid,$act,$act,'Transaction validée');return 'Opération enregistrée.';
    });
}
// Dedicated signed ERP gateway. Disabled until server-side environment is configured.
// HMAC covers timestamp, method, action, request ID and SHA-256 of exact JSON bytes.
function erp_auth(string $secret,string $action,string $raw,string $ts,string $rid,string $sig,int $now):void{
    if(strlen($secret)<32||!preg_match('/^[0-9]{10}$/D',$ts)||abs($now-(int)$ts)>300||!preg_match('/^[A-Za-z0-9_-]{16,80}$/D',$rid)||!preg_match('/^[0-9a-f]{64}$/D',$sig))throw new DomainException('Signature invalide');
    $canonical=$ts."\nPOST\n".$action."\n".$rid."\n".hash('sha256',$raw);
    if(!hash_equals(hash_hmac('sha256',$canonical,$secret),$sig))throw new DomainException('Signature invalide');
}
function erp_import(PDO $d,int $uid,int $site,string $rid,string $raw,array $data):array{
    return tx($d,function()use($d,$uid,$site,$rid,$raw,$data){
        $digest=hash('sha256',$raw);$existing=q($d,'SELECT * FROM erp_receipts WHERE site=? AND request_id=?',[$site,$rid])->fetch();
        if($existing){
            if(!hash_equals($existing['body_hash'],$digest))throw new DomainException('Clé idempotente déjà utilisée avec un contenu différent');
            return ['order_id'=>(int)$existing['order_id'],'duplicate'=>true];
        }
        $lines=$data['lines']??null;if(!is_array($lines)||!array_is_list($lines)||count($lines)<1||count($lines)>200)throw new DomainException('Lignes invalides');
        $mapped=[];foreach($lines as $line){
            if(!is_array($line))throw new DomainException('Ligne invalide');
            $sku=one($d,'SELECT id FROM skus WHERE code=?',[strtoupper(cleanstr($line['sku']??null,40))]);
            $mapped[]=['sku'=>(int)$sku['id'],'qty'=>positive_int($line['qty']??null)];
        }
        $id=create_order($d,$uid,$site,cleanstr($data['ref']??null,50),cleanstr($data['customer']??null,120),positive_int($data['priority']??null,3),cleanstr($data['cutoff']??null,20),$mapped);
        q($d,'INSERT INTO erp_receipts(site,request_id,body_hash,order_id) VALUES(?,?,?,?)',[$site,$rid,$digest,$id]);audit($d,$uid,'erp.import',$rid,'Commande '.$id);return ['order_id'=>$id,'duplicate'=>false];
    });
}
function erp_read(PDO $d,int $site,string $action,array $data):array{
    if($action==='order_status') {
        $ref=strtoupper(cleanstr($data['ref']??null,50));
        $o=one($d,'SELECT id,ref,status,priority,cutoff FROM orders WHERE site=? AND ref=?',[$site,$ref]);
        $lines=q($d,'SELECT k.code AS sku,k.uom,ol.qty FROM order_lines ol JOIN skus k ON k.id=ol.sku WHERE ol.order_id=? ORDER BY ol.sku',[$o['id']])->fetchAll();
        unset($o['id']);return ['order'=>$o,'lines'=>$lines];
    }
    if($action==='shipments'){
        $after=$data['after']??0;if(!is_int($after)||$after<0)throw new DomainException('Curseur invalide');
        $rows=q($d,"SELECT l.id AS cursor,l.ts,l.detail AS order_ref,s.lpn,s.lot,s.expiry,k.code AS sku,k.uom,-l.qty AS shipped_qty FROM ledger l JOIN stock s ON s.id=l.stock_id JOIN skus k ON k.id=s.sku WHERE l.site=? AND l.kind='ship' AND l.id>? ORDER BY l.id LIMIT 500",[$site,$after])->fetchAll();
        $last=$rows?(int)$rows[count($rows)-1]['cursor']:$after;return ['shipments'=>$rows,'next_cursor'=>$last,'has_more'=>count($rows)===500];
    }
    throw new DomainException('Action inconnue');
}
function api_reply(int $status,array $obj):never{
    http_response_code($status);header('Content-Type: application/json; charset=utf-8');header('Cache-Control: no-store');header('X-Content-Type-Options: nosniff');echo json_encode($obj,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);exit;
}
function erp_gateway(string $action):never{
    if(!in_array($action,['import_order','order_status','shipments'],true))api_reply(404,['error'=>'unknown_action']);
    if(($_SERVER['REQUEST_METHOD']??'')!=='POST'){header('Allow: POST');api_reply(405,['error'=>'method_not_allowed']);}
    $secret=getenv('VITA_ERP_SECRET');$site=getenv('VITA_ERP_SITE');$actor=getenv('VITA_ERP_ACTOR');
    if(!is_string($secret)||strlen($secret)<32||!$site||!$actor)api_reply(503,['error'=>'erp_gateway_disabled']);
    $raw=file_get_contents('php://input',false,null,0,131073);
    if(!is_string($raw)||strlen($raw)>131072)api_reply(413,['error'=>'payload_too_large']);
    $rid=(string)($_SERVER['HTTP_X_VITA_REQUEST_ID']??'');
    try{erp_auth($secret,$action,$raw,(string)($_SERVER['HTTP_X_VITA_TIMESTAMP']??''),$rid,(string)($_SERVER['HTTP_X_VITA_SIGNATURE']??''),time());}
    catch(DomainException){api_reply(401,['error'=>'invalid_signature']);}
    try{
        $data=json_decode($raw,true,32,JSON_THROW_ON_ERROR);if(!is_array($data))throw new DomainException('JSON invalide');
        $siteId=positive_int($site);$actorId=positive_int($actor);$d=db();
        one($d,'SELECT id FROM sites WHERE id=?',[$siteId]);
        one($d,"SELECT id FROM users WHERE id=? AND active=1 AND role IN('admin','operator')",[$actorId]);
        if($action==='import_order'){$result=erp_import($d,$actorId,$siteId,$rid,$raw,$data);api_reply($result['duplicate']?200:201,$result);}
        api_reply(200,erp_read($d,$siteId,$action,$data));
    }catch(JsonException){api_reply(400,['error'=>'invalid_json']);}
    catch(DomainException $x){api_reply(422,['error'=>$x->getMessage()]);}
    catch(PDOException $x){error_log('Vita ERP transaction: '.$x->getCode());api_reply(409,['error'=>'transaction_conflict']);}
    catch(Throwable $x){error_log('Vita ERP failure: '.$x->getMessage());api_reply(503,['error'=>'unavailable']);}
}
if(defined('VITA_TEST_ONLY'))return;
if(isset($_GET['api']))erp_gateway(is_string($_GET['api'])?$_GET['api']:'');
header('Cache-Control: no-store');header('X-Content-Type-Options: nosniff');header('X-Frame-Options: DENY');header('Referrer-Policy: no-referrer');header("Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
ini_set('session.use_strict_mode','1');session_name('VitaOperations');session_set_cookie_params(['secure'=>true,'httponly'=>true,'samesite'=>'Lax','path'=>'/']);session_start();
$_SESSION['csrf']??=keygen();
$host=explode('.',strtolower($_SERVER['HTTP_HOST']??'suite'))[0];$default=match($host){'wms'=>'wms','wes'=>'wes','wcs'=>'wcs','hub'=>'hub','tms'=>'tms','controltower'=>'dashboard',default=>'dashboard'};
$views=['dashboard'=>'Vue d’ensemble','wms'=>'Stocks & réception','orders'=>'Commandes & expédition','wes'=>'Vagues & missions','wcs'=>'Équipements & routage','hub'=>'Hub & rendez-vous quai','tms'=>'Transport & tournées','integration'=>'Intégration ERP','master'=>'Sites & référentiels','ledger'=>'Journal des mouvements','admin'=>'Utilisateurs'];
$view=(string)($_GET['view']??$default);if(!isset($views[$view]))$view=$default;
$error='';$flash=$_SESSION['flash']??'';unset($_SESSION['flash']);
try{$d=db();}catch(Throwable $x){http_response_code(503);error_log('Vita Ops database: '.$x->getMessage());exit('Vita Operations : service de données indisponible. Contactez l’administrateur.');}
$setup=(int)$d->query('SELECT COUNT(*) FROM users')->fetchColumn()===0;
$u=null;if(isset($_SESSION['uid']))$u=q($d,'SELECT id,email,role FROM users WHERE id=? AND active=1',[(int)$_SESSION['uid']])->fetch()?:null;
if($_SERVER['REQUEST_METHOD']==='POST'){
    $act=(string)($_POST['act']??'');
    try{
        if(!hash_equals($_SESSION['csrf'],(string)($_POST['csrf']??'')))throw new DomainException('Session expirée. Rechargez la page.');
        if($act==='setup'){
            $email=filter_var(strtolower(val('email',150)),FILTER_VALIDATE_EMAIL);$pw=val('password',128);$code=val('code',128);
            if(!$setup||!$email||strlen($pw)<12||!hash_equals(SETUP_HASH,hash('sha256',$code)))throw new DomainException('Paramètres d’activation invalides');
            tx($d,function()use($d,$email,$pw){if((int)$d->query('SELECT COUNT(*) FROM users')->fetchColumn()!==0)throw new DomainException('Activation déjà effectuée');q($d,"INSERT INTO users(email,pass,role) VALUES(?,?,'admin')",[$email,password_hash($pw,PASSWORD_DEFAULT)]);});
            $_SESSION['flash']='Compte administrateur créé. Connectez-vous.';
        }elseif($act==='login'){
            $ip=hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown'));$now=time();
            $row=q($d,'SELECT * FROM login_attempts WHERE ip=?',[$ip])->fetch();if($row&&$row['failures']>=8&&$row['until_at']>$now)throw new DomainException('Trop de tentatives. Réessayez dans 15 minutes.');
            $account=q($d,'SELECT * FROM users WHERE email=? AND active=1',[strtolower(val('email',150))])->fetch();$password=val('password',128);
            if(!$account||!password_verify($password,$account['pass'])){q($d,'INSERT INTO login_attempts VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET failures=CASE WHEN until_at<? THEN 1 ELSE failures+1 END,until_at=excluded.until_at',[$ip,$now+900,$now]);throw new DomainException('Identifiants incorrects');}
            q($d,'DELETE FROM login_attempts WHERE ip=?',[$ip]);session_regenerate_id(true);$_SESSION['uid']=$account['id'];$_SESSION['csrf']=keygen();
        }elseif($act==='logout'){session_destroy();}else{
            if(!$u)throw new DomainException('Connexion nécessaire');
            $_SESSION['flash']=action($d,$u,$act);
        }
        header('Location: ?view='.rawurlencode($view),true,303);exit;
    }catch(DomainException $x){$error=$x->getMessage();}catch(PDOException $x){error_log($x->getMessage());$error='Transaction refusée : référence, doublon ou contrainte de données. Aucun mouvement partiel enregistré.';}catch(Throwable $x){error_log($x->getMessage());$error='Opération impossible. Aucun mouvement partiel enregistré.';}
}
function fields(string $act):void{echo '<input type="hidden" name="act" value="'.e($act).'"><input type="hidden" name="csrf" value="'.e($_SESSION['csrf']).'"><input type="hidden" name="request" value="'.keygen().'">';}
function formstart(string $act,string $title):void{echo '<form method="post" class="panel form"><h3>'.e($title).'</h3><div class="fields">';fields($act);}
function endform(string $label):void{echo '</div><button class="primary" type="submit">'.e($label).'</button></form>';}
function input(string $name,string $label,string $type='text',string $value='',bool $required=true):void{echo '<label>'.e($label).'<input name="'.e($name).'" type="'.e($type).'" value="'.e($value).'" '.($required?'required':'').'></label>';}
function select(string $name,string $label,array $opts,bool $required=true):void{echo '<label>'.e($label).'<select name="'.e($name).'" '.($required?'required':'').'><option value="">Sélectionner</option>';foreach($opts as $id=>$v)echo '<option value="'.e($id).'">'.e($v).'</option>';echo '</select></label>';}
function textarea(string $name,string $label,string $placeholder=''):void{echo '<label>'.e($label).'<textarea name="'.e($name).'" required rows="5" placeholder="'.e($placeholder).'"></textarea></label>';}
function options(PDO $d,string $sql):array{return array_column($d->query($sql)->fetchAll(),'label','id');}
function table(PDO $d,string $title,string $sql,array $heads):void{echo '<section class="panel table"><h3>'.e($title).'</h3><div class="scroll"><table><thead><tr>';foreach($heads as $h)echo '<th>'.e($h).'</th>';echo '</tr></thead><tbody>';$rows=$d->query($sql)->fetchAll(PDO::FETCH_NUM);foreach($rows as $r){echo '<tr>';foreach($r as $v)echo '<td>'.e($v).'</td>';echo '</tr>';}if(!$rows)echo '<tr><td colspan="'.count($heads).'" class="empty">Aucun enregistrement. Utilisez les formulaires pour commencer.</td></tr>';echo '</tbody></table></div></section>';}
function card(PDO $d,string $label,string $sql,string $detail):void{echo '<div class="panel kpi"><span>'.e($label).'</span><strong>'.e($d->query($sql)->fetchColumn()).'</strong><small>'.e($detail).'</small></div>';}
?><!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vita Operations | <?=e($views[$view])?></title><style>
:root{font-family:Inter,system-ui,-apple-system,sans-serif;color:#182b3c;background:#eff3f6;--nav:#102937;--teal:#087c73;--border:#dce4e8}*{box-sizing:border-box}body{margin:0}a{color:inherit;text-decoration:none}.shell{display:grid;grid-template-columns:238px minmax(0,1fr);min-height:100vh}aside{background:var(--nav);color:#dde9eb;padding:24px 16px;display:flex;flex-direction:column}.brand{font-size:22px;font-weight:800;letter-spacing:-1px;display:flex;align-items:center;gap:10px;margin:0 8px 32px}.logo{display:grid;place-items:center;border-radius:10px;background:#159788;color:#fff;width:40px;height:40px;font-size:26px}.brand small{display:block;font-size:10px;font-weight:500;letter-spacing:1.4px;color:#9db6bf}.navlabel{font-size:10px;color:#91a9b4;margin:18px 12px 8px;text-transform:uppercase;letter-spacing:1px}nav a{display:block;padding:11px 12px;border-radius:7px;font-size:13px;margin:2px 0}nav a.active{background:#28605e;color:#fff;font-weight:650}nav a:hover{background:#244452}.bottom{margin-top:auto;padding:16px 8px 0;color:#a8c0c7;font-size:11px}.main{min-width:0}.top{display:flex;justify-content:space-between;align-items:center;padding:15px 26px;background:white;border-bottom:1px solid var(--border);gap:12px}.top .user{font-size:12px;color:#506773}.top form{margin:0}.content{padding:25px;max-width:1500px;margin:auto}.eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:1.7px;font-weight:700;color:var(--teal)}h1{font-size:28px;margin:5px 0 7px;letter-spacing:-.8px}h2{font-size:18px;margin:24px 0 10px}h3{font-size:15px;margin:0 0 15px}.sub{margin:0 0 24px;color:#5a6e7a;font-size:13px;line-height:1.5}.panel{background:white;border:1px solid var(--border);border-radius:10px;box-shadow:0 2px 4px #19384508;padding:17px}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px}.kpi span{font-size:12px;color:#55717d}.kpi strong{display:block;font-size:32px;margin:8px 0;font-variant-numeric:tabular-nums}.kpi small{color:#70838e;font-size:10px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px;margin:15px 0}.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px;margin-bottom:15px}label{display:block;font-size:12px;color:#455f6c;font-weight:650}input,select,textarea{font:inherit;display:block;width:100%;margin-top:5px;padding:9px;border:1px solid #c9d7dc;background:#fff;border-radius:6px;color:#182b3c;min-height:36px}input:focus,select:focus,textarea:focus{outline:2px solid #40b9aa;outline-offset:1px}.primary,.secondary{font:inherit;font-size:13px;font-weight:650;padding:10px 15px;border-radius:7px;border:0;background:var(--teal);color:#fff;cursor:pointer}.secondary{background:#eaf0f3;color:#234450}.table{margin:15px 0;padding:15px 0 0}.table h3{padding:0 16px}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:12px;white-space:nowrap}th{text-align:left;background:#f6f9fa;color:#607982;font-size:10px;text-transform:uppercase;letter-spacing:.4px}td,th{padding:12px 16px;border-top:1px solid #e6ecef}td{font-variant-numeric:tabular-nums}.empty{color:#71858e;padding:22px 16px}.notice{background:#e4f5ed;border:1px solid #b6d9cd;color:#115e4f;padding:12px 14px;border-radius:8px;margin-bottom:15px;font-size:13px}.notice.error{background:#fff1f0;border-color:#eabbb4;color:#a83124}.auth{min-height:100vh;display:grid;grid-template-columns:1fr 1fr}.authaside{background:linear-gradient(135deg,#102937,#153e43);padding:60px;color:white;display:flex;flex-direction:column;justify-content:center}.authaside h1{font-size:44px;max-width:460px}.authaside p{color:#b2cbd0;max-width:500px;line-height:1.6}.authmain{display:grid;place-items:center;padding:25px;background:#f4f7f8}.authform{width:min(420px,100%)}.authform .fields{grid-template-columns:1fr}.authform h2{margin-top:0}.authform button{width:100%}.status{display:inline-block;font-size:10px;color:#086c62;background:#e3f4ef;padding:5px 9px;border-radius:5px;white-space:nowrap}.links{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}.links a{padding:10px 14px;border:1px solid var(--border);border-radius:7px;background:#fff;font-size:13px}.mono{font-family:ui-monospace,monospace}
@media(max-width:900px){.shell{grid-template-columns:185px minmax(0,1fr)}.kpis{grid-template-columns:repeat(2,1fr)}.grid{grid-template-columns:1fr}.content{padding:16px}.authaside{padding:30px}.authaside h1{font-size:30px}}@media(max-width:620px){.shell{display:block}aside{padding:12px}.brand{margin:0 0 10px}nav{display:flex;overflow:auto}nav a{white-space:nowrap}.navlabel,.bottom{display:none}.top{padding:10px}.content{padding:12px}.auth{display:block}.authaside{padding:24px}.fields{grid-template-columns:1fr}.top .user{max-width:150px;overflow:hidden;text-overflow:ellipsis}}
</style></head><body>
<?php if(!$u):?>
<div class="auth"><div class="authaside"><div class="brand"><div class="logo">V</div> Vita Operations</div><div class="eyebrow" style="color:#7ccec2">Vita Tech · Supply Chain</div><h1>Le pilotage de votre entrepôt.</h1><p>WMS, WES et WCS dans un espace sécurisé. Gestion des stocks, exécution des commandes et supervision des flux physiques.</p><p class="mono" style="font-size:12px">Édition hébergement mutualisé · <?=e(RELEASE)?></p></div><div class="authmain"><div class="authform">
<?php if($error)echo '<div class="notice error">'.e($error).'</div>';if($flash)echo '<div class="notice">'.e($flash).'</div>';?>
<?php if($setup):formstart('setup','Activer votre espace');input('email','Email administrateur','email');input('password','Mot de passe (12 caractères min.)','password');input('code','Code d’activation','password');endform('Activer Vita Operations');else:formstart('login','Connexion à Vita Operations');input('email','Adresse email','email');input('password','Mot de passe','password');endform('Se connecter');endif;?>
</div></div></div>
<?php else:
$admin=$u['role']==='admin';$write=$u['role']!=='viewer';$sites=options($d,"SELECT id,code||' — '||name AS label FROM sites ORDER BY code");$locations=options($d,"SELECT l.id,s.code||' / '||l.code AS label FROM locations l JOIN sites s ON s.id=l.site ORDER BY s.code,l.code");$skus=options($d,"SELECT id,code||' — '||name AS label FROM skus ORDER BY code");$stocks=options($d,"SELECT id,lpn||' · '||lot||' ('||qty||')' AS label FROM stock WHERE qty>0 ORDER BY lpn");
?>
<div class="shell"><aside><div class="brand"><div class="logo">V</div><div>Vita Operations<small>VITA TECH</small></div></div><div class="navlabel">Supply chain</div><nav><?php foreach($views as $k=>$v):if($k==='admin'&&!$admin)continue;echo '<a class="'.($k===$view?'active':'').'" href="?view='.e($k).'">'.e($v).'</a>';endforeach;?></nav><div class="bottom">Espace sécurisé · <?=e(RELEASE)?><br>WCS : simulation uniquement</div></aside><div class="main"><div class="top"><span><strong>Vita Agro</strong> <span class="status">Espace opérationnel</span></span><span class="user"><?=e($u['email'])?> · <?=e($u['role'])?></span><form method="post"><?php fields('logout')?><button class="secondary">Déconnexion</button></form></div><main class="content">
<div class="eyebrow"><?=e(match($view){'wms','orders'=>'Warehouse Management','wes'=>'Warehouse Execution','wcs'=>'Warehouse Control',default=>'Supply Chain Suite'})?></div><h1><?=e($views[$view])?></h1>
<?php if($error)echo '<div class="notice error">'.e($error).'</div>';if($flash)echo '<div class="notice">'.e($flash).'</div>';?>
<?php if($view==='dashboard'):?>
<p class="sub">Indicateurs calculés à partir des transactions enregistrées sur tous les sites.</p><div class="kpis"><?php card($d,'Sites actifs','SELECT COUNT(*) FROM sites','Entrepôts et hubs');card($d,'Stock disponible','SELECT COALESCE(SUM(qty-reserved-blocked),0) FROM stock WHERE expiry="" OR expiry>=date("now")','Unités de gestion, toutes UoM');card($d,'Commandes à traiter',"SELECT COUNT(*) FROM orders WHERE status!='shipped'",'Hors expédition confirmée');card($d,'Équipements indisponibles',"SELECT COUNT(*) FROM equipment WHERE state IN('jam','offline')",'Simulation WCS');?></div>
<?php if(!$sites):?><div class="notice">Votre base est vide. Créez un site, des emplacements et des articles avant la première réception.</div><?php endif;?>
<div class="links"><a href="?view=master">Configurer les référentiels</a><a href="?view=wms">Réceptionner du stock</a><a href="?view=orders">Créer une commande</a><a href="?view=wes">Lancer une vague</a><a href="?view=wcs">Superviser les équipements</a></div>
<?php table($d,'Commandes à risque',"SELECT ref,customer,(SELECT COUNT(*) FROM order_lines WHERE order_id=orders.id),cutoff,status FROM orders WHERE status<>'shipped' AND (status='short' OR cutoff<datetime('now','+2 hours')) ORDER BY cutoff LIMIT 100",['Commande','Client','Articles','Cut-off UTC','Statut']);table($d,'Derniers événements',"SELECT ts,type,entity,detail FROM events ORDER BY id DESC LIMIT 20",['Horodatage UTC','Événement','Entité','Détail']);
elseif($view==='master'):?>
<p class="sub">Gestion multisite : entrepôts secs et hubs frais, zones, emplacements et stratégies de rotation des articles.</p>
<?php if($admin):?><div class="grid"><?php formstart('site','Créer un site');input('code','Code site');input('name','Nom');select('profile','Profil',['dry'=>'Entrepôt sec','fresh'=>'Hub frais']);endform('Créer le site');formstart('location','Créer un emplacement');select('site','Site',$sites);input('code','Code emplacement');input('zone','Zone');select('kind','Type',['storage'=>'Stockage','receiving'=>'Réception','dock'=>'Quai','crossdock'=>'Cross-dock']);endform('Créer l’emplacement');formstart('sku','Créer un article');input('code','Référence SKU');input('name','Désignation');select('uom','Unité',['unit'=>'Unité','case'=>'Colis','pallet'=>'Palette']);select('strategy','Rotation',['FIFO'=>'FIFO','FEFO'=>'FEFO','LIFO'=>'LIFO']);endform('Créer l’article');?></div><?php endif;?>
<?php table($d,'Sites','SELECT code,name,profile FROM sites ORDER BY code',['Code','Nom','Profil']);table($d,'Emplacements','SELECT s.code,l.code,l.zone,l.kind FROM locations l JOIN sites s ON s.id=l.site ORDER BY s.code,l.code',['Site','Emplacement','Zone','Type']);table($d,'Articles','SELECT code,name,uom,strategy FROM skus ORDER BY code',['SKU','Désignation','Unité','Rotation']);
elseif($view==='wms'):?>
<p class="sub">Réception tracée par lot et LPN, inventaire, qualité et déplacement. Les écritures sont enregistrées dans le journal transactionnel.</p>
<?php if($write):?><div class="grid"><?php formstart('receive','Réception marchandise');select('site','Site',$sites);select('location','Emplacement',$locations);select('sku','Article',$skus);input('lot','Lot / série');input('lpn','LPN unique');input('expiry','DLC / DLUO','date','',false);input('qty','Quantité','number');endform('Valider la réception');formstart('count','Inventaire tournant');select('stock','LPN à compter',$stocks);input('qty','Quantité physique','number');input('reason','Motif / référence inventaire');endform('Enregistrer le comptage');formstart('quality','Blocage qualité');select('stock','LPN',$stocks);input('qty','Quantité totale à bloquer','number');input('reason','Motif qualité');endform('Appliquer le blocage');formstart('move','Déplacer un LPN');select('stock','LPN',$stocks);select('location','Emplacement destination',$locations);endform('Valider le déplacement');?></div><?php endif;?>
<?php table($d,'Stock par lot et emplacement',"SELECT s.code,k.code,l.code,b.lot,b.expiry,b.lpn,b.qty,b.reserved,b.blocked,CASE WHEN b.expiry<>'' AND b.expiry<date('now') THEN 0 ELSE b.qty-b.reserved-b.blocked END FROM stock b JOIN sites s ON s.id=b.site JOIN skus k ON k.id=b.sku JOIN locations l ON l.id=b.location ORDER BY b.id DESC LIMIT 500",['Site','SKU','Emplacement','Lot','DLC','LPN','Physique','Réservé','Bloqué','Disponible']);
elseif($view==='orders'):?>
<p class="sub">Enregistrer les commandes, définir les engagements transport et confirmer les expéditions après picking.</p>
<?php if($write):?><div class="grid"><?php formstart('order','Nouvelle commande');select('site','Site de préparation',$sites);input('ref','Référence commande');input('customer','Client');select('sku','Article',$skus);input('qty','Quantité','number');select('priority','Priorité',[1=>'Standard',2=>'Élevée',3=>'Urgente']);input('cutoff','Cut-off (UTC)','datetime-local');endform('Enregistrer la commande');formstart('order_multi','Commande multi-articles');select('site','Site de préparation',$sites);input('ref','Référence commande');input('customer','Client');textarea('lines','Une ligne SKU;quantité par article',"POMME;12\nORANGE;8");select('priority','Priorité',[1=>'Standard',2=>'Élevée',3=>'Urgente']);input('cutoff','Cut-off (UTC)','datetime-local');endform('Enregistrer la commande multi-articles');formstart('ship','Confirmer l’expédition');select('order','Commande préparée',options($d,"SELECT id,ref||' · '||customer AS label FROM orders WHERE status='picked' ORDER BY id"));endform('Expédier et déduire le stock');?></div><?php endif;?>
<?php table($d,'Carnet des commandes','SELECT o.ref,s.code,o.customer,k.code,l.qty,o.priority,o.cutoff,o.status FROM orders o JOIN sites s ON s.id=o.site JOIN order_lines l ON l.order_id=o.id JOIN skus k ON k.id=l.sku ORDER BY o.id DESC,l.sku LIMIT 500',['Référence','Site','Client','SKU','Qté','Priorité','Cut-off UTC','Statut']);
elseif($view==='wes'):?>
<p class="sub">Allocation atomique par priorité, cut-off et stratégie FIFO/FEFO/LIFO. Missions générées à partir du stock disponible, sans double réservation.</p>
<?php if($write):?><div class="grid"><?php formstart('wave','Générer une vague');select('site','Site',$sites);input('limit','Nombre maximum de commandes','number','50');endform('Allouer et générer les missions');formstart('claim','Affecter une mission');select('task','Mission disponible',options($d,"SELECT t.id,'#'||t.id||' · '||o.ref||' · '||t.qty AS label FROM tasks t JOIN orders o ON o.id=t.order_id WHERE t.status='ready' ORDER BY t.wave,t.id"));input('operator','Opérateur / matricule');endform('Démarrer la mission');formstart('pick','Confirmer un prélèvement');select('task','Mission en cours',options($d,"SELECT t.id,'#'||t.id||' · '||o.ref||' · '||t.operator AS label FROM tasks t JOIN orders o ON o.id=t.order_id WHERE t.status='in_progress' ORDER BY t.id"));input('lpn','Scan / saisie du LPN');endform('Confirmer le picking');formstart('exception','Déclarer une exception');select('task','Mission non terminée',options($d,"SELECT t.id,'#'||t.id||' · '||o.ref AS label FROM tasks t JOIN orders o ON o.id=t.order_id WHERE t.status IN('ready','in_progress') ORDER BY t.id"));input('reason','Motif (rupture, scan, emplacement…)');endform('Libérer les missions ouvertes et replanifier');formstart('unpick','Retour de prélèvement');select('task','Mission prélevée',options($d,"SELECT t.id,'#'||t.id||' · '||o.ref AS label FROM tasks t JOIN orders o ON o.id=t.order_id WHERE t.status='done' AND o.status IN('short','picked') ORDER BY t.id"));input('lpn','Scan LPN physiquement retourné');input('reason','Motif du retour');endform('Confirmer retour et libérer réservation');?></div><?php endif;?>
<?php table($d,'File des missions',"SELECT t.id,t.wave,o.ref,s.code,l.code,b.lpn,t.qty,t.operator,t.status FROM tasks t JOIN orders o ON o.id=t.order_id JOIN sites s ON s.id=o.site JOIN stock b ON b.id=t.stock_id JOIN locations l ON l.id=b.location ORDER BY CASE t.status WHEN 'in_progress' THEN 0 WHEN 'ready' THEN 1 ELSE 2 END,o.priority DESC,o.cutoff,l.zone,l.code,t.id LIMIT 500",['Mission','Vague','Commande','Site','Emplacement','LPN','Quantité','Opérateur','Statut']);table($d,'Exceptions / ruptures',"SELECT ref,customer,(SELECT COUNT(*) FROM order_lines WHERE order_id=orders.id),cutoff,status FROM orders WHERE status='short' ORDER BY cutoff LIMIT 100",['Commande','Client','Articles','Cut-off','Statut']);
elseif($view==='wcs'):?>
<p class="sub">Émulateur d’équipements et routage déterministe par graphe. Aucun automate physique connecté. Les ordres et ACK/NACK sont persistants.</p>
<?php if($write):?><div class="grid"><?php if($admin):formstart('equipment','Configurer un équipement');select('site','Site',$sites);input('code','Code équipement');select('kind','Type',array_combine(['convoyeur','trieur','navette','ascenseur','imprimante','RFID'],['Convoyeur','Trieur','Navette / ASRS','Convoyeur vertical','Imprimante','Portique RFID']));input('source','Nœud origine');input('target','Nœud destination');endform('Ajouter l’équipement');endif;formstart('command','Créer un ordre de transport simulé');select('site','Site',$sites);input('lpn','Identifiant LPN');input('source','Nœud origine');input('target','Destination');endform('Mettre en file');formstart('dispatch','Exécuter le cycle de routage');select('site','Site',$sites);endform('Router les ordres disponibles');formstart('fault','Simuler un état / incident');select('equipment','Équipement',options($d,"SELECT id,code||' · '||state AS label FROM equipment ORDER BY code"));select('state','État',['ready'=>'Disponible','jam'=>'Bourrage','offline'=>'Hors ligne']);endform('Appliquer l’état');formstart('ack','Acquitter une commande');select('attempt_token','Tentative émise',options($d,"SELECT x.token AS id,'#'||c.id||' · '||c.lpn||' · tentative '||x.id AS label FROM wcs_dispatches x JOIN commands c ON c.id=x.command_id WHERE x.status='sent' AND c.status='sent' ORDER BY x.id"));select('result','Réponse',['ACK'=>'ACK — arrivé','NACK'=>'NACK — rejeté']);endform('Confirmer l’acquittement');formstart('retry','Reprendre une commande en échec');select('command','File d’échec',options($d,"SELECT id,'#'||id||' · '||lpn AS label FROM commands WHERE status='dead' ORDER BY id"));endform('Remettre en file');?></div><?php endif;?>
<?php table($d,'Équipements',"SELECT s.code,e.code,e.kind,e.source,e.target,e.state FROM equipment e JOIN sites s ON s.id=e.site ORDER BY s.code,e.code",['Site','Code','Type','Origine','Destination','État']);table($d,'Ordres de transport / DLQ',"SELECT c.id,s.code,c.lpn,c.source,c.target,c.node,COALESCE(e.code,'—'),c.status,c.attempts FROM commands c JOIN sites s ON s.id=c.site LEFT JOIN equipment e ON e.id=c.equipment ORDER BY c.id DESC LIMIT 500",['Ordre','Site','LPN','Origine','Destination','Nœud actuel','Équipement','Statut','Retries']);table($d,'Historique des acquittements',"SELECT x.id,c.id,c.lpn,e.code,x.sent_at,x.status FROM wcs_dispatches x JOIN commands c ON c.id=x.command_id JOIN equipment e ON e.id=x.equipment ORDER BY x.id DESC LIMIT 500",['Tentative','Ordre','LPN','Équipement','UTC','État']);
elseif($view==='hub'):?>
<p class="sub">Planning des quais, entrées et sorties. Les créneaux sont exclusifs par quai et une seule arrivée physique est autorisée à la fois.</p>
<div class="kpis"><?php card($d,'Créneaux planifiés',"SELECT COUNT(*) FROM dock_bookings WHERE state='planned'",'Entrées et sorties');card($d,'Quais occupés',"SELECT COUNT(*) FROM dock_bookings WHERE state='arrived'",'Arrivées confirmées');card($d,'Retards de quai',"SELECT COUNT(*) FROM dock_bookings WHERE state='planned' AND starts<datetime('now')",'Rendez-vous non arrivés');card($d,'Dossiers clôturés',"SELECT COUNT(*) FROM dock_bookings WHERE state='closed'",'Historique');?></div>
<?php if($write):?><div class="grid"><?php
if($admin){formstart('dock','Activer un quai');select('location','Emplacement de type quai',options($d,"SELECT l.id,s.code||' / '||l.code AS label FROM locations l JOIN sites s ON s.id=l.site WHERE l.kind='dock' AND NOT EXISTS(SELECT 1 FROM docks d WHERE d.location=l.id)"));endform('Activer le quai');}
formstart('dock_book','Réserver un créneau');select('dock','Quai',options($d,"SELECT d.id,s.code||' / '||l.code AS label FROM docks d JOIN sites s ON s.id=d.site JOIN locations l ON l.id=d.location WHERE d.enabled=1"));select('direction','Flux',['inbound'=>'Entrée','outbound'=>'Sortie']);input('reference','Référence véhicule / arrivée');select('order','Commande (obligatoire pour sortie)',options($d,"SELECT id,ref AS label FROM orders WHERE status<>'shipped'"),false);input('starts','Début (UTC)','datetime-local');input('ends','Fin (UTC)','datetime-local');endform('Réserver le quai');
formstart('dock_arrive','Confirmer une arrivée');select('booking','Réservation prévue',options($d,"SELECT id,reference||' · '||starts AS label FROM dock_bookings WHERE state='planned' ORDER BY starts"));endform('Confirmer l’arrivée');
formstart('dock_finish','Clôturer un quai de réception');select('booking','Réception en cours',options($d,"SELECT id,reference AS label FROM dock_bookings WHERE state='arrived' AND direction='inbound'"));endform('Libérer le quai');
formstart('dock_cancel','Annuler un créneau non commencé');select('booking','Réservation prévue',options($d,"SELECT id,reference AS label FROM dock_bookings WHERE state='planned'"));endform('Annuler le créneau');?>
</div><?php endif;?>
<?php table($d,'Planning quai',"SELECT s.code,l.code,b.reference,b.direction,b.starts,b.ends,b.state FROM dock_bookings b JOIN sites s ON s.id=b.site JOIN docks d ON d.id=b.dock JOIN locations l ON l.id=d.location ORDER BY b.starts DESC LIMIT 500",['Site','Quai','Référence','Flux','Début UTC','Fin UTC','État']);
table($d,'Stock frais en attente de flux',"SELECT s.code,l.code,b.lpn,k.code,b.lot,b.expiry,b.qty,b.reserved FROM stock b JOIN sites s ON s.id=b.site JOIN locations l ON l.id=b.location JOIN skus k ON k.id=b.sku WHERE s.profile='fresh' AND b.qty>0 ORDER BY CASE WHEN b.expiry='' THEN 1 ELSE 0 END,b.expiry,b.received LIMIT 500",['Site','Emplacement','LPN','SKU','Lot','DLC','Quantité','Réservé']);
elseif($view==='tms'):?>
<p class="sub">Planification des véhicules et groupage des expéditions WMS. Le départ exige des expéditions confirmées et la charge ne peut pas dépasser la capacité déclarée.</p>
<div class="kpis"><?php card($d,'Véhicules','SELECT COUNT(*) FROM vehicles','Parc enregistré');card($d,'Tournées prévues',"SELECT COUNT(*) FROM trips WHERE state='planned'",'À charger');card($d,'En circulation',"SELECT COUNT(*) FROM trips WHERE state='departed'",'Départ confirmé');card($d,'Livrées',"SELECT COUNT(*) FROM trips WHERE state='delivered'",'Preuves enregistrées');?></div>
<?php if($write):?><div class="grid"><?php if($admin){formstart('vehicle','Enregistrer un véhicule');input('registration','Immatriculation');input('capacity_kg','Charge utile (kg)','number');endform('Créer le véhicule');}
formstart('trip','Planifier une tournée');select('site','Site',$sites);select('vehicle','Véhicule',options($d,"SELECT id,registration||' · '||capacity_kg||' kg' AS label FROM vehicles ORDER BY registration"));input('ref','Référence tournée');input('driver','Chauffeur / matricule');input('destination','Destination');input('planned','Départ prévu (UTC)','datetime-local');endform('Planifier');
formstart('trip_add','Affecter une expédition');select('trip','Tournée',options($d,"SELECT id,ref AS label FROM trips WHERE state='planned'"));select('order','Commande préparée ou expédiée',options($d,"SELECT id,ref AS label FROM orders WHERE status IN('picked','shipped') AND NOT EXISTS(SELECT 1 FROM trip_orders WHERE order_id=orders.id)"));input('weight_kg','Poids mesuré (kg)','number');endform('Affecter');
formstart('trip_depart','Confirmer le départ');select('trip','Tournée planifiée',options($d,"SELECT id,ref AS label FROM trips WHERE state='planned'"));endform('Confirmer le départ');
formstart('trip_deliver','Confirmer la livraison');select('trip','Tournée en circulation',options($d,"SELECT id,ref AS label FROM trips WHERE state='departed'"));input('proof','Référence preuve de livraison / BL');endform('Clôturer la tournée');
formstart('trip_cancel','Annuler une tournée non partie');select('trip','Tournée planifiée',options($d,"SELECT id,ref AS label FROM trips WHERE state='planned'"));endform('Annuler et libérer les commandes');?></div><?php endif;?>
<?php table($d,'Tournées',"SELECT t.ref,s.code,v.registration,t.driver,t.destination,t.planned,COALESCE((SELECT SUM(a.weight_kg) FROM trip_orders a WHERE a.trip_id=t.id),0),v.capacity_kg,t.state FROM trips t JOIN sites s ON s.id=t.site JOIN vehicles v ON v.id=t.vehicle ORDER BY t.id DESC LIMIT 500",['Tournée','Site','Véhicule','Chauffeur','Destination','Départ UTC','Charge kg','Capacité kg','État']);
table($d,'Expéditions affectées',"SELECT t.ref,o.ref,o.customer,a.weight_kg,o.status FROM trip_orders a JOIN trips t ON t.id=a.trip_id JOIN orders o ON o.id=a.order_id ORDER BY t.id DESC LIMIT 500",['Tournée','Commande','Client','Poids kg','État WMS']);
elseif($view==='integration'):?>
<p class="sub">Passerelle contractuelle ERP : réception de commandes multi-articles, consultation d’état et extraction incrémentale des expéditions. Aucun appel sortant à FreshLink.</p>
<div class="panel"><h3>État de la passerelle</h3><p><?= e((is_string(getenv('VITA_ERP_SECRET'))&&strlen((string)getenv('VITA_ERP_SECRET'))>=32&&getenv('VITA_ERP_SITE')&&getenv('VITA_ERP_ACTOR'))?'Configuration présente : qualification de l’intégration requise.':'Désactivée : configuration serveur et validation ERP requises.') ?></p><p class="mono">POST /?api=import_order · POST /?api=order_status · POST /?api=shipments</p><p>Signature HMAC-SHA256 · clé d’idempotence · horodatage UTC · isolation au site configuré.</p></div>
<?php table($d,'Imports ERP reçus',"SELECT r.created,s.code,r.request_id,o.ref,o.status FROM erp_receipts r JOIN sites s ON s.id=r.site JOIN orders o ON o.id=r.order_id ORDER BY r.created DESC LIMIT 500",['UTC','Site','Corrélation','Commande','État']);
elseif($view==='ledger'):?>
<p class="sub">Journal append-only : chaque mouvement et événement est daté et associé à un utilisateur.</p>
<?php table($d,'Mouvements de stock',"SELECT l.id,l.ts,u.email,s.code,b.lpn,l.kind,l.qty,l.detail FROM ledger l JOIN users u ON u.id=l.actor LEFT JOIN sites s ON s.id=l.site LEFT JOIN stock b ON b.id=l.stock_id ORDER BY l.id DESC LIMIT 500",['N°','UTC','Utilisateur','Site','LPN','Type','Variation','Détail']);table($d,'Événements métier',"SELECT e.id,e.ts,u.email,e.type,e.entity,e.detail FROM events e JOIN users u ON u.id=e.actor ORDER BY e.id DESC LIMIT 500",['N°','UTC','Utilisateur','Type','Entité','Détail']);
elseif($view==='admin'&&$admin):?>
<p class="sub">Comptes nominatifs : administrateur, opérateur ou lecture seule. Tous les comptes de cette instance consultent les mêmes sites.</p>
<div class="grid"><?php formstart('user','Créer un compte');input('email','Adresse email','email');input('password','Mot de passe initial (12 caractères min.)','password');select('role','Rôle',['operator'=>'Opérateur','viewer'=>'Lecture seule','admin'=>'Administrateur']);endform('Créer le compte');?></div><?php table($d,'Utilisateurs','SELECT email,role,active FROM users ORDER BY email',['Email','Rôle','Actif']);endif;?>
</main></div></div><?php endif;?></body></html>
