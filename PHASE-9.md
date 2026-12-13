# Phase 9 — Assistant personnel et espace de connaissances

## Architecture et fichiers

La phase réutilise le registre, l’orchestrateur, les confirmations et la mémoire conversationnelle de la phase 8. Le dashboard collecte la sélection. Les outils de l’agent récupèrent les preuves localement. Le service worker appelle le fournisseur avec AIService et AIProviderFactory. Les gestionnaires et Smart Organizer restent les points d’entrée métier des modifications approuvées.

| Fichier créé | Responsabilité |
| --- | --- |
| ai-assistant/knowledge.js | Récupération locale, collecte des preuves, recommandations et validation des citations. |
| ai-assistant/conversations.js | Normalisation des conversations, pagination et préférences personnelles. |
| ai-assistant/stream.js | Lecture bornée du flux Groq, reconstruction du résultat et aperçu filtré. |
| tests/assistant-stream.test.cjs | Découpage des trames, réponse texte, appel natif et interruption simulée. |
| PHASE-9.md | Rapport et recette Chrome. |

Fichiers modifiés — ai-agent/agent.js, ai-agent/dashboard.js, ai-agent/registry.js, ai-agent/tools.js, ai/provider.js, ai/service.js, background.js, library.html, library.css, library.js, tests/ai.test.cjs, tests/agent.test.cjs, tests/agent-browser.cjs et README.md.

## Conversations, sélection et mémoire

L’historique local lit les anciennes conversations et complète leur titre, dates et contexte. La barre latérale permet la reprise, le renommage, la suppression et la recherche paginée. Les 20 dernières conversations sont conservées avec au plus 30 messages chacune. Un état structuré conserve le dernier sujet, l’outil de récupération et l’ordre des derniers résultats pour des demandes telles que « résume les cinq premiers ». Le contexte envoyé retient au plus deux messages récents, un extrait du résultat précédent, des outils récents et un maximum de cinq preuves. Le plafond de chaque requête est de 8 000 caractères.

Depuis une sélection, **Interroger l’assistant** joint jusqu’à 12 liens et permet de les retirer individuellement. Les liens privés détectés restent exclus du contexte de connaissance. Le détail et le format se règlent dans **Préférences personnelles**. Cette mémoire facultative est indépendante des conversations. Les recommandations locales peuvent être désactivées séparément.

## Recherche, analyses et sources

La recherche réutilise la pondération du moteur local sur l’URL, le titre, le domaine, la description, le résumé, la collection et les tags. Elle ajoute des scores pour les concepts et les extraits. Les concepts et résumés d’une analyse de phase 6 sont réutilisés si son empreinte est encore valide. La composante sémantique combine les concepts, les sujets et les technologies déjà extraits. Elle repose sur la correspondance des termes. Une correspondance peut donc manquer lorsque seul un synonyme relie la demande au document.

Les outils de lecture fournissent des preuves pour les résumés individuels et groupés, les comparaisons et les synthèses thématiques. Le modèle reçoit le niveau de preuve de chaque source, extrait, résumé enregistré ou métadonnées. Le partage d’extraits est soumis au réglage IA existant, et les extraits sont bornés et nettoyés. L’assistant précise lorsque aucune source n’a été confirmée après une récupération. Les résultats s’appuient sur les informations disponibles et la synthèse n’est pas exhaustive.

Le modèle renvoie les identifiants des sources qu’il déclare utiliser. L’orchestrateur refuse un identifiant absent des preuves effectivement envoyées. Le dashboard résout les liens depuis les fiches locales au moment de l’affichage. Une fiche supprimée ou devenue privée s’affiche comme indisponible. Ce contrôle vérifie la provenance des citations. Il ne prouve pas automatiquement que chaque phrase de la synthèse est soutenue par la source. Les réponses se copient, leur question peut être reprise, et les sources sont directement accessibles.

## Streaming et confidentialité

Les tours natifs utilisent le streaming Chat Completions de Groq. Les appels d’outils sont reconstruits puis validés après la fin du flux. L’aperçu indique une génération en cours et peut être interrompu. Il affiche temporairement des mots de la réponse, dans un élément textuel. Le client remplace l’aperçu par la réponse finale validée. Lorsqu’un modèle utilise le mode JSON de secours ou refuse le streaming, l’interface affiche la progression des outils puis le résultat complet. Voir la [documentation Groq sur le streaming](https://console.groq.com/docs/text-chat) et les [appels locaux](https://console.groq.com/docs/tool-use/local-tool-calling).

Les notes et les URL complètes saisies pour la capture restent hors du contexte de connaissances. Les messages, libellés, résumés et extraits autorisés sont envoyés à Groq lorsqu’ils sont nécessaires. Le texte provenant des pages et des outils est non fiable. Les décisions du modèle passent par le registre et les autorisations de la phase 8. Les recommandations sont calculées pendant l’utilisation de l’assistant, sans appel API en arrière-plan.

## Vérification

55 tests Node et trois parcours Chrome headless avec services simulés couvrent le popup, le Smart Organizer et l’assistant. Le test Chrome de l’assistant valide le contrôle avant écriture, le contexte d’une fiche sélectionnée et la présence du lien cité. L’essai synthétique de 1 001 fiches a pris 420 ms lors du dernier essai sur cette machine, modèle simulé compris.

1. Recharger l’extension décompressée dans chrome://extensions et configurer Groq.
2. Ouvrir la bibliothèque, cocher deux liens et cliquer sur **Interroger l’assistant**.
3. Demander une comparaison, puis une synthèse courte. Ouvrir une source et vérifier qu’elle correspond à une fiche enregistrée.
4. Rechercher un sujet puis demander de résumer les premiers résultats. Tester le cas sans résumé disponible.
5. Renommer la conversation, la rechercher, la reprendre puis la supprimer.
6. Modifier les préférences et annuler une réponse en cours. Tester enfin une demande de déplacement et vérifier que l’écriture attend la confirmation.

Les tests ne mesurent pas la latence réelle de Groq et ne vérifient pas la qualité de synthèse avec une clé réelle. Les synthèses restent dans les conversations. Leur copie est disponible, tandis que le modèle de la bibliothèque reste centré sur les liens.
