# Phase 8 — Assistant IA et appels d’outils

## Architecture

Le dialogue Assistant IA du dashboard pilote un orchestrateur local. Le service worker traite chaque tour de modèle par la file AIService. AIProviderFactory fournit le client Groq déjà utilisé pour les analyses. Les gestionnaires, le moteur de recherche, le service de capture et le Smart Organizer exécutent ou préparent les opérations locales. L’extension conserve son manifeste et ses permissions.

| Module créé | Responsabilité |
| --- | --- |
| ai-agent/registry.js | Registre, schémas, niveau de risque, prompt système versionné et normalisation. |
| ai-agent/tools.js | Lectures métier, résultats bornés et préparation des écritures via les gestionnaires. |
| ai-agent/agent.js | Orchestration, contexte par tour, cache de recherche et historique local. |
| ai-agent/approval.js | Préparation, contrôle d’intégrité, approbation et exécution. |
| ai-agent/dashboard.js | Conversation, historique, statut, annulation et cartes d’approbation. |
| tests/agent.test.cjs | Registre, mémoire, confidentialité, outils et décisions simulées. |
| tests/agent-browser.cjs | Parcours conversation → aperçu → confirmation dans Chrome headless. |

Fichiers modifiés — ai/provider.js, ai/service.js, background.js, library.html, library.css, tests/ai.test.cjs et README.md.

## Outils et paramètres

Les propriétés inconnues sont refusées. Les chaînes et tableaux ont des bornes. Les listes d’identifiants acceptent jusqu’à 12 éléments. Un astérisque indique un paramètre facultatif.

| Outil | Paramètres |
| --- | --- |
| search_resources | query*, collectionId*, category*, days*, limit*, unclassified* |
| get_resource, get_resource_details | id |
| list_collections | query* |
| get_collection_details | id |
| list_tags | query*, unused* |
| get_library_stats | query* |
| find_similar_resources | id* |
| create_link_resource | url issue du message utilisateur |
| update_resource | id, title* et collectionId*, au moins un changement |
| archive_resource, restore_resource | id |
| create_collection | name, parentId* |
| rename_collection | id, name |
| move_collection | id, parentId* |
| create_tag | name |
| assign_tag, remove_tag | id de fiche, tagId |
| rename_tag | id, name |
| merge_tags | id source, targetId |
| analyze_resource | id |
| analyze_resources, summarize_resources, classify_resources, compare_resources | ids |
| analyze_library | aucun |
| generate_organization_plan | ids* |
| get_organization_plan, validate_organization_plan, apply_organization_plan | aucun, plan du tour courant |

## Appels et sécurité

Le fournisseur transmet les définitions natives aux modèles déclarés compatibles dans la liste Groq du dépôt. Le format prend en charge un appel par tour. L’adaptateur utilise le mode objet JSON et les schémas locaux si la capacité native est absente. La disponibilité du modèle dépend du projet Groq. Voir la [documentation officielle du Tool Calling local](https://console.groq.com/docs/tool-use/local-tool-calling).

Le service worker accepte l’appel IA depuis le dashboard de l’extension. Toute sortie passe par le registre local. Les identifiants doivent avoir été présentés dans un résultat ou mémorisés après une recherche. Les changements proposés utilisent uniquement les écritures prévues. La suppression définitive et l’exécution de code sont exclues.

Les statistiques sont calculées localement. Les lectures individuelles destinées au modèle utilisent les fiches éligibles à l’analyse automatique. Les notes personnelles et le texte intégral ne sont pas inclus dans le contexte conversationnel. Les URL du message sont remplacées par des alias temporaires, résolus localement après retour du modèle. La recherche, les titres et les libellés peuvent révéler des informations. Les exécutions d’analyse réutilisent les préférences et contrôles de la phase 6. Les données d’outils sont traitées comme non fiables.

Les tours sont limités à huit par défaut et configurables de un à huit. Une boucle répétée s’arrête. Le budget d’orchestration est de 90 secondes, avec le timeout, la file et le traitement des limites de débit du service IA existant pour chaque tour.

## Approbation et mémoire

Les lectures produisent immédiatement leurs résultats. Les écritures ont des cases décochées par défaut et une confirmation utilisateur. Le plan est lié aux arguments, au catalogue et aux fiches au moment de la préparation. Une modification de bibliothèque depuis la préparation bloque l’application. Les écritures ordinaires sélectionnées passent dans une transaction de préparation sous le verrou du catalogue. Les captures, analyses et opérations Smart Organizer suivent leurs propres parcours, avec un résultat individuel. Smart Organizer revalide les versions et conserve son historique d’annulation.

Le navigateur conserve au plus 20 conversations, leurs derniers messages nettoyés, des références et des extraits de résultats. L’utilisateur peut les supprimer. Un plan actif est lié à son instance de dashboard. Après rechargement, l’historique indique qu’il doit être régénéré. Le service worker ne conserve pas le fil conversationnel.

## Vérification

48 tests Node réussis sur réponses simulées, et trois parcours Chrome headless avec stockage simulé pour l’assistant, le popup et Smart Organizer.

1. Recharger l’extension décompressée dans chrome://extensions et configurer Groq dans les paramètres IA.
2. Ouvrir Bibliothèque puis Assistant IA. Demander de chercher des liens sur un sujet présent, puis faire référence aux résultats dans le message suivant.
3. Demander une création et un renommage. Vérifier les paramètres et confirmer une seule ligne.
4. Modifier la bibliothèque dans un autre onglet avant de confirmer un second plan. Vérifier le refus du plan périmé.
5. Demander des suggestions d’organisation et vérifier les opérations détaillées. Sélectionner des propositions compatibles et vérifier l’historique Smart Organizer.
6. Annuler une demande, rouvrir l’historique et supprimer la conversation de test.

## Limites

Les essais automatisés ne contactent pas Groq. La qualité de compréhension en conditions réelles dépend du modèle et du contexte borné. Les analyses de groupe sont séquentielles. Les outils de synthèse et de comparaison s’appuient sur les analyses valides existantes. L’aperçu permet d’éditer les arguments des actions directes. Les opérations Smart Organizer sont sélectionnables dans l’assistant et leurs paramètres se modifient dans le Smart Organizer dédié après régénération. Les actions ordinaires n’ont pas d’annulation dédiée. Les appels métier qui suivent une écriture confirmée peuvent échouer indépendamment et affichent leur résultat.
