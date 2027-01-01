<?php
if(!defined('VITA_LINKS')){http_response_code(404);exit;}
function contactFile($site){
 if(!in_array($site,['agro','fresh','tech','logi','trad','stores'],true))stopCopy(404);
 return dirname(__DIR__).'/vita-texts/links-'.$site.'.json';
}
function contactRead($site){
 $file=contactFile($site);
 $state=is_file($file)?json_decode(file_get_contents($file),true):['version'=>0,'contacts'=>[],'buttons'=>[]];
 if(!isset($state['version'],$state['contacts'],$state['buttons']))stopCopy(503);
 return $state;
}
function validWebLink($s){
 if(!preg_match('~^https://~i',$s)||!filter_var($s,FILTER_VALIDATE_URL)||preg_match('/[\s\\\\]/',$s))return false;
 $p=parse_url($s);
 return !empty($p['host'])&&!isset($p['user'])&&!isset($p['pass']);
}
function validNumber($s){
 return preg_match('/^\+?[0-9 ()-]+$/D',$s)&&preg_match('/^[1-9]\d{6,14}$/D',preg_replace('/\D/','',$s));
}
function validDestination($s){
 if(strlen($s)>2048||preg_match('/[\x00-\x20\x7f\\\\]|%0[ad]/i',$s))return false;
 if(validWebLink($s)||preg_match('~^/(?!/)|^#[a-zA-Z0-9_-]+$~D',$s))return true;
 if(substr($s,0,7)==='mailto:')return filter_var(substr($s,7),FILTER_VALIDATE_EMAIL)!==false;
 return preg_match('/^tel:\+[1-9]\d{6,14}$/D',$s);
}
function editContacts($site,$body){
 $file=contactFile($site);
 $map=json_decode(file_get_contents(__DIR__.'/links.json'),true)[$site]??null;
 if(!$map)stopCopy(503);
 $dir=dirname($file);
 if(!is_dir($dir)&&!@mkdir($dir,0700)&&!is_dir($dir))stopCopy(503);
 $fp=fopen($dir.'/lock','c');
 if(!$fp||!flock($fp,LOCK_EX))stopCopy(503);
 $state=contactRead($site);
 if(($body['action']??'')==='save'){
  if(($body['version']??null)!==$state['version'])stopCopy(409);
  if(!is_array($body['contacts']??null)||!is_array($body['buttons']??null))stopCopy(422);
  foreach($body['contacts'] as $k=>$v){
   if(!is_string($v)||strlen($v)>2048||trim($v)!==$v)stopCopy(422);
   if(in_array($k,['email','secondary','cc'],true)){
    if($v===''&&$k==='cc')continue;
    if(!filter_var($v,FILTER_VALIDATE_EMAIL)||preg_match('/[?#%&]/',$v))stopCopy(422);
   }elseif(in_array($k,['phone','mobile','whatsapp'],true)){
    if($v!==''&&!validNumber($v))stopCopy(422);
   }elseif(in_array($k,['linkedin','facebook','instagram','youtube','tiktok','x','extra'],true)){
    if($v!==''&&!validWebLink($v))stopCopy(422);
   }elseif(!in_array($k,['messageFr','messageEn'],true)||strlen($v)>1200)stopCopy(422);
  }
  foreach($body['buttons'] as $id=>$pair){
   if(!isset($map[$id])||!is_array($pair))stopCopy(422);
   foreach($pair as $lang=>$s){
    if(!in_array($lang,['fr','en'],true)||!is_string($s)||!validDestination($s))stopCopy(422);
   }
  }
  $next=['version'=>$state['version']+1,'contacts'=>$body['contacts'],'buttons'=>$body['buttons']];
  $data=json_encode($next,JSON_UNESCAPED_UNICODE);
  $tmp=tempnam($dir,'dest');
  if(!$data||!$tmp||file_put_contents($tmp,$data)!==strlen($data))stopCopy(503);
  if(is_file($file)&&!copy($file,$file.'.previous'))stopCopy(503);
  if(!rename($tmp,$file))stopCopy(503);
  $state=$next;
 }
 echo json_encode(['catalog'=>$map,'version'=>$state['version'],'contacts'=>(object)$state['contacts'],'buttons'=>(object)$state['buttons']],JSON_UNESCAPED_UNICODE);
 exit;
}
