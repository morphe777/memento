# Mémento — objectifs, projets, charge mentale

**Mémento** est le nom de l'application (interface, titres, PWA). Identifiant technique : `memento` (dépôt, packages, images Docker, base de données, hôte `memento.example.lan`).

Outil personnel, mono-utilisateur, auto-hébergé (homelab). Il organise ma vie en Domaines › Objectifs › Projets › Tâches, me propose chaque lundi un plan de semaine plafonné en heures, et produit des rapports figés. Il est piloté par IA (API + MCP) mais doit rester 100 % utilisable à la main.

## Lire dans cet ordre

1. `docs/02-dossier-dev.md` — **le document de travail** : architecture, stack, modèle de données, règles métier (RB-xx), moteur, rapports, API, MCP, pages, design system, plan par lots.
2. `docs/01-specs-fonctionnelles.md` — le pourquoi et le détail fonctionnel (IDs VIS, G, DM, CH, WF, R, V, F, NF). La section **9.0 « Décisions prises »** prime sur tout le reste.
3. `maquettes/README.md` puis les 4 fichiers `.dc.html` — référence visuelle et comportementale des écrans clés, figée à la v0.1.
4. Dossiers de conception livrés à part (Vue Plan : V-20 à V-31, DM-100 à DM-114, CH-20 à CH-23, CA-xx ;
   Expériences et souvenirs : EX-xx, CE-xx, QE-xx) : hors du dépôt (`~/memento-dossiers/`, la Vue Plan reste dans
   l'historique Git). Leurs règles sont reprises dans `docs/DECISIONS.md` et le code ; ne jamais les remettre dans le dépôt.
5. `docs/DECISIONS.md` — toutes les décisions prises depuis (D-01 à D-1xx), datées : elles priment sur les documents
   précédents. `docs/api/guide-ia.md` : le contrat lu par l'IA (routes, outils MCP, codes d'erreur).

Priorité en cas de conflit : décisions datées (Specs §9.0, puis `docs/DECISIONS.md`) > dossier de dev > maquettes > reste des Specs.

## Règles de travail

- **Réponses succinctes** : puces, peu de texte à lire, pas de blabla. Pour une idée nouvelle : un résumé court de
  la solution envisagée avant d'écrire du code.
- Développer **lot par lot** (dossier de dev §13). À la fin de chaque lot : tests verts, courte démo, puis **s'arrêter et attendre ma validation** avant le lot suivant.
- Toute la logique métier est dans `packages/domain`. Le front et le MCP passent par l'API (F-26) ; le worker appelle
  `packages/domain` directement (mêmes règles, pas d'appel HTTP).
- Toute règle métier vit dans `packages/domain`, avec ses tests unitaires et son ID en commentaire.
- Interface en français ; code, noms de tables, endpoints et messages de commit en anglais.
- Si une règle manque ou est ambiguë : prendre l'option la plus simple, l'écrire dans `docs/DECISIONS.md` (date, contexte, choix) et me la signaler en fin de lot. Ne jamais inventer silencieusement une règle métier.
- Ne pas exposer de service sur Internet ; aucun secret dans le dépôt.
- Les décisions encore ouvertes sont listées en dossier de dev §14 : les valeurs proposées s'appliquent tant que je n'ai pas tranché.

## Depuis la v1.0 (publiée le 08/11/2026)

Le dépôt GitHub est **public**. Chaque changement passe ces règles.

**Données personnelles et confidentialité**
- Aucune donnée réelle dans Git : exemples, tests, fixtures, docs et seed sont fictifs. Mes données restent dans
  `data/` (ignoré).
- Ne jamais committer `docs/audit/` ni `data/private/` (failles décrites, chaînes personnelles, scripts privés).
- Le hook `.githooks/pre-push` refuse un push contenant une chaîne personnelle (`git config core.hooksPath .githooks`
  dans chaque clone). Ne jamais le contourner (`--no-verify`).

**Code**
- Une règle métier = `packages/domain` + test + ID en commentaire + ligne dans `docs/DECISIONS.md` si elle est
  nouvelle. Règles simples, sans cas particuliers.
- Nouvelle route API : la classer dans `apps/api/src/access.ts` (`read`, `write`, ou absente = interface seule). Le
  test matriciel (`apps/api/test/access-matrix.test.ts`) couvre toutes les routes et doit rester vert.
- Dates : valider les jours réels (D-126) ; heure de Paris, jamais UTC, pour jours, semaines et mois.
- Jobs planifiés : passer par `once()` de `services/jobs.ts` (tout ou rien, relance, échec signalé, C-07). Pas de
  `catch` vide.
- Une route ou un outil MCP qui change : mettre à jour `docs/api/guide-ia.md` (lu par l'IA à l'exécution).
- Interface : **le même comportement partout** (D-40). Toute modification s'ouvre dans le panneau à droite (`Panel` +
  `SAVE_HINT`) : clic à côté ou ✕ = enregistrer si quelque chose a changé, Échap = annuler. Pas de formulaire en ligne
  avec ses propres boutons Annuler / Enregistrer (sauf un parcours guidé comme la vérification d'une capture). En
  Configuration : un seul « Enregistrer » par onglet, collé en bas (`SaveScope` / `useSaveEntry`, D-203). Toute
  page de détail a un « ‹ Retour » visible : l'app installée sur iPhone ou iPad n'a pas de bouton retour.

**Aides (i) (D-201)** : une forme unique partout, sans exception.
- Un tableau ou un écran montre l'info de base ; le détail (règles, réglages, calculs) va dans le (i).
- Contenu en JSX, jamais une longue chaîne : `<span className="tip-p">` par idée (2 ou 3 au plus), `tip-li` pour
  une liste (« ; » entre puces, « . » à la fin).
- **Gras** (`<b>`) : l'idée clé de chaque paragraphe, une seule. Souligné (`<u>`) : un chemin dans l'interface
  (« <u>Configuration › Général</u> »).
- Formule : seule sur sa ligne, `<span className="tip-f">` (police à chasse fixe), écrite comme le code la calcule.
  Valeur à taper, commande : `<code>`.
- Couleur seulement si elle porte un sens (code couleur d'un état). Pas de numéro de décision (D-xx) dans le texte.
- Une phrase courte et seule peut rester une chaîne simple. Vérifier que le (i) dit vrai quand la règle change.

**Tests**
- Écrire d'abord le test qui échoue, puis la correction.
- Avant chaque commit : `pnpm check` (lint, typage, tests, ~40 s). `pnpm test:dates` (autres jours, ordre
  aléatoire) tourne en CI à chaque push (D-185). Tests à horloge fixe (`makeCtx(date)`), jamais dépendants du jour réel.
- Essais manuels : instance isolée (copie de base dans le scratchpad, ports 4520 et plus, faux LLM). Ne jamais
  modifier `data/memento.db`. Redémarrer l'instance de dev avant de me demander de vérifier.

**Version et livraison**
- Commits locaux en anglais, fichiers ajoutés un par un, messages factuels.
- **Process (29/11/2026)** :
  1. **Fin d'un dev** : passer à la version suivante (tous les `package.json` et `docker-compose.yml`, si ce n'est
     pas déjà fait depuis la dernière prod) : l'interface l'affiche (« Mémento vX.Y.Z », lue au démarrage de l'API),
     je distingue ainsi dev et prod. Puis le publier en DEV (`pnpm build` puis redémarrer l'API sur 4500, et le
     worker / MCP si leur code a changé), vérifier que le serveur de dev répond et affiche la nouvelle version,
     puis me dire que je peux vérifier.
  2. **« Go en prod »** = tout faire sans redemander : doc à jour (DECISIONS, guide IA, CHANGELOG), version,
     vérifications de version, commit, push GitHub, tag, image Docker construite et poussée
     (`./install/build-and-push.sh`). Je fais seulement la dernière action sur l'hôte Docker (pull + redémarrage) :
     me la donner en une ligne.
  - Sans « go en prod » : ni push, ni tag, ni image, ni action sur la production.
- Avant une version, une seule fois en local : `pnpm check`, `pnpm test:dates`, `pnpm test:e2e` (parcours
  Playwright, base jetable).
- Version : la même dans tous les `package.json` et `docker-compose.yml`, une entrée dans `CHANGELOG.md`, puis
  push, tag `vX.Y.Z`, `./install/build-and-push.sh` (refuse sans le tag) sans attendre la CI (D-185). La CI reste le
  filet : si elle échoue, me prévenir et corriger dans la version suivante.
- Migration de base : `pnpm db:backup` avant ; après, `pnpm db:check` doit être propre.
- `install/docker-compose.yml` n'est qu'un exemple public : la production utilise son propre compose.
