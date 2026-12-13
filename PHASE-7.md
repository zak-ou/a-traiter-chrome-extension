# Phase 7 — Smart Organizer

## Point de départ

Le dépôt au commit 837674d contient les modèles versionnés, la migration des anciens tags, les captures, la bibliothèque, le catalogue, les filtres locaux et le moteur de recherche. Le service worker expose déjà AIService, AIProviderFactory, Groq et les analyses de fiches. Le manifeste MV3, les permissions et le fournisseur restent inchangés. Aucun serveur ni client IA supplémentaire.

## Fichiers et parcours d’une analyse

| Fichier créé | Responsabilité |
| --- | --- |
| `organizer/snapshot.js` | Inventaire local, empreintes et statistiques par type, collection et besoin. |
| `organizer/detection.js` | URL, empreintes du contenu, groupes proches et relations locales. |
| `organizer/optimizers.js` | Analyse des collections, des tags et du classement de chaque fiche. |
| `organizer/semantic.js` | Échantillonnage, cache de session, messages AIService, validation du JSON. |
| `organizer/planner.js` | Orchestration, sélection, plan et décisions. |
| `organizer/validator.js` | Contrôle des approbations, références, conflits et versions. |
| `organizer/executor.js` | Préparation et application groupée sous verrou. |
| `organizer/history.js` | Journal et restauration ciblée. |
| `organizer/dashboard.js` | Dialogue, neuf rubriques, pagination par 20, progression et annulation. |
| `tests/organizer.test.cjs` | Tests métier et mesures sur données synthétiques. |
| `tests/organizer-browser.cjs` | Parcours du tableau de bord dans un profil Chrome temporaire. |
| `PHASE-7.md` | Rapport et recette. |

Fichiers modifiés — `library-store.js` partage les fonctions internes des gestionnaires entre commandes unitaires et lots. `library.html` et `library.css` intègrent le dialogue. `background.js` calcule, sur option, les besoins de classement et les tags des 50 dernières fiches du lot capturé. `README.md` décrit l’accès et les tests.

### Détection locale

- L’API URL normalise l’hôte. Le détecteur retire les slashs finaux, les ancres ordinaires et une liste limitée de paramètres publicitaires. Il garde les routes de type #/, #!, les fragments contenant = ou ? et les autres paramètres fonctionnels. Une ancre métier atypique peut nécessiter une vérification.
- Le texte extrait non vide est comparé par SHA-256 sans transformer son contenu. Les notes, descriptions et résumés ne servent pas de preuve d’identité. Les groupes exacts sont indépendants du seuil de ressemblance.
- Un index inversé borné retient jusqu’à 16 termes, 12 voisins récents par terme et 32 candidats par fiche. Jusqu’à quatre paires documentées sont considérées par fiche. Le coefficient de Dice pondère titre (0,78), texte et concepts (0,18), tags (0,06). Le domaine et la collection apportent chacun 0,04. Le score est plafonné à 0,99. Le seuil initial est de 65 %. Les poids sont heuristiques. Un domaine ou un tag seul ne suffit pas.
- La comparaison manuelle affiche les notes localement. Conserver et ignorer mémorisent la décision par empreinte. Choisir la principale ajoute des opérations MARK_DUPLICATE à examiner. La suppression reste réservée au parcours séparé de la bibliothèque.
- Les besoins se recoupent. Le compteur distinct utilise les identifiants des fiches concernées. L’état INBOX ou une confiance faible signale une révision possible.

### Classement et IA

Les profils comparent noms, mots des titres et tags sur 30 fiches au plus par groupe. Les règles signalent les collections vides, celles de plus de 100 fiches, les sujets dispersés, les variantes de noms, les tags génériques et inutilisés. Un libellé spécifique peut devenir enfant d’un sujet plus large. Trois fiches partageant un tag dans un même classement peuvent justifier une nouvelle collection. Le plan peut aussi reprendre le premier niveau manquant d’un chemin proposé en phase 6. Les fusions locales de collections exigent des noms équivalents, du contenu commun et des feuilles. Les tags sont comparés sans casse ni espaces. Les fusions dédupliquent les associations, gardent la cible et réunissent les descriptions.

La phase 6 est réutilisée uniquement si sa version de prompt et son empreinte source concordent. Les décisions de refus sont prises en compte. Les classements existants et les retraits de tags sont protégés par défaut car la provenance manuelle n’est pas toujours connue. Une fusion approuvée modifie les associations concernées. Aucun titre ou note n’est réécrit.

L’analyse globale est toujours lancée manuellement. La comparaison Groq est désactivée par défaut et confirmée avant envoi. Les candidats comprennent des paires de ressources, collections ou tags. Chaque demande décrit au plus trois paires, avec deux exemples par groupe et des textes nettoyés et tronqués. Les pages exclues par le filtre de capture automatique, les notes de type NOTE et les sélections ne servent pas d’exemples. Les noms de catalogue peuvent eux-mêmes être privés. Vérifier les réglages avant activation.

Cinq demandes logiques au maximum passent séquentiellement par AI_GENERATE_TEXT avec la file, le délai et la reprise limitée du service existant. Les données externes sont signalées comme non fiables. Chaque réponse doit référencer des indices locaux uniques et fournir un type autorisé, une justification et une confiance entre 0 et 1. Les sept relations prévues sont reconnues. Les prérequis, alternatives et complémentarités nécessitent une interprétation IA. Aucun code ni identifiant arbitraire du modèle n’est exécuté. Une erreur laisse les résultats locaux disponibles.

### Plan, validation et annulation

Le plan en mémoire contient un UUID, une date, l’empreinte de bibliothèque, un état, les opérations et les décomptes par type. Les listes acceptées et refusées sont dérivées des états individuels. Les dix types prévus sont pris en charge ainsi que ADD_SUMMARY. Modifier une cible invalide l’acceptation. Le bouton d’application affiche le nombre de fusions et demande confirmation. L’approbation reste obligatoire même dans les paramètres.

Le gestionnaire recharge la bibliothèque sous le verrou existant. Le validateur compare le catalogue, les associations des sources fusionnées, les empreintes des fiches touchées et la révision IA. Les gestionnaires contrôlent les destinations, les conflits de noms et les cycles sur une copie de travail. Un échec abandonne tout le lot. Les écritures utiles et l’historique sont regroupés dans un seul appel de stockage. Un refus de stockage, par exemple pour dépassement de quota, peut empêcher la journalisation elle-même.

Les 20 dernières tentatives sont conservées dans chrome.storage.local. Chaque entrée identifie les opérations approuvées et le résultat commun du lot. L’annulation contrôle l’empreinte après application et les références encore disponibles. Elle rétablit uniquement les champs concernés. Les entrées modifiées du catalogue constituent un groupe dépendant. Les fiches compatibles peuvent être restaurées séparément. Les conflits restent visibles dans l’historique.

## Vérification automatisée

39 tests réussis sous Node 22.13.0, dont 27 existants. Les scénarios couvrent notamment les URL, les contenus, les suggestions, les cycles, les fusions, le cache phase 6, les décisions partielles, les versions périmées, la confidentialité, les réponses invalides, l’annulation et les refus d’écriture. Le test Chrome headless supplémentaire a ouvert les rubriques, approuvé un déplacement, appliqué et annulé le lot, puis contrôlé la note.

| Fiches | Calcul local | Temps cumulé des cinq appels simulés |
| ---: | ---: | ---: |
| 100 | 47 ms | 0,57 ms |
| 1 000 | 400 ms | 0,25 ms |
| 5 000 | 1 803 ms | 0,15 ms |

Exécution indicative sur des titres proches, une collection, un tag, par lots de 100. Le temps local inclut la lecture simulée et la génération du plan. Le temps IA mesure les appels simulés avec validation et exclut le réseau. Aucun appel réel à Groq. Les durées varient selon la machine.

## Limites

L’index borné et les échantillons peuvent manquer des correspondances. La vue proposée inclut les suggestions en attente et peut contenir des alternatives incompatibles. Il faut refuser les alternatives en conflit avant l’application. Une modification du catalogue invalide prudemment le lot. Les plans non appliqués disparaissent au rechargement du tableau de bord. Une nouvelle analyse est nécessaire pour classer les fiches dans une collection tout juste créée. Les performances sur de grands catalogues et la latence réelle du fournisseur restent à mesurer.

## Recette dans Chrome

1. Dans chrome://extensions, activer le mode développeur puis charger le dossier décompressé ou recharger l’extension. Utiliser un profil de test.
2. Préparer deux liens vers le même article avec et sans utm_source, un autre avec un paramètre id différent, une fiche sans collection et une collection correspondant à son titre. Ajouter des notes distinctes.
3. Ouvrir Bibliothèque puis Smart Organizer. Vérifier les réglages locaux, lancer l’analyse et regarder les statistiques. Vérifier que les URL fonctionnelles restent distinctes.
4. Dans Doublons, choisir la principale. Dans À organiser, essayer une sélection de plusieurs fiches. Une nouvelle analyse remplace le plan en attente.
5. Dans Suggestions, comparer les chemins, modifier une destination et accepter seulement certaines lignes. Vérifier qu’aucune fiche n’a changé avant confirmation.
6. Modifier une fiche acceptée dans un autre onglet et tenter d’appliquer. Vérifier le refus, relancer l’analyse puis confirmer un lot valide.
7. Modifier une fiche après application. Dans Historique, annuler le lot et vérifier que cette modification, les titres et les notes subsistent.
8. Facultativement, configurer Groq dans la section IA, vérifier les champs autorisés, activer la comparaison et tester l’interruption. Vérifier que la capture seule ne lance aucune analyse globale.
