set -euo pipefail
cd "$1"
root="$HOME/domains/vita-agro.com/public_html"
umask 077
stamp=$(basename "$1")
sites="agro fresh tech logi trad stores"
for site in $sites;do
 d="$root/$site"
 files="field.js field.css index.html"
 extra=""
 case "$site" in
 agro) d="$root"; pictures="16 10 5 13 31 28 23";;
 fresh) pictures="13 11 25";;
 tech) pictures="31 20 30";;
 logi) pictures="5 27 28";;
 trad) pictures="28 18 3";;
 stores) pictures="23 3 11";;
 esac
 if [[ "$site" == agro || "$site" == fresh ]];then
  test -s "$d/vita-panel.php"
  files="figures.php vita.css vita.js $files"
  extra="<link data-vita-release rel=\"stylesheet\" href=\"/vita.css?v=$stamp\"><script defer data-vita-release src=\"/vita.js?v=$stamp\"></script>"
 fi
 for n in $pictures;do files="field-$n.webp $files";done
 first=${pictures%% *}
 grep -q 'id="vac-invest"' "$d/index.html"
 mkdir "$site"
 echo "$d" > "$site/path"
 echo "$files" > "$site/files"
 for f in $files;do
  if [[ "$f" != index.html ]];then test -s "$f";fi
  if [ -f "$d/$f" ];then cp -p "$d/$f" "$site/$f";fi
 done
 tags="<link data-vita-release rel=\"preload\" href=\"/field-$first.webp\" as=\"image\">$extra<link data-vita-release rel=\"stylesheet\" href=\"/field.css?v=$stamp\"><script defer data-vita-release src=\"/field.js?v=$stamp\"></script>"
 sed -e '/^erpAutoSync();/d' -e '/data-vita-release/d' -e "s|</head>|\n$tags\n</head>|" -e "s|<section class=\"hero\" id=\"top\"[^>]*>|<section class=\"hero\" id=\"top\" data-business=\"$site\" style=\"--scene:url(/field-$first.webp)\">|" "$site/index.html" > "$site.html"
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
done
