# Installer et utiliser À traiter 1.0.0

## Installation

Chrome 130 ou ultérieur est requis. Pour une installation de test, extrais le ZIP dans un dossier de ton choix, ouvre chrome://extensions et active le mode développeur. Clique sur **Charger l’extension non empaquetée**, puis sélectionne le dossier contenant manifest.json. Pour une mise à jour en développement, recharge l’extension existante depuis le même dossier. Sauvegarde la bibliothèque avant une désinstallation ou un changement de profil.

## Utilisation

Le popup enregistre l’onglet actif, importe des URL ou des onglets et affiche les cinq liens récents. Le menu contextuel Chrome capture un hyperlien. Le bouton flottant ajoute du texte sélectionné à la fiche de la page lors de sa création. Le réglage de pause se trouve dans le menu du popup.

La bibliothèque contient les collections, tags, favoris, archives, filtres et outils d’organisation. Le Smart Organizer propose des changements et affiche leur impact avant approbation. La section Historique permet d’annuler les opérations compatibles. L’assistant exploite les liens sélectionnés et les analyses disponibles. Vérifie les sources des synthèses avant de t’en servir.

Dans **Paramètres → Stockage local**, exporte régulièrement les fiches et le catalogue. Pour restaurer un export, ouvre **Importer une sauvegarde**, choisis le traitement des doublons et vérifie l’aperçu. Une entrée existante reste inchangée.

## Configuration Groq

Dans **Bibliothèque → Paramètres**, ouvre les réglages IA. Active l’accès Groq, ajoute ta propre clé, actualise les modèles disponibles et sélectionne un modèle. Utilise le bouton de test de connexion. Décide séparément si les captures lancent une analyse et si un extrait de page peut être envoyé. La capture locale fonctionne sans clé.

## Dépannage

| Symptôme | Action |
| --- | --- |
| Réglage IA refusé | Vérifie la permission facultative Groq et les droits du projet associé à la clé. |
| Modèle indisponible | Actualise les modèles et sélectionne un modèle proposé par Groq pour ton projet. |
| Limite d’appels ou délai dépassé | Attends avant de relancer. Réduis le nombre de fiches et la taille de la demande. |
| Capture inaccessible | Vérifie que la page utilise HTTP ou HTTPS et que la capture est active. Utilise l’import d’URL si Chrome refuse l’extraction. |
| Stockage presque plein | Exporte la bibliothèque, nettoie les analyses orphelines et vérifie les fiches que tu peux archiver ou retirer. Archiver conserve la fiche et ne libère pas son espace. |
| Aperçu d’import obsolète | Actualise l’aperçu après l’ajout ou la modification intervenue dans l’autre onglet. |
| Assistant interrompu | Relance la demande. Les modifications restent soumises à confirmation. |
