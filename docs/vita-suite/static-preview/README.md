# Prévisualisation publique de Vita Suite (Hostinger)

Déploiement du 27 décembre 2026 : 7 sous-domaines intégrés au site principal vita-agro.com, dans le forfait existant, sans achat ni migration de PagePulse. Aucun changement de FreshLink ERP, de Billing ou des autres sites existants.

| Sous-domaine | Dossier | Résultat du contrôle direct |
| --- | --- | --- |
| wms.vita-agro.com | public_html/wms | HTTPS OK ; réception fictive testée (205 → 206 unités) |
| wes.vita-agro.com | public_html/wes | HTTPS OK ; vue WES |
| wcs.vita-agro.com | public_html/wcs | Fichier copié, SSL actif vu dans hPanel ; ouverture directe ERR_HTTP2_PROTOCOL_ERROR, non validée ; WCS accessible dans le portail suite |
| suite.vita-agro.com | public_html/suite | HTTPS OK ; portail et vue WCS vérifiés |
| controltower.vita-agro.com | public_html/controltower | HTTPS OK |
| hub.vita-agro.com | public_html/hub | HTTPS OK |
| tms.vita-agro.com | public_html/tms | HTTPS OK |

## Reproduction

Depuis la racine du dépôt : `python3 docs/vita-suite/static-preview/build.py`. Publier uniquement `docs/vita-suite/static-preview/dist/index.html` dans chaque dossier dédié. Ne pas publier le serveur Node local ni le pilote SQLite. Empreinte SHA-256 du fichier déployé : `2a374a64cdb5ee64e2c17daff57202ce57f926f2f54c75e88f3a483c34b67b4c`.

37 tests Node du démonstrateur, prototypes et pilote exécutés, tous réussis ; un test supplémentaire du moteur converti pour navigateur a validé réception → commande → réservation → planification → simulation → expédition → livraison → prestation (stock final 7, réservation 0, montant fictif 750 centimes). Le HTML ne fait aucun appel réseau, interdit les connexions par CSP, est non indexable par meta robots, utilise exclusivement des données fictives et affiche la limitation. Les données sont propres à chaque onglet et disparaissent au rechargement. Pas de SSO, pas de persistance inter-domaines, pas de connexion Supabase/ERP/Billing/Cargo Express et aucun équipement physique.

La production est distincte. À poursuivre : authentification réelle, accès serveur restreint au schéma Supabase isolé, adaptateurs transactionnels, tests d'intégration et recette. Ne pas fusionner la PR ni annoncer une production opérationnelle avant la recette.
