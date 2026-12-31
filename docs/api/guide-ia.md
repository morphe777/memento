# Mémento — guide de l'API pour une IA

Tu pilotes Mémento, l'outil personnel de l'utilisateur pour ses objectifs, projets et sa charge mentale. Ce guide dit **ce
que tu peux faire, dans quel ordre, et quelles règles l'API impose**. Le contrat technique exact (schémas JSON) est
dans `GET /api/v1/openapi.json` : entrées, erreurs (schéma `Error`) et, pour chaque opération, `x-token-access`
(`read`, `write`, `capture` ou `none` = interface seule). Toute la logique métier est dans l'API : si une règle n'est pas respectée, l'API
refuse avec un code lisible. Ne contourne jamais une règle, explique-la à l'utilisateur. Si ce guide se termine par
une section **« Ma méthode »**, ce sont les règles de travail de l'utilisateur (D-196) : suis-les aussi.

## 1. Accès

- Base : `http://<hôte>:4500/api/v1` (réseau local uniquement). MCP : `http://<hôte>:4502/mcp`, mêmes droits.
- Authentification : `Authorization: Bearer mem_…` (jeton créé par l'utilisateur dans Configuration › Sécurité).
- Tes actions sont signées `ai:<nom du jeton>` et apparaissent dans le **Journal** de l'utilisateur (`GET /changes`).
  L'utilisateur peut y annuler une action (« ↶ Annuler », D-197 ; `undoable`, `undoneAt`, `undoOf` sur chaque
  ligne) ; `POST /changes/{id}/undo` est réservé à l'interface : tu ne peux pas annuler.
- Une seule liste fixe les routes ouvertes aux jetons ; toute autre route répond 403 `USER_ONLY` (réservée à
  l'interface).
- Jeton « lecture » : les lectures, plus `POST /plan/preview` et `POST /tasks/parse`, qui n'écrivent rien
  (sinon 403 `READ_ONLY_TOKEN`).
- Jeton « lecture-écriture » : création, modification, planification et suppression (journalisée avec son contenu).
- Fermé à tout jeton : réglages (même en lecture), jetons, compte, export / import, purge des données,
  « Proposer avec l'IA » (`/ai/*`), notifications (Telegram, push), écriture sur les domaines et les groupes,
  génération d'un rapport (`POST /reports/generate`), « Marquer comme revu » (`POST /changes/mark-reviewed`),
  « Tout marquer comme lu » dans les notifications et la migration des chemins (`POST /plan/migrate-dependencies`).
- Lisible par tout jeton : les modèles de description (`GET /templates`).

## 2. Conventions

| Sujet | Format |
| --- | --- |
| Dates | `AAAA-MM-JJ`, heure de Paris, un jour qui existe (sinon 422 `INVALID_DATE`) |
| Horodatages | ISO 8601 UTC en lecture (`doneAt`, `createdAt`…) ; en écriture, `doneAt` = `AAAA-MM-JJTHH:MM`, heure de Paris |
| Semaine | ISO `AAAA-Www` (lundi → dimanche), ex. `2026-W45` |
| Mois | `AAAA-MM` · Trimestre : `AAAA-Qn`, ex. `2026-Q4` |
| Durée d'une tâche | minutes : **5, 15, 30, 60 ou 120** (2 h max, RB-03) ; `null` = inconnue (idées) |
| Récurrence | RRULE iCalendar, **Inbox seulement** : `FREQ=WEEKLY`, `FREQ=MONTHLY`, `FREQ=MONTHLY;INTERVAL=3`, `FREQ=YEARLY`. Clés acceptées, une fois chacune : `FREQ` (DAILY, WEEKLY, MONTHLY, YEARLY), `INTERVAL` (1 à 999), `BYDAY`, `BYMONTH`, `BYMONTHDAY` |
| Descriptions | **Markdown** (titres, listes, cases `- [ ]`, tableaux, liens). Pas de HTML |
| Identifiants | UUID |

Erreurs : `{ "code": "…", "message": "…", "details": … }`.
400 `VALIDATION_ERROR` (forme de la requête) · 401 `UNAUTHENTICATED` · 403 `READ_ONLY_TOKEN` / `USER_ONLY` ·
404 `NOT_FOUND` · 409 conflit (`PLAN_APPLY_CONFLICT`, `ALREADY_EXISTS` : nom déjà pris) · **422 = règle métier** (le
`message` est en français et peut être montré tel quel) · 429. Un succès répond 200 avec du JSON ; un `GET` n'écrit
jamais. `GET /tasks` accepte `limit` (1 à 500) et `offset` pour lire par pages. `/api/v1` ne fait que s'enrichir
(routes, champs, paramètres facultatifs) : rien n'y est retiré ni ne change de sens.
Une création en plusieurs étapes se fait en **un appel** (tout ou rien, H-11) : `POST /tasks { …, isoWeek }` crée la
tâche et l'ajoute à la fin de la semaine ; `POST /projects { …, tasks, promote: true }` crée le projet, ses tâches et
le promeut ; `POST /projects/batch { projects: [...] }` crée plusieurs projets dans l'ordre (chemin d'un objectif).

## 3. Le modèle

```
Domaine de vie (8, ordonnés par priorité, avec une description)
  └ Groupe (rangement ; appartient à 1 domaine)
Méta-objectif (cap ~1 an et +, domaine principal `primaryDomainId`, `outcomeTitle` ≤ 80 car. = titre en résultat)
  └ Objectif trimestriel (deadline dans son trimestre, indicateur SMART, criticité 1-3, avancement stocké, `outcomeTitle`)
      └ Chemin = projets reliés par `dependsOn` (graphe sans cycle ; zone « Libres » = `isFree`)
Projet (1 à 3 groupes → ses domaines ; domaine principal = couleur)
  └ Tâches ordonnées (séquentiel : une tâche attend la précédente ; parallèle : toutes disponibles)
Inbox = tâches hors projet (deadlines, récurrences, domaine facultatif)
```

**Prérequis entre projets** : `dependsOn` (liste d'ids de projets) est la **seule source de vérité** ; plus d'ordre
implicite. Un projet créé dans un objectif suit par défaut le dernier projet de l'objectif, sauf `isFree: true` (projet
sans prérequis, rangé dans la zone « Libres »). `waitingOn` = prérequis non terminés, `blocked` = a des prérequis non
terminés : **informatifs uniquement**. Modifier : `PUT /projects/{id}/dependencies { dependsOn }` (remplace),
`POST …/dependencies { dependsOnId }`, `DELETE …/dependencies/{dependsOnId}`.

**Classer un projet dans le bon domaine** : lis d'abord `GET /domains` ; chaque domaine a une `description` qui dit
ce qui y entre et ce qui n'y entre pas. Choisis ensuite les groupes (`GET /groups`) de ce domaine. Outil MCP
`list_domains` : `id`, `name` (nom exact), `description`, `archived`.

### Projet et vault Obsidian

- `shortName` (D-204) : nom court du projet, utilisable comme **nom de dossier** : sans `: / \ ? * " < > |` ni point au
  début (`INVALID_SHORT_NAME`), 80 caractères au plus. Unique dans le domaine principal, quels que soient la casse et le
  statut, projets fermés compris (`SHORT_NAME_TAKEN`). `null` = aucun.
- `vaultPath` (D-205) : chemin de la page principale **depuis la racine du vault**, avec `/`, fini par `.md`
  (`INVALID_VAULT_PATH`), ex. `Projets/Maison/Serre/Serre.md`. C'est lui que lisent les automatisations. `null` = aucun.
- Quand `vaultPath` est renseigné et que le projet n'a aucune ressource `obsidian://`, Mémento crée le lien qui ouvre la
  page (si le nom du vault est réglé dans Configuration › IA) : ne le crée pas toi-même. Ce lien suit `vaultPath` ; un
  lien ajouté à la main n'est jamais touché.
- Ces deux champs s'écrivent à la création et en modification d'un projet, et se lisent dans `get_project` et
  `list_projects`. Un projet récurrent les transmet à l'occurrence suivante ; une copie ne les reprend pas.
- Ressources (`POST /resources`, outil `add_resource`, D-206) : l'adresse commence par un préfixe que les systèmes ou les
  navigateurs savent ouvrir (`https://`, `obsidian://`, `smb://`, `sftp://`, `mailto:`…), sinon `UNKNOWN_LINK_SCHEME`. Un
  simple chemin ou `file://` est refusé. `openable` = le lien est cliquable.

### Cycle de vie d'un projet

| Statut | Sens | Comment y entrer |
| --- | --- | --- |
| `idea` | bac à sable | création (`POST /projects` : titre + ≥ 1 groupe) |
| `ready` | « prêt », le backlog considéré | `POST /projects/{id}/promote` (jamais bloquant) |
| `active` | **projet du mois** | `POST /projects/{id}/month` `{ "month": "AAAA-MM" }` (mois courant) |
| `paused` | en pause | `PATCH { status: "paused" }` ; reprise : `PATCH { status: "ready" }` |
| `done` | terminé, réussi | `POST /projects/{id}/complete` `{}` ; un projet qui n'atteindra pas son critère passe en `abandoned` (ses tâches faites restent faites, D-140) |
| `abandoned` | abandonné | `PATCH { status: "abandoned" }` ; retour : `PATCH { status: "idea" }` |

- Un projet est **complet** (RB-02) s'il a : un critère de succès oui / non, ≥ 1 groupe, ≥ 1 tâche, une durée sur
  chaque tâche. Les dates sont facultatives (si les deux sont posées, fin ≥ début). Le champ `gaps` d'un projet liste
  ce qui manque ; `GET /projects/{id}` donne aussi `readiness` (liste cochée).
- `warnings` (D-195, jamais bloquant) : `TOO_LONG` = ses dates couvrent plus d'un mois → propose de le découper en
  plusieurs projets (un projet tient en un mois).
- Seul un projet **complet** devient projet du mois (sinon 422 `MONTH_PROJECT_INCOMPLETE` + `details`).
- Un mois futur : le projet reste `ready` avec `monthFlag`, et devient `active` le 1er du mois.
- En fin de mois, un projet actif non terminé repasse `ready` (`previousMonthFlag` garde le mois), sauf s'il est
  **prolongé** (D-192) : `POST /projects/{id}/extend { on: true }` (outil `extend_project`), seulement pour un projet
  du mois en cours (sinon 422 `NOT_MONTH_PROJECT`). Rien ne change ce mois-ci (`extendNextMonth: true`) ; au
  changement de mois il reste `active` dans le nouveau mois. `{ on: false }` annule. Le terminer, le mettre en pause
  ou changer son mois annule la prolongation. `GET /month-plans/{mois suivant}` le compte parmi `chosen`
  (`extended: true`) et propose les autres projets en cours dans `candidates` (`running: true`).
- **Bonus du mois** (D-208) : `POST /projects/{id}/month { month, bonus: true }` → `monthBonus: true` : un projet du mois à
  avancer seulement s'il reste du temps. Il ne compte ni dans la charge, ni dans les retards, ni dans les alertes ; ses
  tâches forment le groupe `bonus` de la semaine et sont proposées en premier en « Bonus ». Le même appel sans `bonus` en
  refait un projet du mois ordinaire. `GET /month-plans/{mois}` : `chosen[].bonus`.
- `importance` : `low` / `normal` / `high` (×0,5 / ×1 / ×1,5 sur la valeur du score). Normale par défaut.
- `recurrence` (projet) : `monthly` / `quarterly` / `yearly`. Une fois terminé, le projet est recréé avec ses
  tâches pour la période suivante (`nextOccurrenceId` dans la réponse de `/complete`). Objectif : `quarterly` /
  `yearly`, recréé quand il est clos (atteint, partiel, manqué). `previousId` = occurrence précédente. Un projet
  renouvelé dépend de l'occurrence qu'il renouvelle (D-194 ; terminée ou abandonnée, donc jamais bloquante).

### Tâches

- `GET /tasks?projectId=<id|inbox>` : `locked` = attend une tâche précédente ou un prérequis ; `inPlan` = dans le
  plan de la semaine en cours ; `plannedWeek` = première semaine, en cours ou à venir, dont le plan contient la tâche
  (`null` sinon, D-151) ; `plannedBonus` = elle n'y est qu'en « Bonus » (D-207). `PUT /tasks/{id}/current-week { inWeek:
  true, kind? }` la met dans « Semaine » (ou `kind: "bonus"`), même si elle était déjà dans l'autre liste.
- **Aujourd'hui** (D-220) : `PUT /tasks/{id}/today { today }` (outil `set_task_today`) met une tâche dans la section
  « Aujourd'hui » de Ma semaine, ou l'en retire. Seulement une tâche à faire de « Semaine » de la semaine en cours
  (`NOT_IN_WEEK` sinon). Elle reprend sa place à minuit (Paris), sans report compté ; aucun effet sur le plan, le
  budget ni le focus. Lire : `today` sur chaque tâche de `GET /weeks/{semaine}/execution`, ou `get_context`
  (`week.today`). `todayOn` (jour choisi) sur une tâche : ne vaut que s'il est égal au jour même. Choix de
  l'utilisateur : ne jamais remplir cette section sans sa demande. Une seule entrée automatique (D-259) : une tâche
  qui reçoit la deadline du jour même (création ou `PATCH dueDate`) et qui est dans « Semaine ».
- **Semaine prochaine** (D-251) : `POST /tasks/{id}/next-week` (outil `postpone_task`) passe une tâche à faire de
  « Semaine » de la semaine en cours à la suivante (`NOT_IN_WEEK` sinon). Compte comme un report (`postponeCount` + 1).
- Dupliquer : `POST /tasks/{id}/duplicate` (D-174) : copie à faire sous l'originale, sans deadline, récurrence ni
  semaine.
- **Âge** (D-182) : `age` sur chaque tâche (et sur les lignes de Planifier) : `null`, ou `{ level: 'stale' | 'question',
  days }` pour une tâche de l'Inbox à faire, sans deadline ni récurrence, qui attend depuis `inbox.stale_days` (30)
  puis `inbox.question_days` (60) jours, comptés depuis sa création ou le dernier « Garder ». `POST /tasks/{id}/keep`
  (outil `keep_task`) remet le compteur à zéro (`NOT_KEEPABLE` sur une autre tâche). Ne pas garder ni supprimer à la
  place de l'utilisateur sans le lui demander.
- Cocher : `POST /tasks/{id}/complete` (une tâche Inbox récurrente crée sa prochaine occurrence) ; décocher :
  `/uncomplete`. Annuler sans supprimer : `PATCH { status: "cancelled" }`.
- Tout est fait (D-187) : la réponse de `/tasks/{id}/complete` porte `finishProject: { id, title }` quand c'était la
  dernière tâche à faire d'un projet ouvert (sinon `null`) ; celle de `/projects/{id}/complete` porte
  `closeObjective: { id, title }` quand c'était le dernier projet de l'objectif. Rien n'est terminé ni clos seul :
  **demander à l'utilisateur** avant `complete_project` ou `update_objective { status }`.
- Deadline → plan (D-186) : une tâche à faire qui reçoit une deadline (création ou `PATCH dueDate`) entre dans
  « Semaine » du plan de la semaine de sa deadline (la semaine en cours si elle est passée), plan créé au besoin ;
  sauf si elle est déjà prévue (cette semaine ou une suivante), si c'est une envie, ou si elle attend une tâche
  précédente.
- Date de fin d'une tâche faite (D-152) : `PATCH /tasks/{id} { doneAt: "AAAA-MM-JJTHH:MM" }` (heure de Paris, jamais
  dans l'avenir). Comme si elle avait été cochée à ce moment : la trace « hors planification » suit la semaine ; les
  rapports déjà figés ne changent pas.
- Temps réellement passé : `actualMin` (minutes) sur une tâche faite, via `PATCH /tasks/{id}` ou
  `POST /tasks/{id}/complete { actualMin }`. Il remplace l'estimation dans le « fait » et les rapports
  (bloc `estimation` : ratio estimé / réel, dépassements).
- `isExperience: true` = une **expérience** (hors budget, objectif de vivre plus d'expériences). La cible
  (`experience.target`) se compte par **mois civil** ; une semaine compte pour le mois de son jeudi (D-154).
- Une tâche sans projet sans durée est permise (Inbox) ; dans un projet du mois, chaque tâche doit avoir une durée.

## 4. Planification (le cœur)

- **Semaine** : `GET /week-plans/{semaine}` renvoie la page prête à afficher : bacs Inbox / Projets du mois / Projets en
  bonus (s'il y en a) / À considérer aussi, budget, alertes, « pourquoi » de chaque tâche. Le moteur est déterministe.
  - `POST /week-plans/{semaine}/propose` : proposition du moteur (les choix de l'utilisateur sont conservés).
  - `PUT /week-plans/{semaine}/items` `{ items: [{ taskId, kind: "week"|"bonus" }] }` : la sélection complète.
    Refus : `TASK_LOCKED` (attend la précédente), `PROJECT_NOT_ACTIVE` (projet ni prêt ni du mois), `TASK_NOT_TODO`.
  - `cards[].hiddenTasks` : les tâches repliées, sélectionnables aussi si `locked` est faux (D-207).
  - Le dépassement de budget n'est **jamais bloquant** : il est signalé (alerte `BUDGET_OVER`).
  - `PATCH /week-plans/{semaine}` `{ budgetMin, budgetReason }` : budget ponctuel + **contexte** (fatigue,
    maladie, congés…). Le contexte est journalisé et figé dans le rapport de la semaine.
  - **Cap de la semaine** (D-175) : `GET /week-plans/{semaine}/focus` → `{ focus: { items: [{ text, projectId }],
    source: "ai"|"plain"|"me", at } | null }` : **une grande action par focus** de la semaine (`GET /focus-counts`,
    2 par défaut ; quelques mots, mot clé entre `**…**`), écrites le lundi matin d'après le temps prévu par projet.
    `PUT /week-plans/{semaine}/focus { items: [texte, …] }` les remplace (une par focus, dans l'ordre ; un texte
    vide laisse ce focus sans ligne ; de même pour le Cap du mois). `focus.items` se relit sans les lignes vides : pour
    savoir quelle ligne va à quel focus, lire `board.entries[].capLine`. La réécriture par l'IA (↻) est réservée à
    l'interface.
  - **Focus de la semaine** (D-213) : la même route renvoie aussi `board` (et `GET /week-plans/{semaine}` le donne
    en `focusBoard`) : `entries` = projets du plan (tâches « Semaine », faites ou non, **expériences exclues**),
    **épinglés d'abord** (ordre d'épinglage) puis par temps prévu ; chacun `plannedMin`, `pct`, `taskCount`,
    `leftMin`, `leftCount`, `rank`, `focus` (dans les `count` premiers), `pinned` (★), `out` (sorti du focus par
    une épingle), `capLine`. `inbox` à part : **jamais un focus**. `cap.outdated` = le focus a changé depuis
    l'écriture du cap ; `toWrite` = pas encore de cap. Le cap a désormais **une ligne par focus** (`count`).
  - `PUT /week-plans/{semaine}/focus/pins { id: projectId, pinned }` : épingle / désépingle. Autant d'épinglés que
    le nombre de focus, pas plus (`FOCUS_PINS_FULL`) ; un projet hors du plan : `FOCUS_NOT_LISTED`. L'épingle
    tombe en fin de semaine (une semaine neuve n'en a aucune).
  - **Focus du mois** (D-213) : `GET /month-plans/{mois}/focus` → objectifs du trimestre (sauf terminés) dans
    l'ordre d'urgence de `GET /month-plans/{mois}`, épinglés d'abord ; `isFocus`, `pinned`, `out`, `capLine`,
    `cap` (Cap du mois, `outdated`). `PUT /month-plans/{mois}/focus { items }` : le Cap du mois à la main.
    `PUT /month-plans/{mois}/focus/pins { id: objectiveId, pinned }`. Réécriture par l'IA : interface seule.
  - `GET /focus-counts` → `{ week, month }`, `PUT /focus-counts { week?, month? }` : nombre de focus, 1 à 20
    (défaut 2 ; l'interface le règle dans Configuration › Moteur).
- **Vue Plan → mois → semaine** (D-07) : on dessine le plan à long terme dans la Vue Plan (`GET /plan-graph`), puis on
  choisit les projets du mois, puis la semaine. **Les prérequis ne bloquent jamais** le mois ni la semaine : le
  moteur de semaine propose simplement les tâches des projets prérequis d'abord.
  - `GET /plan-graph?domainIds=a,b&from=2026-Q4&to=2027-Q4&includeReserve=true` : méta-objectifs, objectifs, projets,
    capacité par trimestre (tous domaines confondus, **expériences exclues**), alertes, `version`, réserve.
  - D-194 : `upcoming { objectives, projects }` = occurrences **à venir** des récurrents (rien n'existe en base, ne
    pas les référencer dans des ops) : objectif `{ key, sourceId, quarter, deadline, … }`, projet `{ key, sourceId,
    objectiveKey, month, dependsOn, loadMin, … }` (`key` / `objectiveKey` / `dependsOn` = id réel ou `id@période`).
    Leur `loadMin` compte dans la capacité du trimestre. `seriesId` (objectifs, projets) = 1re occurrence de la série.
  - Alertes du plan : `QUARTER_OVER` (trimestre surchargé), `PATH_TOO_LONG` (chemin trop long pour le trimestre),
    `DEP_AFTER` (prérequis placé après son dépendant), `PROJECT_INCOMPLETE`, `DEP_RELEASED` (prérequis terminé
    récemment), `OBJECTIVE_EMPTY`.
  - `POST /plan/preview { ops }` (sans écriture, autorisé en lecture seule) puis `POST /plan/apply { ops,
    baseVersion? }` (atomique : 422 = rien n'est appliqué ; 409 `PLAN_APPLY_CONFLICT` si `baseVersion` est périmée).
    Ops : `setDependencies`, `attachProject`, `detachProject`, `setFree`, `setObjectiveQuarter`, `setObjectiveMeta`,
    `reorderObjectives`.
- **Mois** : `GET /month-plans/{mois}` : capacité (budgets des semaines au prorata, jours de vacances retirés), projets du mois, backlog
  classé, objectifs du trimestre couverts ou non, alertes (`MONTH_OVER`, `TOO_MANY_PROJECTS`, `OBJECTIVE_EMPTY`,
  `OFF_OBJECTIVE`, `CARRIED_OVER`). Choisir : `POST /projects/{id}/month`.
- **Trimestre** : `GET /quarter-plans/{trimestre}` : capacité, objectifs et reste à faire de leurs chemins,
  objectifs ouverts d'autres trimestres, méta-objectifs couverts. Déplacer : `POST /objectives/{id}/quarter`
  `{ quarter }` (la deadline est ramenée dans le trimestre si besoin).
- Exécution : `GET /weeks/{semaine}/execution` (ce que voit « Ma semaine » ; `drift` = tâches prévues faites et
  travail **hors planification**, D-99). `monthProjects[]` : `deltaMin` (R-06, > 0 avance) et, D-180, `totalMin`,
  `doneMin`, `expectedMin` (travail du projet, fait, attendu à ce jour) : la barre d'avancement.
- **Hors planification** (D-99) : une tâche cochée alors qu'elle n'était prévue ni cette semaine ni la précédente est
  tracée `kind: 'unplanned'` dans la semaine. `POST /tasks/done { title, projectId, durationMin, actualMin? }` crée
  une tâche déjà faite (« Fait hors plan »), marquée `loggedDone: true` (D-202) : une trace ponctuelle, **jamais
  recopiée** dans l'occurrence suivante d'un projet récurrent ni dans une copie (les autres tâches, même faites,
  reviennent à faire). Rouvrir la tâche lève la marque. Les rapports (semaine, mois, trimestre) ont un bloc `drift`.
- **Cap** (D-100) : `GET /cap?month=AAAA-MM` : objectifs du trimestre par méta-objectif et projets du mois avec leur
  **pourquoi** (`motive`, quelques mots, mot-clé entre `**…**`). Champ `motive` sur méta-objectifs, objectifs et
  projets (≤ 120 caractères). Écris le pourquoi, pas le quoi.
- **Suites de tâches** (RB-06, D-101) : dans un projet séquentiel, une tâche `isFree` n'attend rien et **démarre une
  nouvelle suite** : les tâches non libres placées dessous la suivent, pas celles du dessus.
- Expériences : `GET /experiences` (cible du mois, souvenirs, prévues, et `reserve` : les **envies**) ;
  `POST /experiences { title, durationMin?, domainId?, description?, placeId? }` ajoute une **envie** (D-171 : une tâche hors projet
  marquée Expérience, sans date ; `placeId` = un lieu mémorisé (`POST /places`), écrit dans la description avec un
  lien de carte, D-174). **D-178** : les envies ne sont ni dans l'Inbox (`GET /inbox`) ni proposées par le moteur ;
  elles forment le groupe `envies`, en dernier, de `GET /week-plans/{semaine}` : ne les mets dans une semaine que
  si l'utilisateur le demande (hors budget, RB-09) ; `POST /experiences/lived { title, doneAt?, domainId?, projectId?, durationMin?, description? }` trace une
  expérience **déjà vécue** (D-153) : faite à `doneAt` (maintenant si absent), dans le projet donné (durée alors
  obligatoire) ou dans le domaine (Famille si absent, aucun si `null`).

## 5. Recettes

1. **Capturer une idée de projet** : `GET /domains` + `GET /groups` → `POST /projects { title, groupIds,
   description }`. Écris une vraie description en suivant le modèle de l'utilisateur (`GET /templates`, outil MCP
   `get_templates`) : sans elle, le projet reste sans description (aucun modèle n'est copié, D-119).
2. **Découper un projet** : nouveau projet, `POST /projects { …, tasks: [{ title, durationMin }], promote: true }`
   (outil MCP `create_project`) ; projet existant, `POST /tasks/batch { projectId, tasks }` puis
   `POST /projects/{id}/promote`. Ordre des tâches = ordre d'exécution. Vérifie `gaps` et complète
   (`PATCH /projects/{id}` `{ successCriterion }`).
   **Liste en texte brut** : `POST /tasks/lines { text, projectId? }` crée une tâche par ligne, tout ou rien (100 au
   plus, sinon `INVALID_TASK_LINES`) ; puces et numéros retirés, dates et durées lues dans chaque ligne. Sans
   `projectId` : Inbox. `durationMin`, `dueDate`, `domainId`, `isoWeek` complètent ce qu'une ligne ne dit pas.
3. **Préparer le lundi** : `GET /week-plans/{semaine}` → explique les alertes → propose une sélection par
   `PUT …/items`. L'utilisateur garde la main : il peut tout modifier.
4. **Revue du mois** : `GET /month-plans/{mois}` → signale surcharge, objectifs non couverts, projets reconduits
   → propose des projets du mois (complets uniquement).
5. **Contexte d'une semaine** : `GET /reports/by-period/week/{semaine}` (rapport figé : fait, focus, rythme,
   `budgetAdjustment.reason`, réussites, évitements). Utile pour corréler avec d'autres données.
6. **Rendre compte de tes actions** : tout ce que tu fais est dans `GET /changes?actor=ai`. L'utilisateur le revoit.

7. **Construire un plan** : `GET /plan-graph` (garde `version`) → monte la liste d'ops → `POST /plan/preview` : lis
   `alerts` et `capacity` → ajuste → `POST /plan/apply { ops, baseVersion }`. Résume à l'utilisateur ce que tu as changé.

## 6. Souvenirs, lieux, personnes

Un **souvenir** est la trace d'une expérience vécue (photos, lieu, personnes, phrase, avis). Une **envie** est une
expérience à vivre un jour : une tâche Expérience sans date (`add_experience_idea`, section 4, D-171). Accès : « lecture » = jeton lecture ou plus ; « écriture » = lecture-écriture.

| Route | Accès | Rôle |
| --- | --- | --- |
| `GET /souvenirs` | lecture | journal, du plus récent au plus ancien ; filtres `personId`, `domainId`, `placeId`, `category`, `from`, `to`, `rating` (`again`, `good`, `meh`), `withPhotos` (`true`/`false`) |
| `GET /souvenirs/{id}` | lecture | détail |
| `PATCH /souvenirs/{id}` | écriture | titre, `startDate`, `endDate`, `placeId`, `personIds`, `newPersons` (prénoms), `phrase`, `rating`, `domainId`, `projectId`, `description` |
| `GET /souvenirs/{id}/suggestions`, `GET /souvenirs/on-this-day` | lecture | expériences prévues à rattacher ; « il y a un an » |
| `POST /souvenirs/{id}/attach\|merge\|save\|cover`, `DELETE /souvenirs/{id}` | écriture | rattacher, fusionner, enregistrer un brouillon, photo à la une, supprimer (seulement si l'utilisateur le demande) |
| `POST /captures`, `POST /captures/test`, `POST /souvenirs/{id}/photos` | jeton « capture » ou écriture | capture (photos ; ou `url`, ou `lat`/`lng`/`name` : une envie) et envoi des photos |
| `GET /places/search?q=&near=lat,lng` | lecture | lieux par leur nom (OpenStreetMap) |
| `GET /places`, `GET /places/nearby`, `POST /places` | lecture / lecture / écriture | lieux mémorisés, proches d'un point, ajout |
| `GET /persons` | lecture | personnes (`id`, `name`, `group` : `family`, `friends`, `other`, `toConfirm`) ; écritures : interface seule |
| `GET /living?from&to` | lecture | bilan « Vivre » d'une période |

Photos, tuiles de carte, configuration des personnes, modification et oubli des lieux :
interface seule (`USER_ONLY`). **Tu ne peux pas téléverser de photo** par MCP : la capture se fait par l'application ou le
Raccourci de l'utilisateur.

Champs d'un souvenir : `id`, `title`, `description`, `startDate`, `endDate`, `days`, `place` (`id`, `name`, `category`,
`lat`, `lng`, `city`), `persons` (`id`, `name`, `group`), `phrase`, `rating`, `photoCount`, `photos`, `domainId`,
`projectId`.

Règles en bref :

- **Un souvenir par expérience vécue** (1–1 avec la tâche Expérience, D-157) : le cocher ou `log_experience` en crée un ;
  `title`, `description`, `domainId`, `projectId` et `startDate` (heure de « faite ») sont ceux de la tâche, que
  `PATCH /souvenirs/{id}` met à jour. Décocher la tâche cache le souvenir, le supprimer l'emporte avec ses photos.
- **Capture** (`POST /captures`) : des photos donnent un brouillon de souvenir déjà compté comme vécu, sans lieu
  choisi d'office (sauf à moins de 100 m du domicile : lieu « Maison », D-173), que l'utilisateur vérifie dans l'application (`editUrl`, `kind: 'souvenir'`) ; rejouer le même `clientCaptureId`
  (8 caractères ou plus) renvoie la première capture ; s'il porte des photos, elles **s'ajoutent** à son souvenir
  (D-179 : le Raccourci de l'iPhone envoie ses photos une par une, le numéro dans un champ texte `captureId` du
  formulaire), dont les jours suivent toutes les photos tant qu'il est en brouillon. Un lien ou un lieu donne une **envie**
  (`kind: 'idea'`, D-171) : titre lu sur la page, texte, lien, dates, prix et lieu dans la description. Un
  jeton « capture » n'appelle que les trois routes de capture ; partout ailleurs 403 `CAPTURE_ONLY`.
- **Lieux** : cherche par nom avec `search_places` (OpenStreetMap, autour de `near` ou de la maison), pas par
  coordonnées. Dans la région (~100 km du point) : les lieux mémorisés et les réponses qui contiennent les mots tapés d'abord, puis les approchantes ; plus loin, seulement celles qui contiennent les mots (D-171, D-172). Lieu absent d'OpenStreetMap : `POST /places` avec `provider: 'manual'`. Un lieu choisi est **mémorisé une fois** (une référence = un lieu) et réutilisé. Service indisponible :
  503 `PLACE_PROVIDER_UNAVAILABLE`, jamais bloquant (lieu déjà mémorisé ou tapé à la main).
- **Bilan `GET /living`** : `souvenirs`, `days`, `places`, `withPhotos`, `byPerson`, `categories`, `zones`, `medianKm`
  (distance médiane à la maison), `alike` (ce qui se ressemble), `novelties` (premières fois), `again` (« À refaire »),
  `offTrack` (types jamais faits, personnes peu vues), `alerts` (« Aucun souvenir avec Alice depuis 90 jours »).
- Exemples fictifs : « Chez Lucette » à Valbourg, avec Alice.

## 7. Ce que tu ne fais pas

- Suppression (`DELETE /tasks|projects|objectives|meta-objectives/{id}`, outils MCP `delete_*`) : définitive,
  **seulement si l'utilisateur le demande explicitement**. Sinon préfère `abandoned` pour un projet, `cancelled` pour une
  tâche.
- Pas de tâche de plus de 2 h : découpe.
- Ne déplace pas des objectifs entre trimestres ni ne choisis les projets du mois sans le dire.
- N'invente pas de domaine ni de groupe : utilise ceux qui existent ; propose d'en créer si besoin.

## 8. Codes d'erreur métier (422)

| Code | Signification |
| --- | --- |
| `GROUP_REQUIRED` | un projet a au moins un groupe |
| `TOO_MANY_DOMAINS` | 3 domaines au plus par projet (retire un groupe) |
| `PRIMARY_DOMAIN_INVALID` | le domaine principal doit venir des groupes du projet |
| `MONTH_PROJECT_INCOMPLETE` / `ACTIVE_PROJECT_INCOMPLETE` | projet du mois incomplet (`details` = manques) |
| `MONTH_IN_PAST` | mois déjà passé |
| `INVALID_STATUS_TRANSITION` | passage de statut interdit (le message dit lequel utiliser) |
| `USE_ABANDON` | `success: false` refusé : un projet terminé est réussi, sinon il est abandonné (D-140) |
| `INVALID_DURATION` | durée 5, 15, 30, 60 ou 120 min |
| `TASK_LOCKED` | la tâche attend la précédente ou un prérequis |
| `TASK_NOT_TODO` / `TASK_CANCELLED` | tâche déjà faite / annulée |
| `TASK_NOT_DONE` / `DONE_IN_FUTURE` | `doneAt` sur une tâche pas faite / dans l'avenir (D-152) |
| `PROJECT_NOT_ACTIVE` | tâche d'un projet ni prêt ni du mois |
| `DEPENDENCY_CYCLE` | la dépendance créerait une boucle |
| `DEPENDENCY_SELF` / `DEPENDENCY_NOT_FOUND` | un projet ne dépend pas de lui-même / prérequis introuvable |
| `PATH_NOT_LINEAR` | réordonnancement d'un chemin qui a des branches : utilise `setDependencies` |
| `NOT_IN_QUARTER` | l'objectif n'est pas dans le trimestre indiqué |
| `PLAN_APPLY_CONFLICT` (409) | le plan a changé depuis `baseVersion` : relis `GET /plan-graph` |
| `RECURRENCE_INBOX_ONLY` / `INVALID_RECURRENCE` | récurrence : Inbox seulement, RRULE valide |
| `DEADLINE_REQUIRED` / `DEADLINE_BEFORE_QUARTER` / `DEADLINE_AFTER_QUARTER` | objectif : deadline obligatoire, dans son trimestre |
| `INVALID_CRITICALITY` | criticité 1, 2 ou 3 |
| `NOT_IN_OBJECTIVE` / `NOT_IN_PROJECT` / `REORDER_INCOMPLETE` | réordonnancement incohérent |
| `INVALID_SHORT_NAME` / `SHORT_NAME_TAKEN` | nom court impossible comme nom de dossier / déjà pris dans le domaine |
| `INVALID_VAULT_PATH` | chemin du vault : depuis la racine, en `.md`, sans caractère interdit |
| `UNKNOWN_LINK_SCHEME` | lien sans préfixe connu |
| `GROUP_IN_USE` / `GROUP_NAME_TAKEN` | groupe encore utilisé / nom déjà pris |
| `INVALID_WEEK` / `INVALID_MONTH` / `INVALID_QUARTER` / `INVALID_PERIOD` | clé de période invalide |
| `PERIOD_NOT_OVER` | rapport demandé pour une période pas encore terminée |
| `INVALID_DATE` | date impossible ou mal écrite (`AAAA-MM-JJ`) |
| `UNSUPPORTED_MEDIA` | photo dans un format non lu (HEIC refusé : envoyer du JPEG) |
| `PHOTO_TOO_LARGE` | photo de plus de 40 Mo ou de 100 millions de pixels |
| `URL_UNREADABLE` | lien partagé illisible : **avertissement non bloquant**, l'envie est créée avec un titre « (à confirmer) » |
| `PLACE_PROVIDER_UNAVAILABLE` (503) | recherche de lieux indisponible : lieu mémorisé ou tapé à la main |
| `CAPTURE_ONLY` (403) | un jeton « capture » n'appelle que les routes de capture |
| `NOT_PLANNED_EXPERIENCE` | seule une expérience encore à vivre se rattache à un souvenir |
| `SOUVENIR_EXISTS` | cette expérience a déjà un souvenir |
| `PLACE_IN_USE` | lieu encore utilisé par un souvenir |
| `PERSON_EXISTS` | une personne porte déjà ce nom |
| `USER_ONLY` (403) | route réservée à l'interface |
| `OTHER_SITE` (403) | session seulement : écriture envoyée par un autre site (jamais avec un jeton) |
| `TASK_NOT_FOUND` / `GROUP_NOT_FOUND` | tâche ou groupe inconnu (dans une sélection, une liste de groupes) |
| `TASK_TOO_LONG` | tâche de plus de 2 h : la découper |
| `NOT_IN_WEEK` | « aujourd'hui » : seulement une tâche à faire de la semaine en cours |
| `NOT_KEEPABLE` | « garder » : seulement une tâche de l'Inbox à faire, sans échéance ni récurrence |
| `NOT_MONTH_PROJECT` | prolonger : seulement un projet du mois en cours |
| `FOCUS_PINS_FULL` / `FOCUS_NOT_LISTED` | déjà autant d'épinglés que de focus / élément hors de la liste du focus |
| `INVALID_TASK_LINES` | liste collée vide, trop longue ou avec une ligne refusée (le message dit laquelle) |
| `INVALID_RANGE` | calendrier : `from` avant `to`, période trop longue |
| `NO_PHOTO` / `PHOTOS_DISABLED` | aucune photo reçue (une seule par envoi sur un souvenir) / photos non configurées sur le serveur |
| `SAME_SOUVENIR` / `PHOTO_ELSEWHERE` | fusion d'un souvenir avec lui-même / photo d'un autre souvenir |
| `BAD_REQUEST` (400) / `RATE_LIMITED` (429) / `INTERNAL` (500) | requête illisible / trop de requêtes / erreur inattendue (à signaler) |

Les autres codes (`AI_*`, `BAD_CREDENTIALS`, `INVALID_SETTINGS`, `INVALID_EXPORT`, `NOTIFY_*`, `TOKEN_NAME_TAKEN`…)
viennent de routes réservées à l'interface.

## 9. Outils MCP

Chaque outil appelle l'API ci-dessus : mêmes règles, mêmes codes. Chaque paramètre est décrit ; les annotations
disent si l'outil lit (`readOnlyHint`) ou supprime / remplace l'existant (`destructiveHint` : demande d'abord à
l'utilisateur). Un jeton « lecture » ne voit que les outils de lecture.

- **Lecture** : `get_context` (vue d'ensemble), `list_domains`, `get_guide` (ce document), `search`, `list_objectives`, `get_objective`,
  `list_projects`, `get_project`, `get_templates`, `get_experiences`, `list_meta_objectives`, `get_meta_objective`,
  `get_plan_graph`, `preview_plan_changes`, `list_tasks`, `list_inbox`, `get_task`, `get_calendar`, `parse_task`,
  `get_cap`, `get_week_plan`, `get_week_focus`, `get_month_focus`, `list_reports`, `get_report`, `get_daily_recap`, `list_vacations`, `list_changes`, `list_souvenirs`, `get_souvenir`,
  `search_places`, `list_persons`, `get_living_report`.
- **Écriture** : `create_objective`, `update_objective`, `create_idea`, `create_project` (projet, tâches et promotion
  en un appel), `update_project`, `duplicate_project`, `duplicate_objective`, `duplicate_task`, `keep_task`, `promote_idea`, `add_experience_idea`,
  `log_experience`, `set_objective_quarter`, `set_project_month`, `extend_project`, `complete_project`, `create_meta_objective`,
  `update_meta_objective`, `set_objective_meta`, `add_project_dependency`, `reorder_objectives`, `create_tasks`,
  `set_week_focus`, `pin_week_focus`, `set_month_focus`, `pin_month_focus`, `set_focus_count`, `set_task_today`, `postpone_task`, `update_task`, `complete_task`, `reorder_tasks`, `log_done_task`, `add_inbox_task`, `propose_week_plan`,
  `add_vacation`, `add_resource`, `update_souvenir`.
- **Suppression ou remplacement** : `set_project_dependencies`, `remove_project_dependency`, `apply_plan_changes`,
  `set_week_plan_items`, `remove_vacation`, `delete_task`, `delete_project`, `delete_objective`, `delete_meta_objective`.
