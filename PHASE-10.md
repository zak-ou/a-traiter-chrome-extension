# Phase 10 — préparation de la version 1.0.0

## Résumé

À traiter conserve la capture rapide, la bibliothèque, Smart Organizer et l’assistant facultatif. Cette version fiabilise la capture et les écritures locales, ajoute une sauvegarde avec import contrôlé et produit un ZIP vérifié sur Chrome. La publication nécessite la validation du propriétaire et la revue du Chrome Web Store.

## Audit du dépôt et corrections

| Périmètre | État constaté et traitement |
| --- | --- |
| Architecture, manifeste, arrière-plan | Extension MV3 sans dépendance d’exécution. Icône existante déclarée, version 1.0.0, Chrome 130 minimum, CSP explicite. Installation et mise à jour reconstruisent les menus. |
| Popup | La liste relisait tout le stockage à chaque événement. Elle conserve désormais des résumés des fiches et consomme les changements utiles. Le démarrage charge les fiches et paramètres nécessaires puis les états IA des cinq dernières. |
| Dashboard et navigation | Recherche locale et pagination déjà présentes. Les rafales d’écritures sont regroupées. Un dialogue d’import n’immobilise pas le bouton d’enregistrement des autres dialogues. |
| Script de contenu et messagerie | Le texte sélectionné est transmis après une action utilisateur. Le service worker utilise l’URL du navigateur, vérifie l’émetteur et fournit l’état de pause. Le script ne lit plus la zone de données de la bibliothèque. Les champs éditables sont exclus de la capture. |
| Stockage et migrations | Clés de fiches, catalogue, analyses et conversations séparés. Les écritures passent par le verrou existant. Les mutations de fiches évitent la réécriture systématique du catalogue. Le quota produit un message exploitable. Nettoyage manuel limité aux analyses orphelines. |
| Ressources, collections et tags | Gestionnaires existants et migration de tags conservés. Import versionné avec contrôle des IDs, hiérarchie, références, doublons et quota en écriture. Les fiches importées ne déclenchent pas Groq. |
| Recherche | L’index lexical existant utilise titre, texte et catalogue. Le rafraîchissement reste complet après un changement de bibliothèque confirmé. |
| AIService, fournisseur, Resource Analyzer | Un fournisseur implémenté, Groq, avec clé personnelle. File limitée, annulation, délai, reprise bornée et réutilisation des analyses déjà valides. L’analyse automatique respecte son opt-in et exclut les URL à paramètres sensibles reconnus. |
| Smart Organizer et plans | Détection, aperçu, verrou, validation des versions, historique et annulation déjà présents. Les plans obsolètes restent refusés. |
| Agent, registre et exécution | Liste fermée, contrôle des arguments, références connues, confirmations, validation avant écriture et plafonds de tours. Aucun outil de suppression définitive. |
| Assistant, preuves et conversations | Mémoire locale, résultats bornés, liens sources résolus depuis les données locales et tests d’interruption de streaming. Un identifiant autorisé ne garantit pas qu’une affirmation générée est exacte. |
| Tests et documentation | Tests Node, parcours Chrome simulés et test de l’extension empaquetée. Documentation de confidentialité, guide, notes de version et fiche Store. Le script de capture groupée historique inutilisé n’entre pas dans le ZIP. |

L’archive de sauvegarde contient les fiches, le catalogue, leurs métadonnées et les notes. L’import réutilise les noms équivalents dans leur branche et propose deux stratégies pour les conflits, ignorer ou garder une copie. Les références manquantes sont signalées dans l’aperçu et corrigées seulement sur les copies importées. Les URL historiques invalides restent des données inertes. Des informations d’authentification reconnaissables peuvent être masquées dans l’export, y compris dans certaines URL signées. Le fichier reste sensible. La clé Groq, les conversations, les analyses et les journaux ne sont pas sauvegardés dans ce JSON.

## Sécurité et compatibilité

La politique CSP limite les scripts à ceux du package et les connexions de l’extension à son origine et à Groq. Les favicons distants sont limités au site HTTPS du lien. La permission de lecture des onglets et l’accès à Groq restent facultatifs. Le filtre d’adresses privées et la suppression de motifs sensibles restent heuristiques. Aucun transfert de clé vers le stockage synchronisé. En session ou dans IndexedDB, la clé appartient au profil et demeure extractible si ce profil est compromis.

Le scan par motifs du code empaqueté et des révisions Git accessibles n’a remonté que les fixtures de clé factice dans l’historique. Ce scan ciblé ne couvre pas tous les formats de secret possibles. Les règles et déclarations doivent être revues lors de la soumission. Voir les [règles du Chrome Web Store](https://developer.chrome.com/docs/webstore/program-policies/policies) et les [capacités documentées des modèles Groq](https://console.groq.com/docs/tool-use/overview).

## Performances

Médiane de 21 exécutions Node par volume, données synthétiques avec une fiche et un résultat d’analyse par entrée. La référence reproduit le parcours de lecture globale et de tri du popup précédent. La mesure inclut les copies simulées du stockage et le calcul de la liste. Elle exclut le DOM, l’IPC Chrome, le réseau et l’IA.

| Fiches | Avant, ouverture ou changement | Après, ouverture | Après, mise à jour |
| ---: | ---: | ---: | ---: |
| 100 | 1,13 ms | 1,01 ms | 0,07 ms |
| 1 000 | 10,79 ms | 8,64 ms | 0,11 ms |
| 5 000 | 68,07 ms | 52,71 ms | 0,44 ms |

Relancer avec `node scripts/bench-popup.cjs`. Le démarrage du popup lit encore toutes les fiches. Les grands catalogues et les extraits peuvent atteindre le quota local. Le débit réel de Groq et le temps utilisateur de rendu n’ont pas été mesurés.

## Matrice de validation

| Test | Objectif et résultat attendu | Résultat obtenu | Statut | Anomalies ou limites |
| --- | --- | --- | --- | --- |
| Suite Node, capture et gestion | Valider URL, doublons, concurrence, classements, archives, favoris, héritage et notes | 58 tests sur 58 dans la suite complète | PASSED | Chrome et Groq simulés dans les tests unitaires |
| Export et import | Exclure les clés, préserver champs et données existantes, refuser un aperçu périmé et les cycles | Aller-retour, doublons, liens historiques et modifications concurrentes vérifiés | PASSED | Masquage de secrets heuristique |
| Smart Organizer | Détecter, valider, appliquer et annuler en préservant les notes | Suite automatisée et parcours Chrome headless réussis | PASSED | Stockage simulé pour le parcours dédié |
| IA et agent | Vérifier les cas connexion, clé, format structuré, erreurs, annulation, streaming et approbation | Réponses simulées validées, demandes interdites rejetées | PASSED | Pas d’appel authentifié au fournisseur |
| Assistant | Vérifier mémoire, contexte, sélection, citations et écriture confirmée | Parcours Chrome headless et tests Node réussis | PASSED | Sources et réponses de démonstration |
| Popup | Capturer, retirer une ligne du lot et signaler une URL invalide | Parcours Chrome headless réussi | PASSED | Onglet actif et extraction simulés dans ce parcours |
| ZIP chargé dans Chrome | Installer dans un profil neuf, afficher le popup, passer par le worker, détecter un doublon, migrer une fiche ancienne et vérifier la note après rechargement | Chrome 158.0.8127.109, données de test locales | PASSED | Fiche d’ancien format injectée dans le profil |
| Archive et visuels | Manifest à la racine, dépendances présentes, aucun fichier de test, images aux dimensions demandées | 47 fichiers vérifiés, icône 128 px, deux écrans 1 280 × 800 et promotion 440 × 280 | PASSED | Exemples de démonstration |
| Groq avec clé réelle | Valider accès, modèles et qualité pour le projet utilisé en production | Réponses simulées uniquement | BLOCKED | Clé Groq de test et droits du projet nécessaires |
| Mise à niveau d’une installation historique | Installer par-dessus une ancienne version dans le même profil et valider les permissions | Migration de données testée, remplacement de binaire historique non exécuté | NOT TESTED | Effectuer sur un profil de préproduction |
| Revue Chrome Web Store | Soumettre avec déclarations, politique publique et actifs | Dossier préparé | NOT TESTED | Intervention du propriétaire |

## Livrables

- Archive générée dans `dist/a-traiter-1.0.0.zip`. Le script `scripts/build-release.ps1` établit la liste à partir du manifeste et des pages, crée le ZIP et le relit.
- Code ajouté dans `recent-links.js`, `library-backup.js`, `backup-dashboard.js`, `scripts/` et les tests de version.
- Code modifié dans le popup, le dashboard, le stockage, le manifeste, le service worker, le script de contenu, l’analyse IA et les tests associés.
- [Politique de confidentialité](PRIVACY.md), [guide](release/GUIDE.md), [fiche Store et étapes manuelles](release/STORE-LISTING.md), [notes de version](release/RELEASE-NOTES.md).
- Le hash Git de la version se lit avec `git log -1 --format=%H`. Le SHA-256 du ZIP est produit par le script de build.
