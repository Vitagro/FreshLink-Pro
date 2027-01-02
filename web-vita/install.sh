set -euo pipefail
cd "$1"
root="$HOME/domains/vita-agro.com/public_html"
umask 077
stamp=$(basename "$1")
sites="agro fresh tech logi trad stores"
for site in $sites;do
 d="$root/$site"
 files="vita-guide.js contacts.js links-admin.js copy.js editor.js editor.css gallery.js field.js field.css index.html"
 extra=""
 case "$site" in
 agro) d="$root"; files="contacts.php links.json copy.php wording.json photos.php $files"; pictures="16 10 5 13 11 25 31 20 30 41 28 18 3 23";;
 fresh) pictures="13 11 25";;
 tech) pictures="31 20 30";;
 logi) pictures="41 13 23"; files="logi.js $files"; extra='<script defer data-vita-release src="/logi.js?v='"$stamp"'"></script>';;
 trad) pictures="28 18 3";;
 stores) pictures="23 3 11";;
 esac
 if [[ "$site" == agro || "$site" == fresh ]];then
  test -s "$d/vita-panel.php"
  files="figures.php vita.css vita.js $files"
  extra="<link data-vita-release rel=\"stylesheet\" href=\"/vita.css?v=$stamp\"><script defer data-vita-release src=\"/vita.js?v=$stamp\"></script>"
 fi
 for n in $pictures;do files="field-$n.webp $files";done
 first="https://vita-agro.com/photos.php?slot=$site-1"
 grep -q 'id="vac-invest"' "$d/index.html"
 mkdir "$site"
 echo "$d" > "$site/path"
 pages="about contact terms"
 if [[ "$site" == fresh ]];then pages="$pages fournisseur-restaurants";fi
 for page in $pages;do
  test -s "$d/$page.html"
  cp -p "$d/$page.html" "$site/$page.html"
  inject="<script defer data-copy-release data-vita-site=\"$site\" src=\"/vita-guide.js?v=$stamp\"></script><script defer data-copy-release src=\"/contacts.js?v=$stamp\"></script><script defer data-copy-release data-site=\"$site\" data-page=\"$page\" src=\"/copy.js?v=$stamp\"></script>"
  sed -e '/^<script defer data-copy-release /d' -e "s|<title>|\n$inject\n<title>|" "$site/$page.html" > "$site-$page.html"
  grep -q data-copy-release "$site-$page.html"
 done
 echo "$files" > "$site/files"
 echo "$pages" > "$site/pages"
 for f in $files;do
  if [[ "$f" != index.html ]];then test -s "$f";fi
  if [ -f "$d/$f" ];then cp -p "$d/$f" "$site/$f";fi
 done
 tags="<link data-vita-release rel=\"preload\" href=\"$first\" as=\"image\">$extra<link data-vita-release rel=\"stylesheet\" href=\"/field.css?v=$stamp\"><script defer data-vita-release src=\"/field.js?v=$stamp\"></script><script defer data-vita-release src=\"/gallery.js?v=$stamp\"></script>"
 tags="$tags<script defer data-vita-release data-vita-site=\"$site\" src=\"/vita-guide.js?v=$stamp\"></script><script defer data-vita-release src=\"/contacts.js?v=$stamp\"></script><link data-vita-release rel=\"stylesheet\" href=\"/editor.css?v=$stamp\"><script defer data-vita-release data-site=\"$site\" data-page=\"index\" src=\"/copy.js?v=$stamp\"></script><script defer data-vita-release data-site=\"$site\" src=\"/editor.js?v=$stamp\"></script><script defer data-vita-release data-site=\"$site\" src=\"/links-admin.js?v=$stamp\"></script>"
 sed -e '/^erpAutoSync();/d' -e '/data-vita-release/d' -e "s|</head>|\n$tags\n</head>|" -e "s|<section class=\"hero\" id=\"top\"[^>]*>|<section class=\"hero\" id=\"top\" data-business=\"$site\" style=\"--scene:url($first)\">|" "$site/index.html" > "$site.html"
 if [ "$site" = tech ];then
  sed -i 's@window.location.href=\x60mailto:${CONTACT_FORM_EMAIL}?cc=${CONTACT_FORM_CC}\&subject=@window.location.href=\x60${window.vitaFormTarget?.() || ("mailto:"+CONTACT_FORM_EMAIL+"?cc="+CONTACT_FORM_CC+"\\x26")}subject=@' "$site.html"
  grep -q 'window.vitaFormTarget' "$site.html"
 fi
 if [ "$site" = logi ];then
  sed -i -e 's@<title>[^<]*</title>@<title>Vita Logi | Transport de fruits et légumes à Casablanca</title>@' -e 's@<meta name="description" content="[^"]*">@<meta name="description" content="Vita Logi prépare des tournées en camionnettes hybrides ou électriques du marché aux commerçants, cafés, hôtels et restaurants de Casablanca.">@' "$site.html"
 fi
 grep -q data-vita-release "$site.html"
 grep -q "data-business=\"$site\"" "$site.html"
done
for site in $sites;do
 d=$(cat "$site/path")
 for f in $(cat "$site/files");do
  src=$f; if [ "$f" = index.html ];then src="$site.html";fi
  cp "$src" "$d/.vita-next-$f"
  chmod 644 "$d/.vita-next-$f"
  mv -f "$d/.vita-next-$f" "$d/$f"
 done
 for page in $(cat "$site/pages");do
  cp "$site-$page.html" "$d/.vita-next-$page.html"
  chmod 644 "$d/.vita-next-$page.html"
  mv -f "$d/.vita-next-$page.html" "$d/$page.html"
 done
done
