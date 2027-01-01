<?php
ini_set('display_errors','0');
header('Cache-Control: no-store');
header('Content-Type: application/json');
header('X-Content-Type-Options: nosniff');
function failCode($n){http_response_code($n);exit;}
$root=basename(__DIR__)==='fresh'?dirname(__DIR__):__DIR__;
$dir=dirname($root).'/vita-figures';
if(!is_dir($dir)&&!@mkdir($dir,0700)&&!is_dir($dir))failCode(503);
function readData($name){
 global $dir;
 return json_decode(@file_get_contents("$dir/$name.json")?:'null',true);
}
function putData($name,$value){
 global $dir;
 $tmp=tempnam($dir,'new');
 if(!$tmp||!file_put_contents($tmp,json_encode($value))||!rename($tmp,"$dir/$name.json"))failCode(503);
}
$defaults=['daily'=>2,'monthly'=>52,'clients'=>23,'otif'=>98];
function validateNumbers($data,$erp=false){
 global $defaults;
 $result=[];
 foreach($defaults as $id=>$unused){
  $v=$data[$id]??null;
  if($erp&&is_string($v)){
   $suffix=$id==='otif'?'%':($id==='clients'?'':'[tT]');
   if(!preg_match('/^([0-9]+(?:[.,][0-9]{1,3})?)\s*'.$suffix.'$/D',trim($v),$m))return null;
   $v=(float)str_replace(',','.',$m[1]);
  }
  if(!(is_int($v)||is_float($v))||!is_finite($v)||$v<0||$v>($id==='otif'?100:99999999)||($id==='clients'&&floor($v)!=$v))return null;
  $result[$id]=$v;
 }
 return $result;
}
function snapshot(){
 $now=time();
 $old=readData('cache');
 if(($old['attempt']??0)>$now-300)return $old;
 $new=['attempt'=>$now,'values'=>$old['values']??null,'time'=>$old['time']??0,'error'=>true];
 if(function_exists('curl_init')){
  $ch=curl_init('https://erp.vita-agro.com/api/ext/public-stats');
  curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>5,CURLOPT_FAILONERROR=>true]);
  $data=json_decode(curl_exec($ch)?:'null',true);
  $t=strtotime($data['generatedAt']??'')?:0;
  if(($data['ok']??false)===true&&abs($now-$t)<900&&($v=validateNumbers($data['fresh']??[],true))){
   $new=['attempt'=>$now,'values'=>$v,'time'=>$t,'error'=>false];
  }
 }
 putData('cache',$new);
 return $new;
}
$post=$_SERVER['REQUEST_METHOD']==='POST';
if($post){
 if(($_SERVER['CONTENT_LENGTH']??0)>1200)failCode(413);
 ob_start();
 (static function(){require __DIR__.'/vita-panel.php';})();
 $out=ob_get_clean();
 if(strpos($out,'/*VITA*/')!==0||http_response_code()!==200)failCode(403);
 header('Content-Type: application/json');
 $body=json_decode(file_get_contents('php://input'),true);
}elseif($_SERVER['REQUEST_METHOD']!=='GET')failCode(405);
$fp=fopen("$dir/lock",'c');
if(!$fp||!flock($fp,LOCK_EX))failCode(503);
$c=readData('config')??['manual'=>$defaults,'auto'=>[],'hidden'=>[],'version'=>0];
if($post&&($body['action']??'')==='save'){
 if(($body['version']??null)!==$c['version'])failCode(409);
 $v=validateNumbers($body['manual']??[]);
 if(!$v)failCode(422);
 foreach(['auto','hidden'] as $k){
  if(!is_array($body[$k]??null)||array_diff($body[$k],array_keys($defaults)))failCode(422);
 }
 if(array_diff($body['auto'],$c['auto'])&&snapshot()['error'])failCode(503);
 $c=['manual'=>$v,'auto'=>array_values($body['auto']),'hidden'=>array_values($body['hidden']),'version'=>$c['version']+1];
 putData('config',$c);
}
$erp=($post||$c['auto'])?snapshot():null;
$res=[];
foreach($c['manual'] as $id=>$v){
 if(in_array($id,$c['hidden'],true))continue;
 $source='manual';
 if(in_array($id,$c['auto'],true)){
  if(($erp['time']??0)>time()-86400){
   $v=$erp['values'][$id];$source=$erp['error']?'cached':'erp';
  }else $source='fallback';
 }
 $res[$id]=[$v,$source];
}
echo json_encode(['public'=>$res,'time'=>$c['auto']?$erp['time']:0]+($post?['config'=>$c,'preview'=>$erp]:[]));
