# Vita Supply Chain Suite — démonstration locale intégrée

Exécuter depuis la racine du dépôt avec Node.js 22 ou supérieur, sans dépendances supplémentaires :

```sh
node --test docs/vita-suite/prototypes/*.test.mjs docs/vita-suite/demo/*.test.mjs
node docs/vita-suite/demo/server.mjs
```

Ouvrir http://127.0.0.1:4173. Serveur strictement local, données synthétiques en mémoire, réinitialisées au redémarrage. Le portail n'est pas un SSO de production.

## Parcours

1. WMS : réceptionner un article avec lot, emplacement, quantité, date limite facultative (deux lots fictifs sont préchargés).
2. ERP : créer une commande et la libérer ; le WMS réserve les lots FEFO disponibles, hors lots expirés.
3. WES : planifier les missions selon une capacité positive.
4. WCS : simuler les missions planifiées, sans connexion à un équipement.
5. WMS : expédier après simulation des missions, ou confirmer explicitement la préparation manuelle.
6. Cargo Express (adaptateur fictif) : confirmer la livraison.
7. Billing : produire une prestation fictive à 2,50 MAD/unité, sans émission de facture.
8. Control Tower et Intégration : consulter le stock, les commandes, les charges et le journal d'événements.

## Garanties et limites

- Transactions logiques synchrones en mémoire : échec sans modification, réservation sans stock négatif, clés d'idempotence, vérification de tenant/site/rôle au niveau moteur. Les tests de rôle ne constituent pas une preuve d'authentification réelle.
- Le serveur fournit exclusivement un rôle manager fictif local ; il valide l'origine, un jeton de démo et l'hôte loopback. Ne pas exposer ce serveur sur Internet.
- Aucun appel à FreshLink, Cargo Express, Billing, Supabase, ni aux équipements. Aucun secret requis, aucune migration, aucune modification de l'ERP existant.
- Pas de persistance, concurrence multi-processus, vraie gestion des utilisateurs, SSO, RLS, connecteurs réels, réconciliation durable, inventaires tournants, colisage avancé, ni déploiement de production.
- Tarif de démonstration arbitraire ; ni contrat ni facture. Les simulations WCS ne garantissent pas la réalisation physique du picking.

## Conditions de mise en production

Inventorier les routes et l'authentification existantes ; concevoir et tester des schémas isolés avec contraintes et RLS ; réaliser les transactions atomiques de stock, outbox/inbox durable, réconciliation, reprises, permissions sur données et journal inaltérable. Intégrer les API réelles dans un environnement de test disposant de données synthétiques et d'identifiants dédiés. Tester SSO, séparation des tenants, accès concurrents, expéditions partielles, annulations et reprise après panne. Faire valider le contrat tarifaire et le flux de facturation, les procédures de sauvegarde/rollback, puis effectuer une recette opérationnelle sur environnement de préproduction avant tout déploiement réel. WCS reste en simulation tant que la qualification matérielle et les interverrouillages de sécurité ne sont pas validés.
