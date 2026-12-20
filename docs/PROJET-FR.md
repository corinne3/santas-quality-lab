# Santa's Quality Lab — le projet raconté (version française)

Document de mémoire personnel : ce qu'est le projet, comment il a été construit, avec quels outils,
quels problèmes ont été rencontrés et comment ils ont été résolus. À relire avant un entretien.

---

## 1. En bref

- **Quoi** : un jeu de Noël de contrôle qualité. Des jouets défilent sur un tapis roulant ; on attrape les défectueux ;
  des cartes de contrôle suivent la production en direct ; après chaque manche, une équipe de **lutins-agents
  (LangGraph)** analyse la situation, et le **Père Noël (le joueur)** décide d'arrêter la ligne ou non.
- **Pourquoi** :
  - combler des lacunes du portfolio d'architecte IA : **LangGraph** (orchestration multi-agents avec humain dans la
    boucle), **observabilité** (Phoenix), **évals automatisées et CI/CD**, **Docker** ;
  - raconter un parcours unique : **Six Sigma / SPC / analyse de défaillance + IA agentique** ;
  - un post LinkedIn le 24 décembre 2026.
- **Contraintes** : PC sous Windows, **CPU seulement, 8 Go de RAM**, **coût zéro, aucune carte bancaire**, rien qui tourne la nuit.
- **Liens** : jeu en ligne https://corinne3.github.io/santas-quality-lab/ · code https://github.com/corinne3/santas-quality-lab
- **Dossier local** : `C:\dev\santas-quality-lab`

## 2. La démarche (chronologie)

| Quand | Étape | Résultat |
|---|---|---|
| 15/12 | Choix du sujet et de la lacune à combler | « Contrôle qualité chez le Père Noël » ; LangGraph plutôt que CrewAI (plus « production » : graphe d'états, reprise, humain dans la boucle) |
| 19/12 soir | Décision : tout faire avec Claude (pas Codex), projet complet, aucun raccourci | Plan en 9 étapes validé |
| 19/12 nuit | Étape 1 — le jeu | Tapis, jouets SVG, Père Noël original, carte p en direct, réunion des lutins (règles locales) |
| 19-20/12 nuit | Itérations sur la clarté | 5M → **6M** (Mesure), balance automatique, balance du labo, audit du traîneau, écran « verdict d'abord » |
| 20/12 nuit | Étapes 2 à 4 (+ 7 et 8 en avance) | Moteur SPC Python, graphe LangGraph, auditeur, FastAPI, évals, CI, Docker |
| 20/12 matin | Premiers tests sur le PC | 39 tests OK, Ollama branché, premier `git push`, GitHub Pages activé |
| 20/12 après-midi | Qualité des textes du LLM | Sorties structurées, préchauffage, Why 1 écrit par le code, contrôle du Why 5, règle de la cause dominante |
| 20/12 | Étape 6 — Phoenix | Arbre de traces de la réunion, captures pour le README |
| 20/12 | Étape 9 — documentation | README, ARCHITECTURE, LEARN-SPC, ce document |

**Méthode de travail**
- Claude propose, **Corinne valide avant chaque ligne de code**.
- Chaque fonctionnalité est **testée automatiquement** (navigateur sans écran, pytest), puis par Corinne en jouant.
- Les retours de Corinne (et une relecture de Copilot) ont déclenché la plupart des améliorations de clarté.

## 3. Le jeu

- **5 manches** de 40 jouets (30 après un arrêt de ligne). Trois jouets dessinés : ourson, balle, cube.
- **Défauts visibles** (à cliquer) : peinture (Machine), pièce manquante (Main-d'œuvre), bois fendu (Matière),
  mauvaise étiquette (Méthode), givre (Environnement).
- **Défaut invisible** : jouet sous-rempli → seule la **balance de la ligne** le voit (spécification 400 ± 10 g) ;
  elle éjecte automatiquement tout jouet hors tolérance.
- **Balance du labo** (référence) : le lutin inspecteur y repèse les jouets du bac de rebut → estimation du **biais**.
- **Audit du traîneau** : la Mère Noël compte les défauts partis → la carte suit le **vrai processus**, même si le
  joueur n'attrape rien.
- **Cause spéciale cachée** : une des 6M, qui démarre à la manche 2 ou 3 et s'aggrave. **Menu « Demo mode »** pour la choisir.
- **Réunion des lutins** après chaque manche :
  - un bandeau de verdict (vert ou rouge) ;
  - 4 tuiles : défauts produits, bons jouets jetés, défauts partis chez les enfants, balance ligne vs labo (jauge) ;
  - une phrase par lutin, les 5 pourquoi, le Pareto ;
  - les deux boutons du Père Noël ;
  - repliés en bas : les cartes et les données brutes.
- **Fin de partie** : ppm, niveau sigma, révélation de la cause cachée, lettre du Père Noël à la Mère Noël,
  bouton « rejouer la même usine ».

## 4. La SPC dans le jeu (rappel)

- **Carte p en phase II** : limites issues de l'historique (p̄ = 7,5 % de défectueux, 2 % de faux rejets),
  UCL = p̄ + 3√(p̄(1−p̄)/n), avec n = 20 → environ 25 %.
- **Règles de Western Electric** (côté haut seulement) : 1 point > 3σ ; 2 sur 3 > 2σ ; 4 sur 5 > 1σ ; 8 de suite > p̄.
- **Segments** : après un arrêt de ligne, les règles repartent de zéro. Les anciennes alertes restent affichées en
  « traitées » (ronds rouges creux), avec un marqueur 🛑.
- **Deux cartes** : défauts produits (santé du processus) et bons jouets jetés (santé de l'inspection et de la mesure).
- **Cause dominante** : on ne nomme une cause que si elle fait ≥ 50 % des défauts de la manche, sans égalité.
  Sinon : « pas de cause dominante, possible fausse alerte ».
- **MSA** : biais de la balance suspect si |biais| ≥ 5 g (25 % de la tolérance de 20 g) **et** si l'intervalle à 95 %
  exclut 0.
- **Capabilité du processus ≠ efficacité du contrôle** : l'inspection trie, elle n'améliore pas la qualité.

## 5. L'architecture

```
Navigateur (jeu HTML/JS/SVG)
   │  si le serveur répond → lutins LangGraph ; sinon → règles locales (GitHub Pages)
   ▼
FastAPI (lab/server.py)
   ▼
Graphe LangGraph (lab/graph.py) :
   inspecteur (code) → SPC (code) ─ sous contrôle ─────────────────→ rapport
                                   └ hors contrôle → causes (LLM) → auditeur (code) ─┘
                                                       ↑ refus : 1 nouvel essai │
                                                                                 ▼
                                                          Père Noël (interrupt, pause) → correction
```

- **Règle d'or : le code calcule, le LLM raconte.** Statistiques, alertes, choix de la cause et Why 1 : code.
  Le LLM ne rédige que le récit et les Why 2 à 5.
- **Humain dans la boucle** : `interrupt()` met le graphe en pause ; l'état est sauvé (SQLite) ; la décision du joueur
  le relance (`Command(resume=...)`).
- **Garde-fou** : l'auditeur vérifie le texte du LLM (cause, chiffres, pas de « tout va bien » pendant une alerte,
  5 pourquoi, vrai Why 5). Un 2e essai avec ses remarques, puis un texte de secours.
- **Le jeu ne bloque jamais** : LLM trop lent, planté ou serveur absent → règles locales ou texte de secours.

Détails : `docs/ARCHITECTURE.md`.

## 6. Les outils et pourquoi

| Outil | Rôle dans le projet | Pourquoi ce choix |
|---|---|---|
| HTML/JS/SVG, sans framework | Le jeu | Jouable depuis un simple lien, dessins originaux, pas de build |
| **LangGraph** | Graphe des lutins, boucle de reprise, pause humaine, checkpoints | Le plus demandé en entretien d'architecte ; un vrai graphe d'états |
| **Ollama + qwen2.5:1.5b** | Le LLM local | Gratuit, tourne sur CPU avec 8 Go |
| **Sorties structurées Ollama** | Schéma JSON imposé | Le petit modèle ne peut plus oublier un « pourquoi » |
| LangChain-Ollama | Appel du modèle | Tracé automatiquement par Phoenix |
| **FastAPI + Uvicorn** | Serveur local du jeu et des lutins | Simple, rapide, standard |
| SQLite (checkpointer LangGraph) | Sauvegarde de l'état pendant la pause du Père Noël | Fichier local, zéro installation |
| **Arize Phoenix + OpenInference** | Traces : chaque lutin, chaque appel LLM, durées, prompts | Gratuit, local ; répond à « comment sais-tu ce que fait ton agent ? » |
| **pytest** | 41 tests | Fiabilité ; même avec le faux modèle, sans Ollama |
| Node.js (test de parité) | Vérifie que JS et Python donnent les mêmes résultats | Deux moteurs, une seule vérité |
| **Banc d'évals** (`evals/`) | 420 parties simulées, portes qualité | Mesure la détection, le diagnostic, les fausses alertes, l'auditeur |
| **GitHub Actions** | CI : tests → évals → Docker → mise en ligne | Gratuit pour un dépôt public |
| **GitHub Pages** | Jeu en ligne | Gratuit, lien partageable |
| **Docker** | Image du jeu et des lutins | Vérifiée par la CI, sans lancer Docker Desktop sur le PC |

## 7. Les problèmes rencontrés et leurs solutions

| # | Problème | Solution |
|---|---|---|
| 1 | Il n'y avait que 5M : il manquait la **Mesure** | Ajout d'une balance + d'un défaut invisible (sous-remplissage) + d'une dérive possible de la balance |
| 2 | Trop de choses à surveiller si la balance est manuelle | **Trieuse pondérale automatique** ; le joueur ne gère que les défauts visibles |
| 3 | Le « re-check » de la balance était incompréhensible | Dessin de la **balance de la ligne** (écran digital) et de la **balance du labo** (affiche « line 388 g / lab 401 g ») |
| 4 | Copilot : « le lutin dit sous contrôle alors que la manche 3 dépasse l'UCL » | Ce n'était pas une erreur (les règles repartent après un arrêt), mais l'écran ne le disait pas → marqueur 🛑, ronds creux « traités », fenêtre d'analyse explicite, tableau des données |
| 5 | L'écran de réunion était un mur de chiffres | Refonte : **verdict d'abord**, tuiles vertes/rouges, une phrase par lutin, détails repliés, deux cartes séparées |
| 6 | Un joueur qui ne clique sur rien rendait la carte « parfaite » | **Audit du traîneau** : la carte compte tous les défauts produits ; l'efficacité de l'inspection est mesurée à part |
| 7 | Libellés obscurs (« UCL def », « UCL false », « error -14 g ») | « UCL defects », « UCL false rejects », légende en clair, **jauge** ±5 g pour la balance |
| 8 | Traîneau coupé, cadres trop petits | Réorganisation du bas de l'atelier |
| 9 | Parité JS/Python : écarts d'arrondi | `Math.round`/`toFixed` (demi vers le haut) vs Python (demi vers le pair) ; `sum()` compensé de Python 3.12 → Python imite exactement JS (1 500 manches identiques) |
| 10 | LangGraph impossible à installer dans l'environnement de Claude | Tests de logique avec une imitation de LangGraph, puis vrais tests sur le PC (39 OK du premier coup) |
| 11 | PC éteint pendant la nuit | Livraison du projet en zip le matin |
| 12 | GitHub Pages en échec dans la CI | Activer une fois Settings → Pages → Source : GitHub Actions |
| 13 | LLM lent (33 s) | **Préchauffage** du modèle au démarrage + `keep_alive` + prompt plus court → ~20-26 s |
| 14 | LLM : 4 « pourquoi » au lieu de 5, deux fois → texte de secours | **Sorties structurées** (schéma JSON à cases obligatoires) |
| 15 | Fausse alerte : cause « Manpower » accusée avec 29 % et à égalité | **Règle de la cause dominante** (≥ 50 %, sans égalité) ; sinon « pas de cause dominante » et conseil d'observer → « mauvaise cause accusée » : 2 % → **0 %** |
| 16 | Why 1 générique, Why 5 = « Environment » | **Why 1 écrit par le code** (fait observé) ; l'auditeur exige un vrai Why 5 (au moins 3 mots utiles) |
| 17 | « Rejouer la même usine » ne rejouait pas la même usine | Le bouton garde la graine **et** la cause démo |
| 18 | Phoenix : on ne voyait pas l'arbre de la réunion | Il était replié sous `fastapi.endpoint` ; le `ChatOllama` isolé était l'appel de préchauffage |
| 19 | Avertissements Git « LF will be replaced by CRLF » | Normal sous Windows, sans conséquence |

## 8. Les résultats chiffrés

- **41 tests** passent (SPC, parité JS/Python, analyse, auditeur, graphe, API).
- **Évals** (420 parties simulées) : cause trouvée et corrigée **100 %** ; bonne cause à la 1re alerte **100 %** ;
  mauvaise cause accusée sur une usine saine **0 %** ; l'auditeur attrape **100 %** des mensonges injectés et accepte
  **100 %** des textes honnêtes.
- **Phoenix** sur une alerte « Measurement » : tout le code < 150 ms ; le LLM 34,8 s (1er brouillon refusé par
  l'auditeur en 22,9 s, 2e accepté en 11,2 s).
- **CI** verte : tests, évals, Docker, mise en ligne.

## 9. Les commandes utiles (PowerShell, dans `C:\dev\santas-quality-lab`)

```
# jouer avec les vrais lutins
.venv\Scripts\python -m lab.server                 → http://127.0.0.1:8000

# tests et évals
.venv\Scripts\python -m pytest -q
.venv\Scripts\python -m evals.run_evals
.venv\Scripts\python -m evals.run_evals --graph
.venv\Scripts\python -m evals.run_evals --judge     (LLM-as-judge, avec Ollama)

# traces Phoenix (2 terminaux)
.venv\Scripts\python -m phoenix.server.main serve  → http://localhost:6006
$env:SQL_TRACING="1"; .venv\Scripts\python -m lab.server

# envoyer sur GitHub
git add .
git commit -m "message"
git push
```

Jouer sans serveur : double-cliquer sur `web\index.html` (règles locales).
Démo vidéo : menu « Demo mode » sur l'écran d'accueil.

## 10. Ce que je peux raconter en entretien

1. **« Le code décide, le LLM raconte »** : un petit modèle local ne choisit jamais la cause ni les chiffres. On le
   voit dans Phoenix : moins de 150 ms de code contre 20 à 35 s de LLM.
2. **Garde-fou déterministe** : l'auditeur a refusé en direct un texte du LLM, qui a corrigé au 2e essai. C'est
   mesuré dans les évals (100 % de mensonges attrapés). Le LLM-as-judge est gardé en option, pour comparer.
3. **Humain dans la boucle avec reprise** : `interrupt()` + checkpointer ; la décision du Père Noël relance le graphe.
4. **Savoir dire « je ne sais pas »** : la règle de la cause dominante a fait passer les accusations à tort de 2 % à 0 %.
5. **Évaluer un système d'IA comme un procédé industriel** : simulateur, portes qualité dans la CI, joueurs
   « soigneux / moyen / paresseux », usine saine pour mesurer les fausses alertes.
6. **Le piège de la mesure (MSA)** : « avant d'accuser les produits, vérifier l'instrument ». Même logique pour l'IA :
   avant d'accuser le modèle, vérifier les données et l'évaluation.
7. **Capabilité vs contrôle** : l'audit du traîneau sépare la qualité du processus de la performance de l'inspection.
8. **Contraintes réelles** : CPU seulement, 8 Go, coût zéro → choix d'un modèle de 1,5 B, de sorties structurées,
   d'un préchauffage, d'un repli systématique.

## 11. Limites et pistes

- Données simulées ; sur données réelles : limites en phase I, test de surdispersion (carte p′ de Laney).
- Les règles de Western Electric augmentent les fausses alertes ; la règle de la cause dominante en limite les
  conséquences, pas la fréquence.
- Cause racine tirée du Pareto d'une seule manche ; une vraie analyse combinerait plusieurs manches, un Ishikawa, des essais.
- Un modèle de 3 B écrirait mieux, mais environ 2 fois plus lentement sur CPU.
- Serveur local mono-utilisateur.

## 12. Petit glossaire

| Terme | Sens |
|---|---|
| SPC | Maîtrise statistique des procédés |
| Carte p | Carte de contrôle d'une proportion (ici, % de défectueux par lot de 20) |
| p̄ / UCL | Niveau normal / limite haute de contrôle (alarme) |
| Cause commune / spéciale | Bruit normal du procédé / problème identifiable |
| Faux rejet | Bon produit rejeté à tort |
| MSA, Gage R&R | Analyse du système de mesure ; étude de répétabilité et reproductibilité |
| Biais | Écart moyen entre l'instrument et la référence |
| Pareto | Classement des causes par importance |
| 5 pourquoi | Questionnement du symptôme jusqu'à la cause racine |
| 6M | Machine, Main-d'œuvre, Matière, Méthode, Milieu (Environnement), Mesure |
| Graphe d'états (LangGraph) | Agents = nœuds, transitions = arêtes conditionnelles |
| `interrupt` | Pause du graphe en attendant une décision humaine |
| Checkpointer | Sauvegarde de l'état du graphe (ici SQLite) |
| Sorties structurées | Réponse du LLM imposée par un schéma JSON |
| Garde-fou (guardrail) | Contrôle automatique de la sortie d'un LLM |
| LLM-as-judge | Un LLM qui note la sortie d'un autre LLM |
| Trace / span | Enregistrement d'une exécution / d'une étape (Phoenix) |
| Portes qualité (quality gates) | Seuils qui font échouer la CI s'ils ne sont pas atteints |
