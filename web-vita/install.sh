set -euo pipefail
cd "$1"
root="$HOME/domains/vita-agro.com/public_html"
umask 077
for site in agro fresh; do
 d="$root"; if [ "$site" = fresh ];then d="$root/fresh";fi
 test -s "$d/vita-panel.php"
 grep -q 'VITA' "$d/vita-panel.php"
 grep -q 'id="vac-invest"' "$d/index.html"
 mkdir "$site"
 for f in index.html vita.js vita.css figures.php;do
   if [ -f "$d/$f" ];then cp -p "$d/$f" "$site/$f";fi
 done
 sed -e '/^erpAutoSync();/d' -e '/data-vita-release/d' -e "s|</head>|\n<link data-vita-release rel=\"stylesheet\" href=\"/vita.css?v=$(basename "$1")\"><script defer data-vita-release src=\"/vita.js?v=$(basename "$1")\"></script>\n</head>|" "$site/index.html" > "$site.html"
 grep -q data-vita-release "$site.html"
done
for site in agro fresh;do
 d="$root"; if [ "$site" = fresh ];then d="$root/fresh";fi
 for f in figures.php vita.css vita.js index.html;do
  src=$f; if [ "$f" = index.html ];then src="$site.html";fi
  cp "$src" "$d/.vita-next-$f"
  chmod 644 "$d/.vita-next-$f"
  mv -f "$d/.vita-next-$f" "$d/$f"
 done
done
