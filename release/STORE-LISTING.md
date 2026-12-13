# Fiche Chrome Web Store

## Identité

**Nom** À traiter
**Langue** Français
**Catégorie proposée** Productivité
**Finalité unique** Enregistrer, organiser et retrouver les liens Web de sa bibliothèque personnelle.

## Description courte

Enregistrez, organisez et retrouvez vos liens dans une bibliothèque locale, avec un assistant IA facultatif.

## Description détaillée

Enregistrez l’onglet actif en un clic, importez plusieurs URL ou utilisez le menu contextuel Chrome. Retrouvez ensuite vos liens par recherche, collection, tag, favori ou statut.

Le Smart Organizer repère les doublons et prépare des suggestions de classement. Vous choisissez les changements à appliquer. L’assistant IA peut résumer et comparer les ressources disponibles et indiquer les liens sources. L’IA nécessite une clé Groq personnelle et reste facultative.

La bibliothèque est stockée dans Chrome. Les paramètres proposent un export JSON et un aperçu avant import. Les usages de Groq et les réglages de partage sont détaillés dans la politique de confidentialité.

## Permissions à déclarer

| Permission | Usage |
| --- | --- |
| storage | Enregistrer la bibliothèque, les paramètres, les analyses et l’historique localement. |
| activeTab et scripting | Lire les métadonnées et, selon les réglages, un extrait borné de l’onglet choisi lors d’une capture. |
| contextMenus | Enregistrer une page, un lien ou une sélection depuis le menu Chrome. |
| Script de contenu HTTP(S) | Afficher le bouton flottant après une sélection. La mise en pause masque le bouton et les entrées de capture. |
| tabs, facultative | Afficher les URL et titres des onglets pour l’import groupé. |
| https://api.groq.com/*, facultative | Envoyer les requêtes IA autorisées à Groq et authentifier la demande avec la clé fournie par l’utilisateur. |

## Éléments disponibles

- Icône [128 × 128](../icon-128.png).
- Captures [Bibliothèque](store/bibliotheque.png) et [Assistant](store/assistant.png), 1 280 × 800.
- Visuel promotionnel [440 × 280](store/promo-440x280.png).
- [Politique de confidentialité](../PRIVACY.md) à héberger à une adresse publique stable.
- [Guide d’installation et d’utilisation](GUIDE.md).
- [Notes de version](RELEASE-NOTES.md).

## Publication par le propriétaire

1. Vérifier le compte développeur et l’authentification à deux facteurs, puis créer ou sélectionner l’élément à publier.
2. Téléverser le ZIP depuis le tableau de bord développeur. Choisir la catégorie, les pays et les paramètres de visibilité.
3. Compléter le formulaire de confidentialité selon les données réellement traitées. Publier le lien vers la politique, justifier les permissions et valider la déclaration Limited Use applicable.
4. Ajouter les visuels et suivre les champs demandés par la console. Ajouter une vidéo si le formulaire la requiert.
5. Tester avec une clé Groq et le projet de production. Soumettre à la revue Google une fois les déclarations vérifiées.

Références Google — [Préparer une extension](https://developer.chrome.com/docs/webstore/prepare), [Fiche Store](https://developer.chrome.com/docs/webstore/cws-dashboard-listing), [Images](https://developer.chrome.com/docs/webstore/images), [Règles du programme](https://developer.chrome.com/docs/webstore/program-policies/policies), [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use).
