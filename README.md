# À traiter

**À traiter** est une extension Chrome pour mettre de côté un lien, un bug, une notion ou une idée et y revenir plus tard. Un titre suffit pour créer une fiche. L’extension utilise HTML, CSS et JavaScript natifs avec Manifest V3.

## Installation dans Chrome

1. Récupère le dossier du projet. Si tu as téléchargé une archive ZIP depuis GitHub, extrais-la.
2. Ouvre `chrome://extensions` et active le **Mode développeur**.
3. Clique sur **Charger l’extension non empaquetée** et sélectionne le dossier qui contient `manifest.json`.
4. Ouvre le menu des extensions et clique sur **À traiter**. Tu peux aussi l’épingler à la barre d’outils.

Après une modification du code, clique sur **Recharger** dans `chrome://extensions`, puis actualise les pages Web déjà ouvertes pour remettre le bouton flottant à jour.

## Prise en main

1. Ouvre le popup, clique sur **Nouvelle fiche**, saisis « Comprendre les webhooks » et clique sur **Enregistrer**. La fiche apparaît dans **À traiter** avec le type **Autre**.
2. Pour garder une page, ouvre **Nouvelle fiche** sur cette page, clique sur **Capturer cette page**, puis vérifie le titre et le lien avant d’enregistrer.
3. Pour garder un extrait, sélectionne du texte sur une page Web. Clique sur **+ À traiter** près du texte ou choisis **Ajouter à « À traiter »** dans le menu clic droit. L’extrait est enregistré directement dans la note d’une nouvelle fiche.
4. Quand tu as terminé, ouvre la fiche avec **Modifier** pour compléter ta note, enregistre, puis clique sur **Marquer comme traitée**. Tu retrouves la fiche dans la bibliothèque en choisissant le statut **Traité**.

## Mettre les captures en pause

Coche **Mettre les captures en pause** dans le popup pour désactiver la capture de l’onglet et masquer les deux raccourcis de sélection. Tu peux toujours consulter, modifier et ajouter manuellement des fiches. Le réglage est conservé dans le profil du navigateur. Décoche la case pour reprendre les captures.

Pour désactiver toute l’extension, utilise son interrupteur dans `chrome://extensions`.

## Collections et tags

Depuis le popup, ouvre **Bibliothèque** pour naviguer entre toutes les ressources, les fiches non classées, les favoris et les archives. **Inbox · Non classées** regroupe les ressources sans collection, quel que soit leur statut de traitement. Le chemin cliquable au-dessus de la liste permet de remonter dans l’arborescence.

- Crée une collection ou une sous-collection et choisis son nom, sa description, sa couleur, son icône et son ordre. Le menu **Actions** permet de la modifier, de la déplacer, de la fusionner ou de la supprimer.
- À la suppression d’une collection, choisis où déplacer ses ressources et ses sous-collections. Lors d’une fusion, l’aperçu indique le nombre d’éléments concernés et demande un nouveau nom pour chaque sous-collection en conflit.
- Les tags sont partagés entre les fiches. La liste affiche d’abord les plus utilisés et indique les tags inutilisés. En saisissant un nom dans un sélecteur, tu peux choisir un tag existant ou en créer un.
- Sélectionne plusieurs ressources pour les déplacer, ajouter ou retirer des tags, changer leur statut ou leur priorité, les mettre en favoris ou les archiver. Tu peux aussi faire glisser une collection ou les ressources sélectionnées vers une collection. Les menus offrent les mêmes destinations au clavier. L’ordre entre collections s’ajuste dans leur formulaire.
- Dans le popup, **Classer** ouvre les champs de collection et de tags. En capture multiple, choisis une collection et des tags communs, puis ajoute les tags propres à chaque ressource dans sa ligne.

Les filtres de la bibliothèque se combinent avec la collection et ses descendants. Pour les tags, **Tous les tags** exige qu’ils soient tous présents, **Au moins un tag** accepte une correspondance partielle, et **Sans tags** isole les fiches sans tag.

## Tableau de bord et recherche locale

Clique sur **Ouvrir ma bibliothèque** dans le popup. L’extension réactive l’onglet de bibliothèque existant lorsqu’il est ouvert. La **Vue d’ensemble** affiche les statistiques de tes fiches, leur progression et les derniers ajouts et consultations. Clique sur le titre d’une ressource pour ouvrir ses détails ou la modifier.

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

## Gérer et capturer des ressources

Le formulaire permet de choisir le type, la priorité et le statut. Une note, un bug ou une idée de projet peut être enregistré sans URL. Dans la liste, tu peux ajouter un favori, archiver une fiche ou la restaurer depuis **Archives**. La recherche porte aussi sur la description et le domaine. Les filtres par type, statut, priorité et favoris se combinent avec le tri par date d’ajout, modification ou titre.

- **Capturer cette page** préremplit le titre, le lien, les métadonnées disponibles et un type suggéré, que tu peux corriger. Les métadonnées du document sont lues avec `activeTab` et `scripting` au clic.
- **Capturer les ressources de cette page** affiche les liens HTTP et HTTPS présents dans la page active, sans ouvrir les destinations. Tu peux changer leur titre et leur type, puis sélectionner les liens à enregistrer.
- **Coller des URL** accepte une URL par ligne. La prévisualisation compte les lignes invalides et les liens répétés, puis laisse choisir parmi les liens valides.
- **Choisir des onglets ouverts** demande la permission facultative `tabs` pour lire l’URL, le titre et le favicon des onglets Web. Si Chrome ferme le popup après la demande, rouvre-le et relance la commande.

Un doublon est signalé quand l’URL correspond à une fiche existante, après retrait des paramètres de suivi courants. Tu peux l’ignorer, ouvrir la fiche existante, en mettre à jour le titre et le type en conservant ses notes, ou confirmer un enregistrement séparé.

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
- **Capture de la page active** : bouton *Capturer cette page* dans le formulaire pour remplir automatiquement le titre et l'URL de l'onglet actif (`http://` ou `https://`).
- **Capture directe du texte sélectionné** (pages `http://*/*` et `https://*/*`) :
  - **Bouton flottant `+ À traiter`** qui apparaît près de la sélection sur la page pour enregistrer en un clic.
  - **Menu contextuel** au clic droit : *Ajouter à « À traiter »*.
- **Badge sur l'icône** : affiche le nombre de fiches en attente (`99+` au-delà de 99, masqué lorsqu'il n'y en a aucune).
- **Stockage local** : les fiches sont enregistrées dans `chrome.storage.local` sous le préfixe `card:`.

## Structure du projet

| Fichier | Rôle |
| --- | --- |
| `manifest.json` | Configuration Manifest V3, permissions (`storage`, `activeTab`, `contextMenus`) et déclaration du script de contenu. |
| `popup.html` | Structure HTML du popup (barre supérieure, formulaire repliable, filtres, liste des fiches, dialogue de suppression). |
| `popup.css` | Mise en page (`400px` de large), thèmes clair et sombre automatiques (`prefers-color-scheme`), badges par type et styles du formulaire et des cartes. |
| `popup.js` | Logique du popup : chargement/enregistrement, recherche, filtres, édition, changement de statut, suppression et synchronisation via `chrome.storage.onChanged`. |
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

1. Depuis une version précédente, crée une fiche avec un titre, une note et un lien, puis marque-la comme traitée.
2. Recharge l’extension depuis `chrome://extensions`, en gardant la même installation. Dans la bibliothèque, sélectionne le statut **Traité** et vérifie que la fiche et son lien sont toujours présents.
3. Modifie sa note, remets-la dans **À traiter**, ferme le popup et rouvre-le. Vérifie que la nouvelle note persiste.
4. Actualise une page HTTPS et vérifie que la capture par le popup et la capture de texte créent toujours de nouvelles fiches. Active ensuite la pause et vérifie que les captures sont suspendues.
5. Sur une page comportant plusieurs liens, ouvre **Capturer les ressources de cette page**. Modifie le titre d’une ligne, sélectionne deux liens, puis enregistre. Seules ces deux fiches doivent apparaître.
6. Colle deux URL valides, une ligne invalide et une variante d’une URL avec `utm_source=test`. Vérifie le compte des entrées ignorées. Si la fiche existe déjà, teste la mise à jour avec une note personnelle déjà renseignée.
7. Ouvre deux onglets Web et un onglet interne à Chrome. Lance **Choisir des onglets ouverts**, autorise l’accès et enregistre un seul des deux onglets Web. Vérifie qu’il persiste après réouverture du popup.
8. Hors connexion, crée une note sans URL, modifie sa priorité, ajoute-la aux favoris, archive-la puis restaure-la. Vérifie les filtres et le tri.
9. Dans la bibliothèque, crée **Développement › Backend › Kafka**. Classe deux ressources dans Kafka, puis active et désactive **Inclure les sous-collections** depuis Backend pour vérifier les résultats. Essaie de déplacer Développement dans Kafka. L’opération doit être refusée.
10. Crée deux collections contenant chacune une sous-collection nommée **Docs**. Fusionne-les, saisis un nouveau nom pour résoudre le conflit, puis vérifie le chemin et les notes des ressources. Supprime ensuite la collection cible en choisissant des destinations pour les ressources et les sous-collections.
11. Crée deux tags, assigne-les à plusieurs fiches et teste **Tous les tags**, **Au moins un tag** et **Sans tags**. Fusionne les tags, puis supprime le tag restant. Les fiches doivent rester disponibles.
12. Dans le popup, importe deux URL, applique une collection et un tag communs, puis ajoute un tag propre à une ligne. Rouvre le popup et la bibliothèque pour vérifier les affectations et la provenance. Teste aussi un déplacement groupé et un déplacement par glisser-déposer.
13. Clique deux fois sur **Ouvrir ma bibliothèque** depuis le popup. Vérifie que Chrome revient au même onglet. Capture une page pendant que la bibliothèque est ouverte et vérifie que la nouvelle fiche apparaît sans rechargement.
14. Cherche `sprng boot`, combine un filtre de statut et un tag, enregistre la vue, puis alterne liste, grille et tableau. Rouvre l’onglet et vérifie que la vue enregistrée et la préférence d’affichage sont toujours disponibles.
15. Ouvre une fiche via **Ctrl+K**, modifie sa description, puis vérifie sa note et sa date de dernière consultation. Passe au thème sombre, puis ouvre le popup pour vérifier que le thème suit. Teste une restauration groupée et annule une suppression groupée avant de la confirmer sur des fiches de test.

### Tests automatisés

Exécute `node --test tests/resources.test.cjs` depuis le dossier du projet. Cette suite utilise un stockage simulé et vérifie les fiches historiques, les écritures locales, le classement, l’extraction et la validation des lots.

## Phase 7 — Smart Organizer

Ouvre **Bibliothèque → Smart Organizer → Analyser ma bibliothèque**. Le calcul est local par défaut. Les rubriques Doublons, Collections, Tags, À organiser et Relations permettent de vérifier les constats. Dans Suggestions, compare les chemins, modifie les cibles puis accepte ou refuse les lignes. Seul **Appliquer les changements approuvés** écrit le lot confirmé. **Historique** permet d’annuler les modifications encore compatibles.

Le réglage IA est facultatif. Groq reçoit alors des échantillons de titres et de libellés, complétés uniquement par les champs autorisés. Les notes personnelles sont exclues par défaut. Les protections du classement et des tags s’appliquent aux déplacements individuels et retraits. Vérifie séparément les fusions qui réaffectent toutes les associations de la source. Une ressemblance ne supprime aucune fiche.

Consulte le [rapport de phase 7](PHASE-7.md) pour les choix techniques, les tests et la procédure Chrome. Lance `node --test tests/*.test.cjs` avec Node 22 récent. Le test supplémentaire `node tests/organizer-browser.cjs` utilise Chrome en mode headless avec stockage simulé. Définis la variable d’environnement `CHROME_BIN` si Chrome se trouve ailleurs que dans le chemin Windows par défaut.
