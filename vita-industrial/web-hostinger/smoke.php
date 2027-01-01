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
$oldToken=$d->query("SELECT token FROM wcs_dispatches WHERE status='sent'")->fetchColumn();op($d,$u,'fault',['equipment'=>1,'state'=>'jam']);op($d,$u,'dispatch',['site'=>1]);
check($d->query("SELECT code FROM equipment WHERE state='busy'")->fetchColumn()==='B','reroutage apres bourrage');
try{op($d,$u,'ack',['attempt_token'=>$oldToken,'result'=>'ACK']);throw new RuntimeException('FAIL old ACK');}catch(DomainException){echo "PASS stale ACK rejected\n";}
op($d,$u,'ack',['attempt_token'=>$d->query("SELECT token FROM wcs_dispatches WHERE status='sent'")->fetchColumn(),'result'=>'ACK']);
unset($d);$d=db();check($d->query('SELECT node FROM commands WHERE id=1')->fetchColumn()==='ALT','reprise depuis etat persistant');
op($d,$u,'dispatch',['site'=>1]);op($d,$u,'ack',['attempt_token'=>$d->query("SELECT token FROM wcs_dispatches WHERE status='sent'")->fetchColumn(),'result'=>'ACK']);
check($d->query('SELECT status FROM commands WHERE id=1')->fetchColumn()==='done','ACK destination');
try{$d->exec('UPDATE ledger SET qty=0');throw new RuntimeException('FAIL ledger');}catch(PDOException $ex){echo "PASS immutable ledger\n";}
$_POST=['request'=>keygen(),'code'=>'TEST','name'=>'Test idempotent','profile'=>'dry'];action($d,$u,'site');check(action($d,$u,'site')==='Opération déjà traitée (idempotente).','idempotence');
check((int)$d->query("SELECT COUNT(*) FROM sites WHERE code='TEST'")->fetchColumn()===1,'une seule ecriture');
// Multi-line atomic allocation and partial-pick recovery.
op($d,$u,'sku',['code'=>'SKU2','name'=>'Second article','uom'=>'case','strategy'=>'FIFO']);
op($d,$u,'receive',['site'=>1,'location'=>1,'sku'=>2,'lot'=>'B','lpn'=>'SKU2-A','expiry'=>$late,'qty'=>4]);
op($d,$u,'order_multi',['ref'=>'MULTI','site'=>1,'customer'=>'Client multi','lines'=>"FEFO;3\nSKU2;5",'priority'=>3,'cutoff'=>date('Y-m-d\TH:i',strtotime('+1 day'))]);
$mid=(int)$d->query("SELECT id FROM orders WHERE ref='MULTI'")->fetchColumn();
op($d,$u,'wave',['site'=>1,'limit'=>1]);
check((int)$d->query('SELECT SUM(reserved) FROM stock')->fetchColumn()===0,'multi-line stock short reserves nothing');
op($d,$u,'receive',['site'=>1,'location'=>1,'sku'=>2,'lot'=>'C','lpn'=>'SKU2-B','expiry'=>$late,'qty'=>1]);
op($d,$u,'wave',['site'=>1,'limit'=>1]);
check((int)$d->query('SELECT SUM(reserved) FROM stock')->fetchColumn()===8,'multi-line allocates full order');
$tasks=q($d,"SELECT t.id,b.lpn FROM tasks t JOIN stock b ON b.id=t.stock_id WHERE t.order_id=? AND t.status='ready' ORDER BY t.id",[$mid])->fetchAll();
op($d,$u,'claim',['task'=>$tasks[0]['id'],'operator'=>'QA']);op($d,$u,'pick',['task'=>$tasks[0]['id'],'lpn'=>$tasks[0]['lpn']]);
op($d,$u,'exception',['task'=>$tasks[1]['id'],'reason'=>'Test incident après prélèvement partiel']);
check((int)$d->query('SELECT SUM(reserved) FROM stock')->fetchColumn()===3,'only already picked stock remains reserved');
op($d,$u,'wave',['site'=>1,'limit'=>1]);
check((int)$d->query('SELECT SUM(reserved) FROM stock')->fetchColumn()===8,'replan remaining quantities only');
foreach(q($d,"SELECT t.id,b.lpn FROM tasks t JOIN stock b ON b.id=t.stock_id WHERE t.order_id=? AND t.status='ready'",[$mid])->fetchAll() as $t){op($d,$u,'claim',['task'=>$t['id'],'operator'=>'QA']);op($d,$u,'pick',['task'=>$t['id'],'lpn'=>$t['lpn']]);}
check(one($d,'SELECT status FROM orders WHERE id=?',[$mid])['status']==='picked','multi-line order picked');
// Schedule and transport invariants.
op($d,$u,'location',['site'=>1,'code'=>'DOCK1','zone'=>'D','kind'=>'dock']);op($d,$u,'dock',['location'=>2]);
$from=date('Y-m-d\TH:i',strtotime('+2 hours'));$to=date('Y-m-d\TH:i',strtotime('+3 hours'));
op($d,$u,'dock_book',['dock'=>1,'direction'=>'outbound','reference'=>'OUT','order'=>$mid,'starts'=>$from,'ends'=>$to]);
try{op($d,$u,'dock_book',['dock'=>1,'direction'=>'inbound','reference'=>'IN','starts'=>$from,'ends'=>$to]);throw new RuntimeException('FAIL overlap');}catch(DomainException){echo "PASS overlapping dock slot rejected\n";}
try{op($d,$u,'ship',['order'=>$mid]);throw new RuntimeException('FAIL arrival');}catch(DomainException){echo "PASS shipment requires booked dock arrival\n";}
op($d,$u,'dock_arrive',['booking'=>1]);
op($d,$u,'vehicle',['registration'=>'QA-001','capacity_kg'=>100]);
op($d,$u,'trip',['site'=>1,'vehicle'=>1,'ref'=>'QA-TRIP','driver'=>'QA','destination'=>'TEST','planned'=>$from]);
try{op($d,$u,'trip_add',['trip'=>1,'order'=>$mid,'weight_kg'=>101]);throw new RuntimeException('FAIL capacity');}catch(DomainException){echo "PASS vehicle capacity enforced\n";}
op($d,$u,'trip_add',['trip'=>1,'order'=>$mid,'weight_kg'=>100]);
try{op($d,$u,'trip_depart',['trip'=>1]);throw new RuntimeException('FAIL early departure');}catch(DomainException){echo "PASS departure blocked before WMS shipment\n";}
op($d,$u,'ship',['order'=>$mid]);check($d->query('SELECT state FROM dock_bookings WHERE id=1')->fetchColumn()==='closed','ship closes dock');
op($d,$u,'trip_depart',['trip'=>1]);op($d,$u,'trip_deliver',['trip'=>1,'proof'=>'BL-QA']);
check($d->query('SELECT state FROM trips WHERE id=1')->fetchColumn()==='delivered','transport lifecycle');
// Signed ERP contract, idempotency, site read boundary.
$body=['ref'=>'ERP-QA','customer'=>'Test client','priority'=>1,'cutoff'=>date('Y-m-d\TH:i',strtotime('+1 day')),'lines'=>[['sku'=>'FEFO','qty'=>1],['sku'=>'SKU2','qty'=>2]]];
$raw=json_encode($body,JSON_THROW_ON_ERROR);$rid='qa-erp-request-0001';$secret=bin2hex(random_bytes(32));$ts=(string)time();
$sig=hash_hmac('sha256',$ts."\nPOST\nimport_order\n".$rid."\n".hash('sha256',$raw),$secret);
erp_auth($secret,'import_order',$raw,$ts,$rid,$sig,time());
try{erp_auth($secret,'import_order',$raw.' ',$ts,$rid,$sig,time());throw new RuntimeException('FAIL modified body');}catch(DomainException){echo "PASS tampered signed payload rejected\n";}
$i1=erp_import($d,1,1,$rid,$raw,$body);$i2=erp_import($d,1,1,$rid,$raw,$body);
check(!$i1['duplicate']&&$i2['duplicate']&&$i1['order_id']===$i2['order_id'],'ERP request idempotency');
try{erp_import($d,1,1,$rid,$raw.' ',$body);throw new RuntimeException('FAIL changed duplicate body');}catch(DomainException){echo "PASS idempotency key cannot change payload\n";}
check(count(erp_read($d,1,'order_status',['ref'=>'ERP-QA'])['lines'])===2,'ERP status returns both lines');
try{erp_read($d,2,'order_status',['ref'=>'ERP-QA']);throw new RuntimeException('FAIL site scope');}catch(DomainException){echo "PASS ERP site isolation\n";}
$ship=erp_read($d,1,'shipments',['after'=>0]);check(count($ship['shipments'])>=4,'ERP shipment ledger cursor');
check(count(erp_read($d,1,'shipments',['after'=>$ship['next_cursor']])['shipments'])===0,'ERP incremental cursor');
// Timeout and attempt fencing.
op($d,$u,'fault',['equipment'=>1,'state'=>'ready']);op($d,$u,'command',['site'=>1,'lpn'=>'TIMEOUT-QA','source'=>'IN','target'=>'OUT']);op($d,$u,'dispatch',['site'=>1]);
$old=$d->query("SELECT token FROM wcs_dispatches WHERE status='sent'")->fetchColumn();
q($d,"UPDATE wcs_dispatches SET sent_at=datetime('now','-61 seconds') WHERE token=?",[$old]);op($d,$u,'dispatch',['site'=>1]);
check(one($d,'SELECT status FROM wcs_dispatches WHERE token=?',[$old])['status']==='timeout','WCS timeout recorded');
try{op($d,$u,'ack',['attempt_token'=>$old,'result'=>'ACK']);throw new RuntimeException('FAIL timeout ACK');}catch(DomainException){echo "PASS timeout ACK rejected\n";}
op($d,$u,'ack',['attempt_token'=>$d->query("SELECT token FROM wcs_dispatches WHERE status='sent'")->fetchColumn(),'result'=>'ACK']);
check(one($d,"SELECT status FROM commands WHERE lpn='TIMEOUT-QA'")['status']==='done','WCS reissued command reaches target');
unset($d);echo "ALL SMOKE CHECKS PASSED\n";
