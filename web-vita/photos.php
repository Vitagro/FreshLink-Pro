<?php
ini_set('display_errors','0');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, no-store');
header('Content-Type: application/json');
function rejectPhoto($code){http_response_code($code);exit;}
$catalog=['agro'=>[16,10,5],'fresh'=>[13,11,25],'tech'=>[31,20,30],'logi'=>[41,13,23],'trad'=>[28,18,3],'stores'=>[23,3,11]];
$folder=dirname(__DIR__).'/vita-photos';
$slot=$_GET['slot']??'';
if(!is_string($slot))rejectPhoto(400);
if($slot!==''){
 if(!preg_match('/^(agro|fresh|tech|logi|trad|stores)-([123])$/D',$slot,$m))rejectPhoto(404);
 $original=__DIR__.'/field-'.$catalog[$m[1]][$m[2]-1].'.webp';
 $custom=$folder.'/'.$slot.'.jpg';
}
if($_SERVER['REQUEST_METHOD']==='GET'){
 if(!$slot)rejectPhoto(404);
 $path=is_file($custom)?$custom:$original;
 $file=@fopen($path,'rb');
 if(!$file)rejectPhoto(404);
 $tag='"'.hash('sha256',json_encode(fstat($file)).$slot).'"';
 header('Cache-Control: public, no-cache, must-revalidate');
 header('ETag: '.$tag);
 if(($_SERVER['HTTP_IF_NONE_MATCH']??'')===$tag){http_response_code(304);exit;}
 header('Content-Type: '.($path===$original?'image/webp':'image/jpeg'));
 header('Content-Length: '.fstat($file)['size']);
 fpassthru($file);exit;
}
if($_SERVER['REQUEST_METHOD']!=='POST'||!in_array($_SERVER['HTTP_ORIGIN']??'',['https://vita-agro.com','https://www.vita-agro.com'],true))rejectPhoto(403);
if(($_SERVER['CONTENT_LENGTH']??0)>5500000)rejectPhoto(413);
session_name('VitaGallery');
session_set_cookie_params(['lifetime'=>0,'path'=>'/photos.php','secure'=>true,'httponly'=>true,'samesite'=>'Strict']);
ini_set('session.use_strict_mode','1');
session_start();
if(!$slot){
 if(($_SERVER['CONTENT_TYPE']??'')!=='application/json'||($_SERVER['CONTENT_LENGTH']??0)>1200)rejectPhoto(400);
 ob_start();
 (static function(){require __DIR__.'/vita-panel.php';})();
 $js=ob_get_clean();
 if(strpos($js,'/*VITA*/')!==0||http_response_code()!==200)rejectPhoto(403);
 header('Content-Type: application/json');
 session_regenerate_id(true);
 $_SESSION['gallery']=bin2hex(random_bytes(24));
 $_SESSION['until']=time()+1800;
 echo json_encode(['token'=>$_SESSION['gallery'],'ready'=>function_exists('imagecreatefromjpeg')&&function_exists('imagejpeg')]);exit;
}
if(($_SESSION['until']??0)<time()||!hash_equals($_SESSION['gallery'],$_SERVER['HTTP_X_VITA_GALLERY']??''))rejectPhoto(401);
if(($_POST['action']??'')==='logout'){session_destroy();echo '{}';exit;}
if(!is_dir($folder)&&!@mkdir($folder,0700)&&!is_dir($folder))rejectPhoto(503);
$lock=fopen($folder.'/lock','c');
if(!$lock||!flock($lock,LOCK_EX))rejectPhoto(503);
$action=$_POST['action']??'';
if($action==='replace'){
 $file=$_FILES['photo']??[];
 if(($file['error']??1)!==UPLOAD_ERR_OK||!is_uploaded_file($file['tmp_name']))rejectPhoto(413);
 $size=@getimagesize($file['tmp_name']);
 if(!$size||$size[2]!==IMAGETYPE_JPEG||$size[0]>2400||$size[1]>2400||$size[0]<300||$size[1]<180)rejectPhoto(422);
 $img=@imagecreatefromjpeg($file['tmp_name']);
 if(!$img)rejectPhoto(422);
 $tmp=tempnam($folder,'new');
 if(!$tmp||!imagejpeg($img,$tmp,87)||!filesize($tmp))rejectPhoto(503);
}elseif($action!=='restore')rejectPhoto(400);
if(is_file($custom)&&!copy($custom,$folder.'/'.$slot.'.previous.jpg'))rejectPhoto(503);
if($action==='replace'){
 if(!rename($tmp,$custom))rejectPhoto(503);
}elseif(is_file($custom)&&!unlink($custom))rejectPhoto(503);
echo '{"ok":true}';
