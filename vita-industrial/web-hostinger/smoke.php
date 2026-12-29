<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
define('VITA_TEST_ONLY',true);
define('VITA_DB_DIR',dirname(__DIR__,2).'/.vita-ops-qa-'.bin2hex(random_bytes(8)));
require __DIR__.'/operations.php';
function check(bool $success,string $label):void{if(!$success)throw new RuntimeException('FAIL '.$label);echo "PASS $label\n";}
function op(PDO $d,array $u,string $action,array $body):string{$_POST=$body+['request'=>keygen()];return action($d,$u,$action);}
$d=db();
q($d,"INSERT INTO users(email,pass,role) VALUES('qa@invalid.example','test','admin')");$u=['id'=>1,'role'=>'admin'];
op($d,$u,'site',['code'=>'DRY','name'=>'Entrepot test','profile'=>'dry']);
op($d,$u,'location',['site'=>1,'code'=>'A1','zone'=>'A','kind'=>'storage']);
op($d,$u,'sku',['code'=>'FEFO','name'=>'Produit frais','uom'=>'case','strategy'=>'FEFO']);
$early=date('Y-m-d',strtotime('+10 days'));$late=date('Y-m-d',strtotime('+30 days'));
foreach([['LATE',$late,8],['EARLY',$early,5]] as [$lpn,$exp,$qty])op($d,$u,'receive',['site'=>1,'location'=>1,'sku'=>1,'lot'=>$lpn,'lpn'=>$lpn,'expiry'=>$exp,'qty'=>$qty]);
check((int)$d->query('SELECT SUM(qty) FROM stock')->fetchColumn()===13,'reception persistante 13 colis');
for($i=1;$i<=2;$i++)op($d,$u,'order',['ref'=>'ORD'.$i,'site'=>1,'customer'=>'Client '.$i,'sku'=>1,'qty'=>7,'priority'=>3-$i,'cutoff'=>date('Y-m-d\TH:i',strtotime('+1 day'))]);
op($d,$u,'wave',['site'=>1,'limit'=>10]);
check((int)$d->query('SELECT reserved FROM stock WHERE lpn="EARLY"')->fetchColumn()===5,'FEFO choisit le lot precoce');
check((int)$d->query('SELECT reserved FROM stock WHERE lpn="LATE"')->fetchColumn()===2,'allocation FEFO du complement');
check($d->query("SELECT status FROM orders WHERE ref='ORD2'")->fetchColumn()==='short','rupture sans reservation partielle');
op($d,$u,'wave',['site'=>1,'limit'=>10]);
check((int)$d->query('SELECT SUM(reserved) FROM stock')->fetchColumn()===7,'absence de double reservation');
foreach(q($d,"SELECT t.id,b.lpn FROM tasks t JOIN stock b ON b.id=t.stock_id WHERE t.status='ready'")->fetchAll() as $t){op($d,$u,'claim',['task'=>$t['id'],'operator'=>'QA']);op($d,$u,'pick',['task'=>$t['id'],'lpn'=>$t['lpn']]);}
op($d,$u,'ship',['order'=>1]);
check((int)$d->query('SELECT SUM(qty) FROM stock')->fetchColumn()===6,'expedition deduit 7 colis');
check((int)$d->query('SELECT SUM(reserved) FROM stock')->fetchColumn()===0,'reservation liberee');
foreach([['A','IN','OUT'],['B','IN','ALT'],['C','ALT','OUT']] as [$code,$from,$to])op($d,$u,'equipment',['site'=>1,'code'=>$code,'kind'=>'convoyeur','source'=>$from,'target'=>$to]);
op($d,$u,'command',['site'=>1,'lpn'=>'QA-CARTON','source'=>'IN','target'=>'OUT']);op($d,$u,'dispatch',['site'=>1]);
check($d->query("SELECT code FROM equipment WHERE state='busy'")->fetchColumn()==='A','route directe');
op($d,$u,'fault',['equipment'=>1,'state'=>'jam']);op($d,$u,'dispatch',['site'=>1]);
check($d->query("SELECT code FROM equipment WHERE state='busy'")->fetchColumn()==='B','reroutage apres bourrage');
op($d,$u,'ack',['command'=>1,'result'=>'ACK']);
unset($d);$d=db();check($d->query('SELECT node FROM commands WHERE id=1')->fetchColumn()==='ALT','reprise depuis etat persistant');
op($d,$u,'dispatch',['site'=>1]);op($d,$u,'ack',['command'=>1,'result'=>'ACK']);
check($d->query('SELECT status FROM commands WHERE id=1')->fetchColumn()==='done','ACK destination');
try{$d->exec('UPDATE ledger SET qty=0');throw new RuntimeException('FAIL ledger');}catch(PDOException $ex){echo "PASS immutable ledger\n";}
$_POST=['request'=>keygen(),'code'=>'TEST','name'=>'Test idempotent','profile'=>'dry'];action($d,$u,'site');check(action($d,$u,'site')==='Opération déjà traitée (idempotente).','idempotence');
check((int)$d->query("SELECT COUNT(*) FROM sites WHERE code='TEST'")->fetchColumn()===1,'une seule ecriture');
unset($d);echo "ALL SMOKE CHECKS PASSED\n";
