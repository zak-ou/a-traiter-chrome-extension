# Refonte du gestionnaire de liens

Le popup concentre la capture de l’onglet actif, l’ajout de liens et l’accès à la bibliothèque. Il affiche cinq liens récents avec favicon, domaine, date et état IA. Le menu de chaque ligne donne accès à l’édition, au déplacement, aux favoris, à l’archivage et à la suppression confirmée. La roue dentée contient la pause.

Les filtres, tris, archives, collections, tags, statistiques et fonctions IA se consultent dans le tableau de bord. Son bouton Ajouter un lien demande uniquement l’URL. Les anciennes fiches restent éditables depuis leurs détails.

## Capture et modèle

Le popup et le dashboard envoient les demandes au service worker. Les menus Chrome utilisent le véritable href pour un hyperlien et l’URL de la page pour le menu page. Le bouton flottant ajoute le texte sélectionné à la note lors de la première capture de la page. Pour un lien déjà présent, sa note reste intacte.

Le service valide HTTP ou HTTPS, refuse les identifiants intégrés à une URL et compare les URL sous le verrou du catalogue. Il conserve les paramètres fonctionnels. Un doublon peut être ouvert ou recevoir des métadonnées supplémentaires accessibles. Dans les lots, chaque ligne est indépendante. L’accès aux onglets utilise la permission facultative existante.

Les fiches Web exposent kind LINK. Le champ link reste l’emplacement de l’URL et type porte la catégorie. Les nouvelles captures enregistrent canonicalUrl, captureSource, metadataStatus, metadataSources et manuallyEditedFields. Les titres, descriptions et autres valeurs extraites restent consultables dans les données originales. Les anciennes fiches Web reçoivent le type LINK à la lecture avec une protection conservatrice de leurs champs. Le stockage est conservé sans migration destructive.

L’analyse se fait après la sauvegarde, avec la file AIService existante. Les analyses automatiques et relances forcées des nouvelles captures peuvent enrichir les champs non protégés. Les notes sont exclues des mises à jour IA. Les extraits bornés d’une page active utilisent l’autorisation existante de partage du contenu. Une analyse sur les seules métadonnées est partielle et ne produit pas de résumé de page. Les paramètres IA du dashboard permettent de désactiver Groq.

## Vérification

40 tests Node passent, dont un scénario couvrant les sources de capture, les URL fonctionnelles, le verrou sur les doublons, la pause et la compatibilité des fiches historiques. Les tests Chrome headless du popup et de Smart Organizer passent avec stockage simulé. Les scénarios IA automatisés existants utilisent des réponses simulées.

1. Recharger l’extension dans chrome://extensions et ouvrir une page HTTP ou HTTPS dans un profil de test.
2. Enregistrer la page depuis le popup, puis vérifier sa présence avant la fin de l’analyse.
3. Faire un clic droit sur un hyperlien et enregistrer son adresse. Tester aussi le bouton flottant après avoir sélectionné du texte.
4. Coller plusieurs URL dont une invalide et un doublon. Retirer une ligne. Ajouter plusieurs onglets Web depuis le même panneau.
5. Ouvrir un lien récent, puis tester Modifier, Déplacer, Favoris et Archiver. Vérifier la pause via la roue dentée.
6. Désactiver Groq et enregistrer un lien. Pour tester Groq, réactiver le fournisseur puis modifier manuellement le titre avant de relancer l’analyse. Vérifier que le titre et la note restent intacts.

## Limites

La capture multiple compacte prend en charge les URL collées et les onglets ouverts. L’ancien écran qui listait tous les hyperliens d’une page et proposait un classement par ligne a quitté le popup. La capture par clic droit et le classement groupé dans la bibliothèque restent disponibles. Les URL collées utilisent les informations disponibles localement. Le contrôle dans un profil Chrome avec une vraie clé Groq reste à faire.

## Fichiers

Créés — link-capture.js, quick-links.css, tests/link-capture.test.cjs, tests/link-popup-browser.cjs et ce rapport.

Modifiés — background.js, metadata-extractor.js, card-storage.js, resource-manager.js, library-store.js, ai/analysis.js, popup.html, popup.js, library.html, library.js et README.md.
