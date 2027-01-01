# PostgreSQL staging — validation du 27 décembre 2026

Le schéma indépendant `vita_suite` a été créé via le SQL Editor dans le projet Supabase `newzdluqxpaanjhjsmtr`, organisation Jawad (plan gratuit). Les quatre tables existantes du schéma public (projects, render_jobs, room_photos, vision_analyses) n'ont fait l'objet d'aucune modification. Les requêtes de vérification ont confirmé leur présence (4/4).

## Installation confirmée
- 19 tables normalisées, 19 avec RLS activée. Aucun GRANT de schéma, table ou fonction aux rôles anon, authenticated ou service_role ; le schéma n'est pas exposé via la Data API.
- Tables : tenants, sites, memberships, products, locations, stock_lots, orders, order_lines, reservations, missions, wcs_jobs, shipments, deliveries, charges, inventory_ledger, outbox, event_delivery, audit_log, idempotency.
- Six fonctions SQL SECURITY INVOKER, exécutables par l'administrateur de la base à ce stade : reserve_order, schedule_missions, simulate_wcs, ship_order, confirm_delivery, bill_simulation. WCS interdit toute commande matérielle ; Billing n'émet que des charges simulées.
- Clés étrangères composites société/site, contraintes quantitatives, index FEFO et files de missions/événements.
- Le scénario testé utilise exclusivement des données synthétiques et ROLLBACK. Zéro tenant résiduel à l'issue des tests.

## Sources SQL sauvegardées dans Supabase (accès au compte requis)
1. [Schéma et RLS](https://supabase.com/dashboard/project/newzdluqxpaanjhjsmtr/sql/a35b13cd-a0e9-415f-b15f-4665c35dd7a0)
2. [Réservation WMS, planification WES et simulation WCS](https://supabase.com/dashboard/project/newzdluqxpaanjhjsmtr/sql/dbb74c7c-ccbd-46b4-93b0-909673f81967)
3. [Recette de sécurité et réservation](https://supabase.com/dashboard/project/newzdluqxpaanjhjsmtr/sql/27ba44cd-6077-4240-b532-6b8d5357385d)
4. [Expédition, livraison et Billing simulé](https://supabase.com/dashboard/project/newzdluqxpaanjhjsmtr/sql/bafff5d2-29f7-40d2-a7ff-89c07c76192f)
5. [Recette de bout en bout](https://supabase.com/dashboard/project/newzdluqxpaanjhjsmtr/sql/0909ee47-308e-4c3b-8baa-44a3f4868115)

## Résultats réellement constatés
- 19 tables, 19 RLS.
- PASS: RLS, grants, FEFO, idempotency, rollback, site scope, WES, WCS, outbox. tenant_rows=0, existing_public_tables=4.
- 6 fonctions.
- PASS: full flow, idempotency, stock, simulation billing, events, function access. remaining_tenant_rows=0, original_tables=4.

## Limites
Ce document est un registre de déploiement, pas un fichier de migration rejouable. Exporter les cinq snippets SQL privés et les versionner avant de reproduire ce schéma sur un autre projet. Pas de production commerciale, pas de SSO, pas de rôle applicatif ni de politique d'accès client, pas de connexion réseau ERP/TMS/Billing, pas de worker d'intégration, pas de déploiement web. Le pilote SQLite existant demeure indépendant. Le nouveau projet est accessible via le navigateur authentifié mais le connecteur Supabase ChatGPT actuel ne dispose toujours pas de la permission sur ce projet. Pour poursuivre, reconnecter au bon compte et établir un accès serveur limité à Vita Suite, sans partager les clés administrateur en clair. Examiner/compléter les transactions et tests de concurrence, gestion des retours/annulations et règles métier avant toute ouverture. Aucun frais ni changement de plan demandé.
