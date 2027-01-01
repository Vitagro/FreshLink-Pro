#!/usr/bin/env bash
set -euo pipefail
# Run only from an authorized Hostinger terminal. --apply requires a maintenance window.
domain="$(cd "${1:?Usage: bash deploy.sh /absolute/domain/folder [--apply]}" && pwd -P)"
mode="${2:---check}"
[[ "$mode" == --check || "$mode" == --apply ]] || { echo "Invalid mode"; exit 2; }
src="$(cd "$(dirname "$0")" && pwd -P)"
live="$domain/public_html/suite/operations.php"
[[ -f "$live" && -f "$domain/public_html/suite/index.php" ]] || { echo "Existing Vita Operations not found"; exit 2; }
for fn in operations.php smoke.php load.php; do [[ -f "$src/$fn" ]] || exit 2; done
grep -Fq "const RELEASE='2027.01.01-ops.2';" "$src/operations.php"
activation_hash="$(sed -nE "s/^const SETUP_HASH='([a-f0-9]{64})';$/\1/p" "$live")"
[[ "$activation_hash" =~ ^[a-f0-9]{64}$ ]] || { echo "Activation hash missing; no update"; exit 2; }
umask 077
releases="$domain/.vita-operations-releases"
mkdir -p "$releases"
release="$(mktemp -d "$releases/ops2-XXXXXXXX")"
sed "s/__SETUP_HASH__/$activation_hash/" "$src/operations.php" > "$release/operations.php"
unset activation_hash
cp "$src/smoke.php" "$src/load.php" "$release/"
for f in operations.php smoke.php load.php; do php -l "$release/$f"; done
php "$release/smoke.php"
php "$release/load.php" run 50
echo "All required preflight tests passed in private QA databases."
[[ "$mode" == --apply ]] || { echo "CHECK ONLY: deployment unchanged"; exit 0; }
# The caller must first pause operational writes. Do not change ERP or DNS.
for m in hub tms; do
  root="$domain/public_html/$m"
  [[ -d "$root" ]] || { echo "$m document root missing"; exit 2; }
  [[ ! -f "$root/index.php" ]] || { echo "$m already has PHP entrypoint; inspect manually"; exit 2; }
  [[ -f "$root/index.html" && -f "$root/default.php" ]] || { echo "$m demo files differ; inspect manually"; exit 2; }
  grep -Eiq 'Vita Supply Chain Suite|Démo publique|Démonstration' "$root/index.html" || { echo "$m is not confirmed demo; abort"; exit 2; }
  grep -Eiq 'Vita Supply Chain Suite|Démo publique|Démonstration' "$root/default.php" || { echo "$m default is not confirmed demo; abort"; exit 2; }
done
lock="$releases/deploy.lock"
mkdir "$lock" || { echo "Another deployment in progress"; exit 3; }
trap 'rmdir "$lock"' EXIT
backup="$release/backup"
mkdir "$backup"
cp -p "$live" "$backup/operations.php"
for m in hub tms; do
  mkdir "$backup/$m"
  cp -p "$domain/public_html/$m/index.html" "$domain/public_html/$m/default.php" "$backup/$m/"
done
db="$domain/.vita-operations/operations.sqlite"
if [[ -f "$db" ]]; then
  php -r '$d=new PDO("sqlite:".$argv[1]);$d->setAttribute(PDO::ATTR_ERRMODE,PDO::ERRMODE_EXCEPTION);$d->exec("PRAGMA busy_timeout=8000");$s=$d->prepare("VACUUM INTO ?");$s->execute([$argv[2]]);$b=new PDO("sqlite:".$argv[2]);if($b->query("PRAGMA integrity_check")->fetchColumn()!=="ok")exit(3);' "$db" "$backup/operations.sqlite"
fi
# Copy using a private temporary file on same filesystem, then atomically rename.
candidate="$release/operations.php"
chmod 644 "$candidate"; php -l "$candidate"
mv "$candidate" "$live"
for m in hub tms; do
  root="$domain/public_html/$m"
  printf '%s\n' '<?php require dirname(__DIR__)."/suite/operations.php";' > "$root/.index-next-$$.php"
  chmod 644 "$root/.index-next-$$.php";php -l "$root/.index-next-$$.php"
  mv "$root/.index-next-$$.php" "$root/index.php"
  mv "$root/index.html" "$root/default.php" "$backup/$m/"
done
echo "Version switched. Verify all seven HTTPS entrypoints and account login before resuming operations."
echo "Backup is private: $backup. Do NOT restore v1 code alone after any v2 writes."
