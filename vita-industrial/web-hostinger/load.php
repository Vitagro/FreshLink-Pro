<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
define('VITA_TEST_ONLY',true);
$base=dirname(__DIR__,2);
$mode=$argv[1]??'run';
if(in_array($mode,['alloc-worker','crash-worker'],true)){
    $dir=$argv[2]??'';
    if(dirname($dir)!==$base||!preg_match('/^\.vita-ops-load-[a-f0-9]{16}$/D',basename($dir)))exit(2);
    define('VITA_DB_DIR',$dir);require __DIR__.'/operations.php';$d=db();$u=['id'=>1,'role'=>'admin'];
    if($mode==='alloc-worker'){
        $deadline=microtime(true)+10;while(!is_file($dir.'/start')){if(microtime(true)>$deadline)exit(3);usleep(10000);}
        $_POST=['request'=>keygen(),'site'=>1,'limit'=>1];action($d,$u,'wave');echo "WORKER OK\n";exit;
    }
    $d->exec('BEGIN IMMEDIATE');q($d,'UPDATE stock SET qty=qty+1 WHERE id=1');file_put_contents($dir.'/crash-ready','1');sleep(30);$d->exec('COMMIT');exit(4);
}
if($mode!=='run')exit(2);
define('VITA_DB_DIR',$base.'/.vita-ops-load-'.bin2hex(random_bytes(8)));require __DIR__.'/operations.php';
$n=isset($argv[2])?filter_var($argv[2],FILTER_VALIDATE_INT):50;if($n===false||$n<1||$n>500)throw new RuntimeException('Usage: php load.php run [1..500]');
$d=db();q($d,"INSERT INTO users(email,pass,role) VALUES('load@invalid.example','test','admin')");$u=['id'=>1,'role'=>'admin'];
function runop(PDO $d,array $u,string $act,array $body):string{$_POST=$body+['request'=>keygen()];return action($d,$u,$act);}
function ensure(bool $ok,string $text):void{if(!$ok)throw new RuntimeException('FAIL '.$text);echo "PASS ".$text."\n";}
function starter(string $mode):array{
    if(!function_exists('proc_open'))throw new RuntimeException('proc_open required for concurrency/crash test');
    $spec=[0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']];$pipes=[];$proc=proc_open([PHP_BINARY,__FILE__,$mode,VITA_DB_DIR],$spec,$pipes);if(!is_resource($proc))throw new RuntimeException('Cannot start worker');fclose($pipes[0]);return [$proc,$pipes];
}
function finish(array $worker):string{[$p,$pipes]=$worker;stream_set_timeout($pipes[1],15);$out=stream_get_contents($pipes[1]);$err=stream_get_contents($pipes[2]);fclose($pipes[1]);fclose($pipes[2]);$code=proc_close($p);if($code!==0)throw new RuntimeException('Worker failed: '.$code.' '.$err);return (string)$out;}
runop($d,$u,'site',['code'=>'CONC','name'=>'Concurrency QA','profile'=>'dry']);
runop($d,$u,'location',['site'=>1,'code'=>'A','zone'=>'A','kind'=>'storage']);
runop($d,$u,'sku',['code'=>'A','name'=>'Test','uom'=>'case','strategy'=>'FIFO']);
runop($d,$u,'receive',['site'=>1,'location'=>1,'sku'=>1,'lot'=>'A','lpn'=>'C-1','qty'=>10,'expiry'=>'']);
$cutoff=date('Y-m-d\TH:i',strtotime('+1 day'));
foreach(['CONC-1','CONC-2'] as $ref)runop($d,$u,'order',['ref'=>$ref,'customer'=>'QA','site'=>1,'sku'=>1,'qty'=>7,'priority'=>2,'cutoff'=>$cutoff]);
$w1=starter('alloc-worker');$w2=starter('alloc-worker');file_put_contents(VITA_DB_DIR.'/start','1');
ensure(str_contains(finish($w1),'WORKER OK')&&str_contains(finish($w2),'WORKER OK'),'two independent workers completed');
ensure((int)$d->query('SELECT SUM(reserved) FROM stock')->fetchColumn()===7,'concurrent double allocation prevented');
ensure((int)$d->query("SELECT COUNT(*) FROM orders WHERE status='allocated'")->fetchColumn()===1,'only one order allocated');
$cr=starter('crash-worker');$deadline=microtime(true)+10;while(!is_file(VITA_DB_DIR.'/crash-ready')){if(microtime(true)>$deadline){proc_terminate($cr[0],9);throw new RuntimeException('worker did not enter transaction');}usleep(10000);}
proc_terminate($cr[0],9);foreach([1,2] as $i)fclose($cr[1][$i]);proc_close($cr[0]);unset($d);$d=db();
ensure((int)$d->query('SELECT qty FROM stock WHERE id=1')->fetchColumn()===10,'uncommitted worker write rolled back after crash');
// Isolated measured flow. Never use the production database.
runop($d,$u,'site',['code'=>'LOAD','name'=>'Load QA','profile'=>'fresh']);
runop($d,$u,'location',['site'=>2,'code'=>'X','zone'=>'X','kind'=>'crossdock']);
runop($d,$u,'equipment',['site'=>2,'code'=>'SORT','kind'=>'trieur','source'=>'IN','target'=>'OUT']);
$lat=[];$errors=0;$total=0;
function measure(callable $op):void{global $lat,$errors,$total;$t=hrtime(true);$total++;try{$op();}catch(Throwable $x){$errors++;fwrite(STDERR,$x->getMessage()."\n");}$lat[]=(hrtime(true)-$t)/1e6;}
for($i=1;$i<=$n;$i++){
    $lpn='LOAD-'.$i;
    measure(fn()=>runop($d,$u,'receive',['site'=>2,'location'=>2,'sku'=>1,'lot'=>'LOAD','lpn'=>$lpn,'qty'=>1,'expiry'=>date('Y-m-d',strtotime('+30 days'))]));
    measure(fn()=>runop($d,$u,'order',['ref'=>$lpn,'customer'=>'QA','site'=>2,'sku'=>1,'qty'=>1,'priority'=>2,'cutoff'=>$cutoff]));
}
measure(fn()=>runop($d,$u,'wave',['site'=>2,'limit'=>$n]));
foreach(q($d,"SELECT t.id,t.order_id,b.lpn FROM tasks t JOIN stock b ON b.id=t.stock_id JOIN orders o ON o.id=t.order_id WHERE o.site=2 AND t.status='ready' ORDER BY t.id")->fetchAll() as $t){
    measure(fn()=>runop($d,$u,'claim',['task'=>$t['id'],'operator'=>'QA']));measure(fn()=>runop($d,$u,'pick',['task'=>$t['id'],'lpn'=>$t['lpn']]));measure(fn()=>runop($d,$u,'ship',['order'=>$t['order_id']]));
    measure(fn()=>runop($d,$u,'command',['site'=>2,'lpn'=>$t['lpn'],'source'=>'IN','target'=>'OUT']));
    measure(fn()=>runop($d,$u,'dispatch',['site'=>2]));
    $token=q($d,"SELECT x.token FROM wcs_dispatches x JOIN commands c ON c.id=x.command_id WHERE x.status='sent' AND c.site=2")->fetchColumn();
    if($token)measure(fn()=>runop($d,$u,'ack',['attempt_token'=>$token,'result'=>'ACK']));else{$errors++;$total++;}
}
sort($lat,SORT_NUMERIC);$pct=fn(float $p)=>$lat[max(0,(int)ceil(count($lat)*$p)-1)]??0;
printf("operations=%d errors=%d error_rate=%.3f%% p50=%.3fms p95=%.3fms p99=%.3fms\n",$total,$errors,100*$errors/max(1,$total),$pct(.50),$pct(.95),$pct(.99));
ensure((int)$d->query("SELECT COUNT(*) FROM orders WHERE site=2 AND status='shipped'")->fetchColumn()===$n,'all load orders shipped');
ensure((int)$d->query("SELECT COUNT(*) FROM commands WHERE site=2 AND status='done'")->fetchColumn()===$n,'all load sort commands completed');
ensure($errors===0,'no operation errors');echo "Database isolated at ".VITA_DB_DIR."\n";
