# Pilote Vita Supply Chain Suite (local, persistant)

Cette étape ne modifie aucune route, table ni donnée de l'ERP en production.
Node.js 24 (module natif node:sqlite), aucune dépendance externe. Créer un dossier privé hors Git pour la base.

```sh
mkdir -m 700 -p "$HOME/vita-pilot"
export VITA_DB_PATH="$HOME/vita-pilot/demo.sqlite"
# Bash : saisir un mot de passe de démonstration long, sans le mettre dans l'historique.
read -rs -p "Mot de passe pilote (16 caractères minimum): " VITA_USER_PASSWORD; echo
export VITA_USER_PASSWORD
node docs/vita-suite/pilot/admin.mjs manager demo casablanca manager
unset VITA_USER_PASSWORD
node docs/vita-suite/pilot/server.mjs
```

Accéder à http://127.0.0.1:4174 et se connecter avec l'identifiant manager et le mot de passe choisi. Réceptionner d'abord un article fictif via WMS, puis suivre le parcours ERP → WMS → WES → WCS → WMS → TMS → Billing. Créer d'autres utilisateurs via la même commande CLI (roles : manager, operator, sales, transport, finance, viewer). Chaque utilisateur possède un périmètre société/site unique ; les actions sont contrôlées côté serveur. Tous les utilisateurs du site peuvent consulter les tableaux du pilote, y compris les montants fictifs : une politique plus fine par module/champ est indispensable avant usage réel.

- Stockage SQLite local, journal WAL, verrou d'écriture, transaction atomique stock/état/outbox, paramètres SQL, idempotence et journal des actions avec identifiant utilisateur.
- Sessions opaques aléatoires hachées, mots de passe scrypt salés, expiration 8h, révocation et limitation d'essais. Cookie HttpOnly/SameSite Strict et contrôle d'origine/CSRF. HTTP loopback uniquement : ne pas publier ou activer un proxy Internet.
- L'outbox locale est consultable par le manager via GET /api/outbox ; les événements demeurent dans SQLite après redémarrage. Une file durable par destination est consultable via GET /api/deliveries. Le moteur local permet un bail exclusif de 30 secondes, acquittement, reprise après expiration, cinq tentatives, backoff et état dead. Ses tests simulent les acquittements sans transfert réseau. Aucun envoi externe, worker réseau, ordre garanti entre destinations, consommateur externe ou procédure de réconciliation n'est encore implémenté.
- État du domaine stocké comme document JSON par périmètre, application monoposte/pilote avec transactions SQLite. Ce n'est ni le schéma PostgreSQL normalisé de production ni une isolation RLS. Le fichier et ses journaux doivent rester privés. Ne pas ajouter ces fichiers à Git.
- Simulation WCS exclusive et tarif Billing fictif. Les données clients et équipements réels sont interdits dans ce pilote.

## Tests

```sh
node --test docs/vita-suite/prototypes/*.test.mjs docs/vita-suite/demo/*.test.mjs docs/vita-suite/pilot/*.test.mjs
```

## Intégration de FreshLink Pro

Audit du code existant : `artifacts/api-server/src/lib/adminAuth.ts` valide un token externe ou la session administrateur et relit fl_users côté serveur ; `artifacts/freshlink/src/lib/auth/supabaseAuth.ts` utilise aussi Supabase Auth. Ces mécanismes ne sont pas interchangeables sans définir le fournisseur d'identité de référence. Le rôle et le site Vita Suite doivent provenir d'une adhésion validée côté serveur, jamais du client ni d'un cookie ERP transmis à un autre domaine. Aucun secret et aucun accès production n'ont été copiés.

`artifacts/api-server/src/routes/ext/commandes.ts` déclenche actuellement l'injection des bons logistiques vers fl_bons_livraison / fl_bons_preparation. Ne pas brancher le WMS à ce flux avant de définir la source d'autorité des stocks, les identifiants stables commande/ligne/bon, les statuts et les changements atomiques, la reprise idempotente et la réconciliation. Ne pas réutiliser une API commerciale publique pour le flux WMS interne.

## Préproduction distante : portes de validation

- Environnement isolé FreshLink / Cargo Express / Billing avec données synthétiques et identifiants API dédiés, contrat de schéma et tests réels de bout en bout.
- Schéma PostgreSQL normalisé et RLS éprouvés, règles d'accès par rôle/module, transactions et verrouillage stock, outbox avec acquittements, reprise, DLQ et réconciliation.
- SSO avec fournisseur d'identité approuvé, droits tenant/site, revocations, rotation, HTTPS et cookies Secure ; pas de duplication des mots de passe réels.
- Tests des réceptions partielles, expéditions partielles, annulations, retours, inventaires et unités ainsi que recette métier.
- Déploiement après validation des sauvegardes, coûts, journalisation et rollback. WCS reste simulation jusqu'à qualification matérielle.

## Transport réseau de recette (loopback uniquement)

Le relais local `transport.mjs` transmet les événements de l'outbox aux
boîtes de réception SQLite par HTTP signé. Les signatures HMAC couvrent la
destination, l'horodatage, l'identifiant d'événement et les octets du corps.
Le récepteur valide scope, type et fenêtre de cinq minutes, stocke avant
l'ACK, rejette un même ID avec un corps différent et signe le reçu. Le
relais refuse les redirections, les destinations hors loopback et les ACK
non signés ou ne correspondant pas au message. Les tentatives sans
confirmation utilisent les baux, backoffs et DLQ du pilote.

Pour lancer une boîte fictive (exemple WMS), dans un terminal distinct :

```sh
export VITA_INBOX_DB="$HOME/vita-pilot/wms.sqlite"
export VITA_INBOX_PORT=4181 VITA_TENANT=demo VITA_SITE=casablanca VITA_DESTINATION=wms
# Générer un secret unique par boîte et le conserver dans un fichier privé de configuration.
read -rs -p "Secret WMS (32+ caractères): " VITA_RECEIVER_SECRET; echo
export VITA_RECEIVER_SECRET
node docs/vita-suite/pilot/transport-cli.mjs inbox
```

Répéter avec ports, fichiers et secrets distincts pour erp, wes, wcs, tms,
billing. Créer hors Git un fichier JSON privé (chmod 600), contenant pour
chaque destination son objet `{"url":"http://127.0.0.1:4181/v1/receive","secret":"SECRET_WMS"}`
avec le secret réellement saisi. Ne pas utiliser ces valeurs littérales en
exploitation et ne pas exposer les ports au réseau. Pour traiter les
événements éligibles (max. 1 000 tentatives par invocation) :

```sh
export VITA_DESTINATIONS_FILE="$HOME/vita-pilot/destinations.json"
export VITA_USER_LOGIN=manager
read -rs -p "Mot de passe pilote: " VITA_USER_PASSWORD; echo
export VITA_USER_PASSWORD
node docs/vita-suite/pilot/transport-cli.mjs drain
unset VITA_USER_PASSWORD
```

Relancer après le backoff si une boîte était indisponible. Il ne s'agit pas
d'adaptateurs certifiés vers FreshLink, Cargo Express ou Billing, ni de
commandes WCS : les boîtes stockent uniquement les événements synthétiques.
La réception métier atomique, la réconciliation, TLS, la rotation des clés,
le worker de production, le SSO et l'intégration en préproduction restent
des portes de validation séparées.
