# À traiter

**À traiter** est une extension Chrome pour mettre de côté un lien, un bug, une notion ou une idée et y revenir plus tard. Un titre suffit pour créer une fiche. L’extension utilise HTML, CSS et JavaScript natifs avec Manifest V3.

## Installation dans Chrome

1. Récupère le dossier du projet. Si tu as téléchargé une archive ZIP depuis GitHub, extrais-la.
2. Ouvre `chrome://extensions` et active le **Mode développeur**.
3. Clique sur **Charger l’extension non empaquetée** et sélectionne le dossier qui contient `manifest.json`.
4. Ouvre le menu des extensions et clique sur **À traiter**. Tu peux aussi l’épingler à la barre d’outils.

Après une modification du code, clique sur **Recharger** dans `chrome://extensions`, puis actualise les pages Web déjà ouvertes pour remettre le bouton flottant à jour.

## Prise en main

- **Enregistrer cette page** sauvegarde l’onglet actif en une action.
- **Ajouter des liens** accepte une URL par ligne et permet de choisir des onglets ouverts. Retire les liens inutiles avant de confirmer.
- **Ouvrir ma bibliothèque** donne accès aux collections, tags, filtres, archives et à Smart Organizer.
- Un clic droit sur un hyperlien propose **Enregistrer le lien dans À traiter**. La sélection de texte reste disponible via le bouton flottant.
- Le menu ⚙ du popup contient la pause des captures. Les cinq derniers liens ouvrent leur URL et disposent d’un menu d’actions.

## Collections et tags

Clique sur l’icône **À traiter** pour ouvrir **Mes ressources** dans le panneau latéral de Chrome. Clique de nouveau sur l’icône pour fermer le panneau. Déplie les collections pour parcourir leurs sous-dossiers et leurs liens. La recherche retrouve les ressources par titre, URL, tag, note ou nom de collection. **Ajouter l’onglet** enregistre la page active et **Importer des liens** ouvre les outils d’import.

Coche les ressources à ranger, puis clique sur **Proposer un classement**. Smart Organizer cherche des collections par sujet et propose des dossiers par type de ressource lorsque nécessaire. Examine la hiérarchie et les déplacements, accepte les suggestions qui te conviennent, puis clique sur **Appliquer les changements approuvés**.

Si une analyse IA propose un chemin de collection, **Appliquer ce classement** crée les dossiers manquants et y range la fiche. Le classement d’une sélection peut aussi reprendre ce chemin dans son aperçu.

Depuis le panneau latéral, ouvre **Bibliothèque** pour accéder aux collections, aux favoris et aux archives. **Sans collection** regroupe les ressources qui n’ont pas encore de dossier. Le chemin cliquable au-dessus de la liste permet de remonter dans l’arborescence.

- Crée une collection ou une sous-collection et choisis son nom, sa description, sa couleur, son icône et son ordre. Le menu **Actions** permet de la modifier, de la déplacer, de la fusionner ou de la supprimer.
- À la suppression d’une collection, choisis où déplacer ses ressources et ses sous-collections. Lors d’une fusion, l’aperçu indique le nombre d’éléments concernés et demande un nouveau nom pour chaque sous-collection en conflit.
- Les tags sont partagés entre les fiches. La liste affiche d’abord les plus utilisés et indique les tags inutilisés. En saisissant un nom dans un sélecteur, tu peux choisir un tag existant ou en créer un.
- Sélectionne plusieurs ressources pour les déplacer, ajouter ou retirer des tags, changer leur statut ou leur priorité, les mettre en favoris ou les archiver. Tu peux aussi faire glisser une collection ou les ressources sélectionnées vers une collection. Les menus offrent les mêmes destinations au clavier. L’ordre entre collections s’ajuste dans leur formulaire.

Les filtres de la bibliothèque se combinent avec la collection et ses descendants. Pour les tags, **Tous les tags** exige qu’ils soient tous présents, **Au moins un tag** accepte une correspondance partielle, et **Sans tags** isole les fiches sans tag.

## Tableau de bord et recherche locale

Clique sur le titre d’une ressource pour ouvrir ses détails ou la modifier. Déplie **Filtres et affichage** pour régler le tri et la présentation. Les actions groupées s’affichent après la sélection d’une ressource. Le menu **Outils** donne accès à la **Vue d’ensemble**, à Smart Organizer, à l’assistant IA et aux paramètres.

- La recherche classe les correspondances exactes devant les approximations. Elle indexe le titre, le titre original, la description, le résumé, les notes, l’URL, le domaine, le chemin de collection, les tags et les concepts clés. Une requête peut combiner des mots présents dans plusieurs champs. Le moteur ignore la casse et les accents, et tolère une faute d’édition ou une permutation adjacente sur les mots d’au moins quatre caractères.
- Les filtres actifs sont retirables individuellement. **Enregistrer** dans **Vues enregistrées** mémorise la section, les filtres et le tri. Les nouvelles fiches qui correspondent aux critères apparaissent automatiquement.
- Le mode liste, grille ou tableau, le tri, le thème clair, sombre ou système et la densité sont conservés localement. Les paramètres permettent aussi de choisir la page d’accueil et les valeurs de capture par défaut. L’interface est disponible en français.
- Utilise **Ctrl+K** ou **⌘K** pour ouvrir la palette, les flèches pour parcourir les résultats, **Entrée** pour choisir et **Échap** pour fermer. Les actions groupées portent sur tous les résultats filtrés lorsque tu coches la case de sélection globale. Le tableau présente 40 fiches par page.

`search-engine.js` sépare la recherche et les statistiques de l’interface. `dashboard-ui.js` gère les détails, l’accueil, les paramètres et la palette. `preferences.js` garde les préférences et les vues sous `library:preferences` et `library:saved-views`. Les fiches continuent d’utiliser le stockage existant et se synchronisent via les événements de Chrome.

### Mesures locales

Mesures dans Chromium sur ce poste avec des fiches synthétiques et un stockage simulé. La recherche approximative et le rendu d’une page de tableau sont des médianes sur 15 passages. Les temps excluent la lecture du stockage et le délai de saisie de 120 ms.

| Ressources | Construction de l’index | Recherche « sprng boot » | Tableau de 40 lignes, mise en page comprise |
| ---: | ---: | ---: | ---: |
| 100 | 5,8 ms | 0,8 ms | 46,1 ms |
| 1 000 | 33,4 ms | 3,6 ms | 39,6 ms |
| 5 000 | 198,7 ms | 21,2 ms | 45,6 ms |

## Capture et enrichissement

Le service de capture valide les URL Web et compare leur forme normalisée sous le verrou du catalogue. Les paramètres fonctionnels sont conservés. Une URL existante ouvre la fiche correspondante et permet d’actualiser les métadonnées accessibles.

La fiche est écrite localement avant l’analyse. Groq utilise les métadonnées disponibles si l’IA est configurée. L’extrait borné de l’onglet actif exige le réglage de partage du contenu. Les URL collées restent utilisables avec des métadonnées partielles. Aucun téléchargement de page externe n’est lancé pour ces URL. Le tableau de bord permet de relancer une analyse.

Consulte le [rapport de refonte et sa recette Chrome](REFONTE-LIENS.md).

## Configuration IA avec Groq

1. Crée une clé personnelle dans [Groq Console](https://console.groq.com/keys).
2. Recharge l’extension dans `chrome://extensions`, puis ouvre **Ma bibliothèque → Paramètres → Intelligence artificielle**.
3. Coche **Activer l’IA**, saisis la clé et enregistre. Accepte l’autorisation limitée à `https://api.groq.com/*`.
4. Clique sur **Actualiser les modèles**. Choisis un modèle proposé, enregistre les réglages, puis clique sur **Tester la connexion**. Un succès signifie que le modèle figure dans la liste de ton projet et qu’il a généré la réponse de test attendue. La durée et les tokens retournés par Groq s’affichent.
5. Dans **Atelier de test**, saisis « Explique Apache Kafka en trois phrases » et génère du texte. Essaie ensuite **Tester le JSON**. Le résultat validé contient `name`, `description`, `category` et `tags`. Le bouton **Annuler la requête** annule une demande en attente ou en cours. Tu peux effacer les résultats et l’historique technique séparément.

La liste affiche les modèles de génération répertoriés par l’extension et présents dans le projet Groq. GPT-OSS 20B et 120B, Qwen 3.8 27B et Muse Spark Open utilisent JSON Schema. Llama 3.1 8B Instant et Llama 3.3 70B Versatile utilisent le mode JSON avec validation locale. Consulte les [modèles Groq](https://console.groq.com/docs/models) et la [documentation JSON](https://console.groq.com/docs/structured-outputs).

Le service worker reçoit les messages de la bibliothèque et appelle `GET /openai/v1/models` et `POST /openai/v1/chat/completions`. Le délai maximal est réglable de 1 à 25 secondes. Une requête transitoire peut être retentée une fois par appel, en respectant `Retry-After` et le délai disponible. Une nouvelle tentative peut consommer des tokens. Après une interruption du service worker, la prochaine ouverture des réglages signale les requêtes inachevées dans les statistiques. Une nouvelle demande doit être lancée manuellement.

### Clé et confidentialité

L’IA est désactivée au départ. La clé est conservée dans `chrome.storage.session` pour les contextes de confiance. L’option **Conserver la clé après redémarrage** enregistre la clé dans une base IndexedDB de l’origine de l’extension, séparée de la bibliothèque et des paramètres. Le profil du navigateur ne constitue pas un coffre chiffré. Groq recommande un proxy de confiance pour un déploiement côté client. Ici, la clé personnelle est utilisée directement par l’extension autonome. **Supprimer la clé** efface ses deux emplacements.

L’atelier transmet son texte saisi, et le test de connexion transmet une consigne fixe. Les analyses transmettent un contexte limité, décrit ci-dessous. L’historique technique local garde jusqu’à 100 entrées de métadonnées et de consommation, sans prompts, réponses ni clés. [Guide de sécurité Groq](https://console.groq.com/docs/production-readiness/security-onboarding)

### Analyser et classer une ressource

Pour préparer une fiche en un clic, ouvre une page Web puis clique sur **+ Nouvelle fiche → Préremplir avec l’IA**. Le formulaire affiche le lien, le titre, la description, une note si le champ est vide, le type, la priorité et le statut de capture par défaut. Les tags et la collection suggérés sont présélectionnés. Une collection choisie manuellement est prioritaire. Vérifie le résultat puis clique sur **Enregistrer**. Les nouveaux tags et la collection cochée sont créés à ce moment, avec réutilisation des éléments déjà présents. Si Groq est indisponible, le formulaire garde les valeurs récupérées sur la page.

1. Dans la bibliothèque, ouvre une fiche puis clique sur **Analyser avec l’IA**. Avec l’autorisation des extraits, tu peux coller un passage à analyser. Une capture individuelle peut aussi conserver les titres et paragraphes visibles d’un article ou de la zone principale.
2. Vérifie la base indiquée par l’analyse. Avec les seules métadonnées, la fiche reçoit des suggestions de classement et le niveau reste indéterminé. Avec un extrait partiel, le résumé détaillé reste indisponible.
3. Choisis un résumé court, standard ou détaillé lorsqu’il est disponible. Modifie les suggestions voulues et choisis **Accepter** ou **Refuser** pour chaque champ. Clique sur **Appliquer les décisions**. Un titre amélioré est enregistré séparément. Les nouveaux tags s’ajoutent aux tags personnels.
4. Pour lancer un lot, coche plusieurs fiches et clique sur **Analyser avec l’IA** dans la barre de sélection. Chaque fiche reçoit une analyse séparée. Le lot affiche sa progression et peut être arrêté. Les résultats disponibles restent consultables.
5. Dans les réglages IA, **Proposer une analyse IA après capture** traite les nouvelles captures après leur enregistrement. L’option est désactivée initialement. Ce parcours utilise uniquement les métadonnées et ignore certaines pages privées détectables, par exemple les pages de connexion, les intranets et les adresses locales. Le filtrage ne peut pas déterminer si tout site authentifié est privé.

`ai/analysis.js` regroupe le prompt, le schéma versionné `resource_analysis_v1`, la validation et la résolution locale des suggestions. Un appel structuré réunit le titre, le classement, les résumés, le niveau, les concepts et les tags. Le service réutilise les collections et tags proches, et valide les identifiants avant toute suggestion. Les notes, identifiants d’authentification, cookies et URL complètes des fiches sont exclus du contexte. Les extraits transmis sont bornés, et les notes personnelles de la fiche ne sont jamais utilisées comme extraits. La transcription audio, l’extraction spécialisée de PDF et l’accès aux pages liées nécessiteraient d’autres sources de contenu.

Les résultats sont sauvegardés sous `ai:analysis:<id>`, séparés de la fiche. Ils incluent une empreinte SHA-256 du contenu, la version du prompt, les données de consommation disponibles et les décisions. Une réanalyse ratée conserve les suggestions précédentes. Le classement ne s’applique qu’après validation, avec conservation du titre saisi, du statut et des notes. Un traitement interrompu par Chrome peut être relancé depuis la fiche. L’annulation du lot concerne la file en cours dans l’onglet.

Pour vérifier la phase 6 dans Chrome, configure Groq avec ta clé personnelle. Analyse une fiche avec un extrait de documentation publique et une autre avec ses seules métadonnées. Accepte le titre amélioré, refuse la description et vérifie la note. Modifie la description manuellement et vérifie l’avertissement de réanalyse. Lance un lot de deux fiches, annule-le, puis teste une capture avec l’option d’analyse après capture activée.

### Vérification manuelle dans Chrome

Avec ta clé personnelle, suis les cinq étapes de configuration. Vérifie aussi qu’une clé invalide déclenche le message prévu, qu’une demande peut être annulée, et que la suppression de la clé désactive les essais. Avec l’option de conservation décochée, redémarre Chrome et vérifie que les réglages restent disponibles et que la clé est absente. Réessaie avec l’option cochée pour vérifier la persistance, puis supprime la clé de test. Enfin, désactive l’IA et vérifie hors connexion que tu peux encore capturer du texte, importer des URL et rechercher la bibliothèque.

Les tests automatisés utilisent des réponses simulées et n’exigent aucune clé personnelle. Lance `node --test tests/ai.test.cjs tests/resources.test.cjs`.

## Fonctionnalités

- **Gestion complète des fiches** : créer, modifier, passer entre les statuts *À traiter* et *Traité*, et supprimer avec boîte de confirmation.
- **Types de fiches** : `Notion`, `Bug`, `Lien`, `Idée` et `Autre`, avec badges colorés dans la liste.
- **Recherche et filtres** : recherche instantanée (insensible à la casse et aux accents) sur le titre, la note et le lien, combinée à un filtre par type et aux onglets `À traiter` et `Archives` avec compteurs.
- **Ajouter l’onglet** enregistre la page active depuis le panneau latéral.
- **Capture directe du texte sélectionné** (pages `http://*/*` et `https://*/*`) :
  - **Bouton flottant `+ À traiter`** qui apparaît près de la sélection sur la page pour enregistrer en un clic.
  - **Menu contextuel** au clic droit : *Ajouter à « À traiter »*.
- **Badge sur l'icône** : affiche le nombre de fiches en attente (`99+` au-delà de 99, masqué lorsqu'il n'y en a aucune).
- **Stockage local** : les fiches sont enregistrées dans `chrome.storage.local` sous le préfixe `card:`.

## Structure du projet

| Fichier | Rôle |
| --- | --- |
| `manifest.json` | Configuration Manifest V3, permissions (`storage`, `activeTab`, `contextMenus`) et déclaration du script de contenu. |
| `popup.html` | Capture rapide, panneau d’import et cinq liens récents. |
| `popup.css` | Mise en page (`400px` de large), thèmes clair et sombre automatiques (`prefers-color-scheme`), badges par type et styles du formulaire et des cartes. |
| `popup.js` | Pilotage des captures, des actions sur les liens récents et de la synchronisation Chrome. |
| `background.js` | Service worker : création du menu contextuel, réception des messages `save-selection` et mise à jour du badge de l'icône. |
| `content.js` | Affiche le bouton flottant `+ À traiter` lors d’une sélection de texte, selon le réglage de pause. |
| `card-storage.js` | Helpers partagés (`cardKeyPrefix`, `isWebLink`, `newCard`, `writeCard`). |

## Pages compatibles et données

- La capture de page et la capture de sélection sont limitées aux URL en `http://` et `https://`. Le bouton flottant est indisponible sur les pages où Chrome bloque les scripts de contenu, comme le Chrome Web Store.
- Les fiches et le réglage de pause sont stockés dans `chrome.storage.local`, dans le profil du navigateur.

## Architecture et compatibilité des données

Le popup gère les fiches. Le script de contenu fournit le bouton flottant et le service worker traite les captures de sélection et met à jour le badge. Les chemins de capture partagent le même stockage. L’ensemble reste une extension Chrome autonome, sans backend.

Le schéma de ressource version 2 conserve les clés `card:<id>` et les champs existants. `pending` correspond à `INBOX` et `done` à `COMPLETED`. `TO_READ` et `IN_PROGRESS` apparaissent aussi dans **À traiter**. `ARCHIVED` apparaît dans **Archives** et la restauration récupère le statut précédent. Les types historiques **Notion**, **Lien** et **Idée** restent disponibles. Les anciennes fiches sont adaptées à la lecture et enregistrées au nouveau format à la prochaine écriture.

`resource-manager.js` centralise les opérations métier. `metadata-extractor.js` extrait les métadonnées et propose un type via des règles locales. `batch-capture.js` gère la prévisualisation et la validation des sélections. Les nouvelles fiches d’un lot partagent un identifiant de capture. Pour les liens extraits d’une page, le lot conserve aussi le titre et l’URL de la source.

Le catalogue versionné `library:catalog` conserve les collections et les tags avec des identifiants stables. Chaque fiche `card:<id>` référence sa collection via `collectionId` et ses tags via `tagIds`. Les anciens tableaux `tags` contenant des noms sont convertis lors de l’ouverture du popup ou de la bibliothèque. Les références inconnues sont traitées comme absentes dans les vues. Les déplacements, fusions, suppressions et actions groupées valident leurs destinations puis enregistrent les changements en un seul appel à `chrome.storage.local.set`. Les écritures liées au rangement sont sérialisées entre pages d’extension par Web Locks lorsqu’il est disponible.

`library-store.js` expose les opérations métier et une vue structurée de la bibliothèque. `library-controls.js` fournit les sélecteurs réutilisés entre le popup et l’onglet dédié. Les compteurs sont calculés à la lecture.

### Vérifier une mise à jour

Suis la [recette Chrome de la refonte](REFONTE-LIENS.md) dans un profil de test.

### Tests automatisés

Exécute `node --test tests/resources.test.cjs` depuis le dossier du projet. Cette suite utilise un stockage simulé et vérifie les fiches historiques, les écritures locales, le classement, l’extraction et la validation des lots.

## Phase 7 — Smart Organizer

Ouvre **Bibliothèque → Smart Organizer → Analyser ma bibliothèque**. Le calcul est local par défaut. Les rubriques Doublons, Collections, Tags, À organiser et Relations permettent de vérifier les constats. Dans Suggestions, compare les chemins, modifie les cibles puis accepte ou refuse les lignes. Seul **Appliquer les changements approuvés** écrit le lot confirmé. **Historique** permet d’annuler les modifications encore compatibles.

Le réglage IA est facultatif. Groq reçoit alors des échantillons de titres et de libellés, complétés uniquement par les champs autorisés. Les notes personnelles sont exclues par défaut. Les protections du classement et des tags s’appliquent aux déplacements individuels et retraits. Vérifie séparément les fusions qui réaffectent toutes les associations de la source. Une ressemblance ne supprime aucune fiche.

Consulte le [rapport de phase 7](PHASE-7.md) pour les choix techniques, les tests et la procédure Chrome. Lance `node --test tests/*.test.cjs` avec Node 22 récent. Le test supplémentaire `node tests/organizer-browser.cjs` utilise Chrome en mode headless avec stockage simulé. Définis la variable d’environnement `CHROME_BIN` si Chrome se trouve ailleurs que dans le chemin Windows par défaut.

## Phase 8 — Assistant IA

Ouvre **Bibliothèque → Assistant IA** après avoir configuré Groq. L’assistant cherche dans les liens, consulte les analyses enregistrées et propose des changements de classement. Choisis les lignes à appliquer dans la carte de confirmation. L’historique conversationnel se gère depuis le même dialogue.

Le [rapport de phase 8](PHASE-8.md) décrit les outils, les permissions et la recette Chrome. Exécute `node --test tests/*.test.cjs` pour la suite automatisée et `node tests/agent-browser.cjs` pour le parcours Chrome simulé.

## Phase 9 — Espace de connaissances

Coche des liens dans la bibliothèque puis choisis **Interroger l’assistant** pour les comparer ou les résumer. Tu peux aussi rechercher un sujet dans le dialogue et revenir sur les résultats précédents. Les synthèses documentées affichent des liens sources résolus depuis la bibliothèque.

La barre latérale permet de retrouver et de renommer les conversations. Les préférences personnelles et les suggestions locales se règlent séparément de l’historique. Le [rapport de phase 9](PHASE-9.md) détaille les sources, le streaming, les limites et la recette Chrome.

## Version 1.0.0

Chrome 130 ou ultérieur. **Bibliothèque → Paramètres → Stockage local** permet d’exporter un JSON ou de vérifier un aperçu avant import. L’analyse automatique après capture se règle séparément de l’accès à Groq.

- [Guide d’installation, configuration IA et dépannage](release/GUIDE.md)
- [Politique de confidentialité](PRIVACY.md)
- [Rapport d’audit et matrice de validation](PHASE-10.md)
- [Dossier Chrome Web Store](release/STORE-LISTING.md)

Exécute `node --test tests/*.test.cjs` pour les tests et `scripts/build-release.ps1` pour créer le ZIP de production dans `dist`.
