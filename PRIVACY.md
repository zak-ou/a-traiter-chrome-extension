# Politique de confidentialité d’À traiter

Version 1.0.0 · 13 décembre 2026

À traiter aide à enregistrer, retrouver et organiser des liens. Le code de l’extension ne comporte ni télémétrie ni service de synchronisation exploité par le projet.

## Données locales

Chrome conserve sur l’appareil les liens enregistrés, titres, métadonnées, notes, tags, collections, favoris, archives, réglages et résultats d’analyse. Selon le parcours de capture, la fiche peut contenir un extrait borné de la page ou le texte sélectionné. Les conversations de l’assistant et l’historique d’organisation sont locaux. L’extension utilise les menus contextuels, la page active à la demande et une permission facultative pour sélectionner les onglets ouverts. Le script de sélection n’envoie le texte sélectionné au service interne qu’après une action de capture. La bibliothèque est limitée aux contextes de confiance de l’extension.

## Fournisseur IA et autres connexions

Groq reçoit les données nécessaires aux requêtes quand son accès est autorisé et l’IA activée. Selon la fonction, cela inclut le message saisi, certains titres et libellés, des résumés, des métadonnées, des extraits de résultats et une portion de contexte conversationnel. L’analyse après capture exige un réglage distinct. L’envoi d’extraits de page a son propre réglage. Le Smart Organizer propose aussi un réglage distinct d’inclusion des notes, désactivé par défaut. Les notes ne font pas partie du contexte habituel de l’assistant. Évite de coller des informations sensibles dans un message. La [politique de Groq](https://groq.com/privacy-policy) décrit le traitement par ce fournisseur.

L’extension n’envoie pas les cookies du navigateur à Groq. L’affichage d’un favicon peut contacter le site HTTPS associé au lien. L’ouverture d’un lien est une navigation Chrome vers le site sélectionné.

## Clé API

L’utilisateur fournit sa clé Groq personnelle. Elle est envoyée à Groq dans l’en-tête d’authentification. Elle reste dans le stockage de session de l’extension, ou dans l’IndexedDB locale si l’utilisateur choisit de la mémoriser. Un stockage dans le profil Chrome ne garantit pas la confidentialité face à une personne ou un logiciel qui contrôle ce profil. Les réglages IA permettent de remplacer ou d’effacer la clé et de désactiver Groq.

## Accès, export et suppression

Les notes, liens et métadonnées peuvent être consultés et modifiés dans la bibliothèque. **Paramètres → Stockage local** permet d’exporter les fiches et le catalogue dans un JSON. Le fichier contient les données personnelles enregistrées. Les clés de configuration, conversations et journaux IA sont exclus. L’export masque certains motifs courants de secrets présents dans les champs, avec les limites d’un filtrage heuristique. Vérifie le fichier avant de le partager.

La bibliothèque permet de supprimer les fiches et l’assistant permet de supprimer les conversations. La désinstallation retire les données locales de l’extension dans ce profil. Les sauvegardes téléchargées restent sous ton contrôle. Pour les données déjà transmises, consulte la politique du fournisseur concerné.

Pour une question sur l’extension, contacte le mainteneur par le canal d’assistance de la fiche Chrome Web Store ou via le [dépôt du projet](https://github.com/zak-ou/a-traiter-chrome-extension).
