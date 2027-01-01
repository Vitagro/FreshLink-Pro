> **Phase 3–5 runtime:** see [RUNTIME.md](RUNTIME.md) for service startup, tests, load and qualification limitations. This original section records phase 1–2.

# Vita Industrial Logistics — phase 1–2
Socle distinct de FreshLink et de la démo statique. **Pas de prototype UI; pas de données réelles; pas de déploiement cloud.** Les fonctions PostgreSQL sont une couche de transactions réelle, pas des endpoints CRUD.

## Démarrage
Sur Linux/Docker Desktop avec Docker Compose v2, accès aux images publiques :
```sh
cp .env.example .env
# Remplacer la valeur vide dans .env (secret local unique)
# Exemple : printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" > .env
docker compose up -d postgres nats otel
docker compose run --rm migrate
docker compose --profile test run --rm db-test
docker compose --profile test run --rm contract-test
docker compose ps
```
Le test crée une base temporaire et la supprime, jamais la base opérationnelle. Les rôles NOLOGIN de test sont globaux au cluster. Le migrateur vérifie chaque checksum et exécute chaque fichier dans une transaction avec verrou de migration. Ne pas modifier les migrations déjà appliquées; en ajouter.

## Architecture et contrats
Voir [ADR architecture](adr/0001-architecture.md), [ADR stock](adr/0002-stock-consistency.md), [JSON Schema](contracts/event-v1.schema.json). PostgreSQL, NATS JetStream et OTLP sont internes; seul PostgreSQL est accessible sur loopback 54329. Le collector exporte localement vers debug pour intégration, sans backend externe. Les conteneurs et versions doivent être validés dans un environnement disposant de Docker et d'un accès au registre; ce Compose n'est pas une configuration HA ni un WCS matériel.

## SQL API
Toutes les mutations passent par les fonctions SECURITY DEFINER; l'API DB ne peut pas faire de DML direct. Les paramètres d'identité sont tenant/site, clé d'idempotence et UUID de trace.
| Fonction | Résultat |
|---|---|
| receive_stock | nouvelle cohorte, contrôle UoM/capacité/expiry |
| create_order | commande mono-site et ligne en unités de base |
| allocate_stock | réservations FIFO/FEFO/LIFO, tout-ou-rien |
| close_line_reservations | libération ou expédition des réservations actives |
| transfer_stock | transfert intra-site du disponible net, statut et LPN |
| open_count / reconcile_count / cancel_count | snapshot, écart et version optimiste |
| claim_outbox / ack_outbox / nack_outbox | reprise sur expiration du bail, DLQ |

Le rôle `vita_owner` n'a pas de login. L'administrateur provisionne les référentiels par migration/import contrôlé; un rôle d'application LOGIN dédié (mot de passe généré en dehors du dépôt) reçoit `GRANT vita_api` et une ou plusieurs lignes `vita.membership` correspondant à ses scopes et rôles métier. Ne jamais donner le rôle migrator/owner au service, ou connecter un navigateur directement à PostgreSQL. L'identité métier individuelle / JWT / OIDC sera gérée par le service Go; cette phase journalise le login DB. La base ne dépend d'aucun cloud.

## Recette
Les tests SQL couvrent le cloisonnement tenant, RBAC, replay idempotent et conflit, conversion UoM, FEFO, rupture sans effet partiel, lot expiré, qualité, livraison stock, inventaire périmé, ledger non mutable et concurrence deux allocations. Le test de bail vérifie l'expiration, la reprise et le rejet d'un ACK périmé. Les tests Go valident les enveloppes et corrélations. Le test de reprise est au niveau DB, pas encore un crash de worker Go/NATS exécuté.

## Limites et suite
Cette livraison réalise **uniquement les étapes 1–2** avec transaction SQL exécutable et contrats Go. Aucun faux service WES/WCS; le planificateur multi-entrepôts, putaway optimisé, moteur WES, WCS + simulateur PLC/Modbus/MQTT/OPC-UA, relais JetStream, sécurité HTTP/webhooks/ERP et charge bout-en-bout seront implémentés ensuite (étapes 3–5). Les chemins SQL doivent réussir sur PostgreSQL réel avant toute homologation. L'environnement de rédaction ne fournit ni Docker, ni PostgreSQL, ni compilateur Go utilisable : validation syntaxique YAML/JSON/shell seulement; tests DB/Go fournis, non exécutés ici. Les images sont des tags de version, pas des digests vérifiés.
