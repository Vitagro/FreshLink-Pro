<?php
ini_set('display_errors','0');
header('Content-Type: application/json; charset=UTF-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
function stopCopy($code){http_response_code($code);exit;}
$write=$_SERVER['REQUEST_METHOD']==='POST';
$doc=$_GET['doc']??'';
if(!is_string($doc))stopCopy(400);
if($write){
 if(!in_array($_SERVER['HTTP_ORIGIN']??'',['https://vita-agro.com','https://www.vita-agro.com'],true)||($_SERVER['CONTENT_TYPE']??'')!=='application/json')stopCopy(403);
 if(($_SERVER['CONTENT_LENGTH']??0)>600000)stopCopy(413);
 session_name('VitaText');
 session_set_cookie_params(['lifetime'=>0,'path'=>'/copy.php','secure'=>true,'httponly'=>true,'samesite'=>'Strict']);
 ini_set('session.use_strict_mode','1');
 session_start();
 if($doc===''){
  if(($_SERVER['CONTENT_LENGTH']??0)>1200)stopCopy(413);
  ob_start();
  (static function(){require __DIR__.'/vita-panel.php';})();
  $js=ob_get_clean();
  if(strpos($js,'/*VITA*/')!==0||http_response_code()!==200)stopCopy(403);
  header('Content-Type: application/json; charset=UTF-8');
  session_regenerate_id(true);
  $_SESSION['copyKey']=bin2hex(random_bytes(24));
  $_SESSION['until']=time()+3600;
  echo json_encode(['token'=>$_SESSION['copyKey']]);exit;
 }
 if(($_SESSION['until']??0)<time()||!hash_equals($_SESSION['copyKey'],$_SERVER['HTTP_X_VITA_TEXT']??''))stopCopy(401);
 if($doc==='logout'){session_destroy();echo '{}';exit;}
 $body=json_decode(file_get_contents('php://input'),true);
 if(!is_array($body))stopCopy(400);
}else{
 if($_SERVER['REQUEST_METHOD']!=='GET')stopCopy(405);
 header('Access-Control-Allow-Origin: *');
}
define('VITA_LINKS',true);
require __DIR__.'/contacts.php';
if($write&&substr($doc,0,6)==='links-')editContacts(substr($doc,6),$body);
$catalog=json_decode(file_get_contents(__DIR__.'/wording.json'),true);
if(!isset($catalog[$doc]))stopCopy(404);
$rows=$catalog[$doc];
$dir=dirname(__DIR__).'/vita-texts';
$file=$dir.'/'.$doc.'.json';
if($write){
 if(!is_dir($dir)&&!@mkdir($dir,0700)&&!is_dir($dir))stopCopy(503);
 $lock=fopen($dir.'/lock','c');
 if(!$lock||!flock($lock,LOCK_EX))stopCopy(503);
}
$state=is_file($file)?json_decode(file_get_contents($file),true):['version'=>0,'fr'=>[],'en'=>[]];
if(!is_array($state)||!isset($state['version']))stopCopy(503);
if($write&&($body['action']??'')==='save'){
 if($state['version']!==($body['version']??null))stopCopy(409);
 $next=['version'=>$state['version']+1];
 foreach(['fr','en'] as $i=>$lang){
  $posted=$body['values'][$lang]??null;
  if(!is_array($posted))stopCopy(422);
  $allowed=array_column($rows,4+$i,$i);
  $next[$lang]=[];
  foreach($posted as $key=>$text){
   if(!isset($allowed[$key])||!is_string($text)||trim($text)===''||strlen($text)>16000||preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F]/',$text))stopCopy(422);
   if(trim($text)!==$allowed[$key])$next[$lang][$key]=trim($text);
  }
 }
 $tmp=tempnam($dir,'save');
 $encoded=json_encode($next,JSON_UNESCAPED_UNICODE);
 if(!$tmp||!$encoded||file_put_contents($tmp,$encoded)!==strlen($encoded))stopCopy(503);
 if(is_file($file)&&!copy($file,$dir.'/'.$doc.'.previous.json'))stopCopy(503);
 if(!rename($tmp,$file))stopCopy(503);
 $state=$next;
}
if($write){
 echo json_encode(['rows'=>$rows,'version'=>$state['version'],'values'=>['fr'=>(object)$state['fr'],'en'=>(object)$state['en']]],JSON_UNESCAPED_UNICODE);exit;
}
foreach($rows as $row){
 if(!empty($row[6])&&!isset($state['en'][$row[1]]))$state['en'][$row[1]]=$row[5];
}
if(substr($doc,-6)!=='-index'){
 foreach(['fr','en'] as $i=>$lang)$state[$lang]+=array_column($rows,4+$i,$i);
}
[$siteName,$pageName]=explode('-',$doc,2);
$linkState=contactRead($siteName);
$dest=[];
foreach($linkState['buttons'] as $id=>$pair)if(strpos($id,$pageName.'|')===0)$dest[$id]=$pair;
echo json_encode(['links'=>['contacts'=>(object)$linkState['contacts'],'buttons'=>(object)$dest],'values'=>['fr'=>(object)$state['fr'],'en'=>(object)$state['en']]],JSON_UNESCAPED_UNICODE);
