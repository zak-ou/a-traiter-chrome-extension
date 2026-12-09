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
4. Quand tu as terminé, ouvre la fiche avec **Modifier** pour compléter ta note, enregistre, puis clique sur **Marquer comme traitée**. Tu retrouves la fiche dans **Traité**.

## Mettre les captures en pause

Coche **Mettre les captures en pause** dans le popup pour désactiver la capture de l’onglet et masquer les deux raccourcis de sélection. Tu peux toujours consulter, modifier et ajouter manuellement des fiches. Le réglage est conservé dans le profil du navigateur. Décoche la case pour reprendre les captures.

Pour désactiver toute l’extension, utilise son interrupteur dans `chrome://extensions`.

## Gérer et capturer des ressources

Le formulaire permet de choisir le type, la priorité et le statut. Une note, un bug ou une idée de projet peut être enregistré sans URL. Dans la liste, tu peux ajouter un favori, archiver une fiche ou la restaurer depuis **Archives**. La recherche porte aussi sur la description et le domaine. Les filtres par type, statut, priorité et favoris se combinent avec le tri par date d’ajout, modification ou titre.

- **Capturer cette page** préremplit le titre, le lien, les métadonnées disponibles et un type suggéré, que tu peux corriger. Les métadonnées du document sont lues avec `activeTab` et `scripting` au clic.
- **Capturer les ressources de cette page** affiche les liens HTTP et HTTPS présents dans la page active, sans ouvrir les destinations. Tu peux changer leur titre et leur type, puis sélectionner les liens à enregistrer.
- **Coller des URL** accepte une URL par ligne. La prévisualisation compte les lignes invalides et les liens répétés, puis laisse choisir parmi les liens valides.
- **Choisir des onglets ouverts** demande la permission facultative `tabs` pour lire l’URL, le titre et le favicon des onglets Web. Si Chrome ferme le popup après la demande, rouvre-le et relance la commande.

Un doublon est signalé quand l’URL correspond à une fiche existante, après retrait des paramètres de suivi courants. Tu peux l’ignorer, ouvrir la fiche existante, en mettre à jour le titre et le type en conservant ses notes, ou confirmer un enregistrement séparé.

## Fonctionnalités

- **Gestion complète des fiches** : créer, modifier, passer entre les statuts *À traiter* et *Traité*, et supprimer avec boîte de confirmation.
- **Types de fiches** : `Notion`, `Bug`, `Lien`, `Idée` et `Autre`, avec badges colorés dans la liste.
- **Recherche et filtres** : recherche instantanée (insensible à la casse et aux accents) sur le titre, la note et le lien, combinée à un filtre par type et aux onglets `À traiter` / `Traité` avec compteurs.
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

Les collections et tags pourront avoir leurs propres identifiants locaux. Les paramètres IA, les traitements en file, les conversations et l’historique d’actions seront stockés séparément des fiches dans les phases prévues. Cette première phase conserve `chrome.storage.local`. Le choix d’IndexedDB pourra être réévalué au moment d’ajouter la recherche et les opérations en masse.

### Vérifier une mise à jour

1. Depuis une version précédente, crée une fiche avec un titre, une note et un lien, puis marque-la comme traitée.
2. Recharge l’extension depuis `chrome://extensions`, en gardant la même installation. Ouvre **Traité** et vérifie que la fiche et son lien sont toujours présents.
3. Modifie sa note, remets-la dans **À traiter**, ferme le popup et rouvre-le. Vérifie que la nouvelle note persiste.
4. Actualise une page HTTPS et vérifie que la capture par le popup et la capture de texte créent toujours de nouvelles fiches. Active ensuite la pause et vérifie que les captures sont suspendues.
5. Sur une page comportant plusieurs liens, ouvre **Capturer les ressources de cette page**. Modifie le titre d’une ligne, sélectionne deux liens, puis enregistre. Seules ces deux fiches doivent apparaître.
6. Colle deux URL valides, une ligne invalide et une variante d’une URL avec `utm_source=test`. Vérifie le compte des entrées ignorées. Si la fiche existe déjà, teste la mise à jour avec une note personnelle déjà renseignée.
7. Ouvre deux onglets Web et un onglet interne à Chrome. Lance **Choisir des onglets ouverts**, autorise l’accès et enregistre un seul des deux onglets Web. Vérifie qu’il persiste après réouverture du popup.
8. Hors connexion, crée une note sans URL, modifie sa priorité, ajoute-la aux favoris, archive-la puis restaure-la. Vérifie les filtres et le tri.

### Tests automatisés

Exécute `node --test tests/resources.test.cjs` depuis le dossier du projet. Cette suite utilise un stockage simulé et vérifie les fiches historiques, les écritures locales, le classement, l’extraction et la validation des lots.
