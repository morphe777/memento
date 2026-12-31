# Changelog

Format : une entrée par version publiée (tag `vX.Y.Z`, image `morphe777/memento:X.Y.Z`).

## 2.3.1 — 2026-12

- **Ma semaine sur téléphone** : le focus tient sur une ligne, un appui l'ouvre. « Fait » et « Expé. » passent sous les
  tâches, qui remontent d'autant.
- **Menu de gauche sur ordinateur** : son bord droit se glisse pour l'élargir ou le réduire, un double-clic remet la
  largeur d'origine. Le choix est gardé sur l'appareil.
- **Planifier › Mois** : l'aide des objectifs du trimestre explique les points ●●● (criticité).

## 2.3.0 — 2026-12

- **Ma semaine sur téléphone** : le titre de la tâche a toute la première ligne, à hauteur de la case. Focus, retard,
  durée et projet passent dessous, le soleil à droite.
- **Ma semaine** montre toutes les tâches prévues cette semaine et toutes celles terminées cette semaine.
- **« Semaine prochaine »** : reporte une tâche en un geste, depuis sa fiche ou le clic droit (compte un report).
- **Échéance aujourd'hui** : la tâche va dans la semaine et dans les tâches du jour (☀).
- **Recherche** : le clic droit sur une tâche ou un projet trouvé ouvre son menu.
- **Kanban au doigt** : un appui long prend la carte, un glissement fait défiler la page.
- **Worker arrêté** : après 15 minutes sans signe de vie, un avertissement part sur tous les canaux réglés.
- **Récurrences** : « le 31 » tombe le dernier jour des mois courts. Un objectif à échéance en fin de mois y reste quand
  il est renouvelé. Annuler la fin d'un projet récurrent retire la copie créée, si elle n'a pas été touchée.
- **Mois** : la capacité ne compte plus les jours de vacances.
- **Rapports** : le rapport du trimestre montre la dérive du plan (prévu et fait, hors plan). « Cap tenu » compte le
  travail fait avant la clôture d'un objectif. « Évitement » ignore les projets terminés ou abandonnés.
- **Cap de la semaine** : un texte écrit à la main est gardé le lundi tant que le focus ne change pas.
- **Photos supprimées** : gardées 30 jours dans `photos/trash` avant l'effacement.
- **Import** : un ancien export est remis au mois en cours tout de suite.
- **Mots** : « Échéance » et « T4 2026 » partout. Le tri « Fait / total » des projets suit les heures faites.
- **Nouveautés** : un clic sur la version ouvre cette page.
- **IA** : le prompt « Trimestre », inutilisé, est retiré. MCP : nouvel outil `postpone_task`.

## 2.2.0 — 2026-12

Version de fiabilité, après une revue complète de l'application.

- **Saisie protégée** : si un enregistrement est refusé, le panneau reste ouvert avec le texte tapé. Seuls les champs
  modifiés sont envoyés : une fiche rouverte n'écrase plus un changement fait entre-temps. Entrée dans un champ d'une
  ligne enregistre le panneau. Avertissement avant de quitter un onglet de Configuration non enregistré.
- **Suppressions** : une confirmation partout (photo, ressource, groupe, jeton, vacances, lieu).
- **Navigation** : « ‹ Retour » sur toutes les pages de détail, page « introuvable », et un message avec « Réessayer »
  quand le serveur ne répond pas (avant : page vide ou écran de connexion).
- **Téléphone** : la barre « Enregistrer » de Configuration passe au-dessus des onglets du bas ; cases plus faciles à
  toucher ; titres d'objectifs lisibles dans Planifier › Mois.
- **Clavier et lecture d'écran** : le focus reste dans le panneau ouvert et revient à sa place, contraste relevé en
  thème clair.
- **Règles** : tâches enchaînées dues cette semaine cochées d'office, projet prolongé visible dans les semaines du mois
  suivant, objectif ou projet récurrent renouvelé sans perte, dates du 29 février, « Ce jour-là », annulation d'un abandon.
- **IA** : une clé n'est envoyée qu'au serveur pour lequel elle a été saisie. Appliquer la proposition du mois prolonge
  un projet en cours au lieu de le sortir de son mois.
- **Vitesse** : la page Tâches et les gros volumes demandent nettement moins de temps et de mémoire.
- **Sécurité** : lecture des liens partagés, sessions, journaux et droits resserrés ; dépendances mises à jour.
  Une écriture venue d'un autre site du même domaine est refusée (`OTHER_SITE`). Une photo de plus de 100 millions de
  pixels est refusée.
- **API** : messages d'erreur en français avec le champ en cause ; nouveaux codes `OTHER_SITE` et
  `DEADLINE_BEFORE_QUARTER`. MCP : `complete_task` sans temps réel accepté.
- **Exploitation** : l'API et le worker peuvent démarrer en même temps. Ils s'arrêtent avec un message clair si le
  dossier de données n'est pas accessible en écriture ; il doit appartenir à l'utilisateur 1000 (comme avant). Une
  copie de sauvegarde ratée ne reste plus sur le disque. Pas de migration.

## 2.1.3 — 2026-12

- **Coller une liste** : plusieurs lignes collées dans la saisie d'une tâche donnent une tâche par ligne, à relire
  avant d'ajouter. Puces et numéros retirés, dates et durées lues dans chaque ligne. API : `POST /tasks/lines`.
- **Objectif** : « Rattacher un projet existant » sous le chemin, parmi les projets et idées sans objectif.
- **Messages** : un lien « Ouvrir » quand une création laisse sur la page en cours.
- **Menu** : 35 % d'espace en plus entre les sections, sur ordinateur seulement.
- **Configuration** : le réglage de purge des idées, jamais utilisé, est retiré.

## 2.1.1 — 2026-12

- **Heures par domaine** : une tâche compte une seule fois, dans le domaine principal de son projet, dans les rapports
  comme dans Ma semaine. Les rapports déjà figés ne changent pas.
- **Souvenirs** : sans personne indiquée, le domaine est Famille, comme pour une expérience sans photo.
- **Sécurité** : Vite 8.3.8 (faille critique du serveur de développement ; l'image publiée n'était pas concernée).

## 2.1.0 — 2026-12

- **Ma semaine, « Aujourd'hui »** : une icône soleil sur chaque tâche de la semaine la met dans une section
  « Aujourd'hui », en tête de la liste (nombre de tâches et temps restants). Elle quitte sa place le temps de la
  journée et la reprend à minuit, sans report compté. Aucun effet sur le plan, le budget ni le focus.
- **Menu** : « Planifier » passe de « Exécuter » à « Piloter », au-dessus d'« Objectifs ».
- **API et MCP** : `PUT /tasks/{id}/today`, champ `today` dans l'exécution de la semaine, outil `set_task_today`,
  `week.today` dans `get_context`.
- **Compose d'exemple** : l'image est `latest` (avant : version figée) ; `X.Y.Z` sert au retour arrière.
- Migration : `task.today_on`.

## 2.0.1 — 2026-12

- **Ma semaine** : une carte Focus dont toutes les tâches de la semaine sont faites a son titre rayé et grisé, avec
  « ✓ Tâches de la semaine faites » (le projet n'est pas clos). La barre du Fait (fait ÷ budget) revient.
- **Nombre de focus** : réglé seulement dans Configuration › Moteur, de 1 à 20 ; le sélecteur des pages est retiré
  (D-219). API et MCP : `focus-counts` et `set_focus_count` acceptent 1 à 20.

## 2.0.0 — 2026-12

- **Focus de la semaine** (Planifier › Semaine) : les projets du plan triés par temps prévu (expériences à part), les
  premiers forment le focus (1 à 3, réglable, 2 par défaut) ; une étoile ★ fait passer un projet n°1 sans augmenter ce
  nombre, et tombe en fin de semaine. L'Inbox n'est jamais un focus. Répartition prévue et Alertes passent à droite.
- **Ma semaine** : cartes Focus (ligne de cap, reste à faire), Fait et Expériences sur une ligne, tâches du focus en
  tête de la liste avec leur n°.
- **Focus du mois** (Planifier › Mois) : les objectifs du trimestre dans l'ordre d'urgence, les premiers en cartes, le
  reste en lignes compactes ; étoile ★ comme la semaine.
- **Cap** : une ligne par focus ; « à revoir » dès que le focus change, puis réécrit par l'IA ; ↻ pour forcer. Nouveau
  **Cap du mois** (prompt dans Configuration › IA).
- **Configuration › Moteur** : bloc Focus (nombre de focus de la semaine et du mois).
- **API et MCP** : focus de la semaine (`focusBoard`, `board`) et du mois, épingles, nombre de focus ; outils
  `pin_week_focus`, `get_month_focus`, `set_month_focus`, `pin_month_focus`, `set_focus_count`.
- Numérotation : après 1.9, la version suivante est 2.0 ; l'API `/api/v1` ne fait que s'enrichir.
- Migration : `week_plan.pins`, table `month_focus`.

## 1.10.1 — 2026-12

- **Ouverture plus rapide** : l'app ne charge que l'écran affiché (les autres pages, la carte, la lecture des photos et le
  Markdown viennent à la demande), ses fichiers sont compressés et gardés sur l'appareil jusqu'à la version suivante.
- Dépendances : `cross-spawn` 7.1.2 et `minimatch` 11.0.13 (alertes de sécurité ; `cross-spawn` ne concernait que Windows).

## 1.10.0 — 2026-12

- **Vault Obsidian** : un projet a un **nom court** (nom de dossier, unique par domaine) et la **page** de ses notes dans
  le vault ; le lien qui ouvre la page est créé tout seul. Nom du vault dans Configuration › IA. Un projet récurrent les
  transmet à l'occurrence suivante. API et MCP : `shortName`, `vaultPath`, outil `list_domains`.
- **Liens** : tout préfixe connu est accepté et cliquable (`https`, `obsidian`, `smb`, `sftp`, `mailto`…) ; un simple chemin
  ou un préfixe inconnu est refusé.
- **Bonus** : une tâche en Bonus se planifie d'un clic (« + Semaine ») depuis sa fiche, le clic droit et Ma semaine ; les
  tâches repliées d'un projet se choisissent dans Planifier › Semaine.
- **Projet en bonus** pour le mois : sans charge, retard ni alerte ; ses tâches sont proposées en Bonus.
- **Configuration › Organisation** : « n projets » ouvre la liste des projets d'un domaine ou d'un groupe, fermés compris ;
  un domaine sans projet peut être supprimé.
- **Sélectionner** : une action sur plusieurs tâches d'un projet (terminer, semaine, bonus, deadline, durée, déplacer,
  supprimer).
- Migration : `project.short_name`, `project.vault_path`, `project.month_bonus`.

## 1.9.0 — 2026-12

- **Notifications** : un tableau (Bilan du soir, Rapport de la semaine, du mois, du trimestre) avec une case par
  canal, Appli et Telegram ; aucune case = pas d'envoi. « Canal : l'application » liste tous les appareils abonnés.
  Migration de données : un interrupteur éteint décoche ses lignes (D-200).
- **Aides (i)** : une forme unique dans tout le logiciel (gras, souligné pour un chemin, formules en police à chasse
  fixe) ; formules du moteur exactes (D-201).
- **« Fait hors plan »** : une tâche tracée ainsi n'est plus recopiée dans l'occurrence suivante d'un projet récurrent
  ni dans une copie. Migration : `task.logged_done` (D-202).
- **Configuration** : un seul « Enregistrer » par onglet, collé en bas ; onglet choisi en violet ; création avant la
  liste (Organisation) ; champs courts alignés, Inbox et Calendrier sur trois colonnes ; champs plus hauts (Modèles,
  Consignes, Prompts) ; fusion des proches sous « Avancé » (D-203).

## 1.8.0 — 2026-12

- **Planifier › Plan** : un objectif récurrent se répète dans chaque trimestre affiché, un projet récurrent dans
  chaque mois de son trimestre (et dans les objectifs répétés) ; occurrences à venir en pointillé, sur la même
  ligne d'un trimestre à l'autre, récurrents en premier ; leur charge compte dans la capacité. « Terminés » corrigé,
  aide (i) remise en forme (D-194).
- **Projet récurrent** : l'occurrence suivante attend la précédente (lien de dépendance), réussie ou non (D-194).
- **« À découper »** (✂) : un projet dont les dates couvrent plus d'un mois (D-195).
- **Ma méthode** : tes règles de travail, ajoutées au guide que lisent Claude et toute IA branchée (D-196).
- **Journal › « ↶ Annuler »** : défait la dernière action sur un élément (une création se supprime, un « Appliquer »
  du Plan s'annule en entier ; une suppression ne s'annule pas). Interface seule. Migration :
  `audit_log.undone_at`, `audit_log.undo_of` (D-197).
- **Configuration en 8 onglets** : Général · Organisation · Moteur & seuils · Notifications · Modèles · Souvenirs ·
  IA (Connexion, Consignes, Prompts) · Sécurité. Blocs encadrés, aides (i) relues ; les anciennes adresses mènent au
  bon bloc (D-198).
- **Clic droit** : « Libre » et « Expérience » (D-199).

## 1.7.0 — 2026-11

- **Prolonger un projet au mois prochain** : un projet du mois pas fini continue le mois suivant sans quitter le mois
  en cours (page du projet, clic droit, Planifier › Mois suivant). Le 1er du mois il reste actif au lieu de redevenir
  « prêt » (D-192). Migration : colonne `project.extend_next_month`.
- **Clic droit** : « Supprimer… » sur une tâche ou un projet, avec confirmation (D-193).

## 1.6.0 — 2026-11

- **Deadline → plan** : une tâche qui reçoit une deadline entre dans « Semaine » du plan de sa semaine (créé au
  besoin ; la semaine en cours si la deadline est passée). Sauf envie, tâche déjà prévue ou qui attend la
  précédente (D-186).
- **Tout est fait** : la dernière tâche cochée propose « Terminer le projet ? » ; le dernier projet terminé propose
  « Clore l'objectif ? ». Jamais terminé seul ; l'API le signale à l'IA (`finishProject`, `closeObjective`) (D-187).
- **Description** : un clic dessus la modifie dans le panneau de droite, la déplie sur une page (D-188).
- **iPhone** : grands boutons du +, « + Tâche » s'ouvre sur l'Inbox, nom du projet cliquable dans Ma semaine (D-189).
- **Clic droit** sur une tâche (Terminer, Deadline, Semaine, Dupliquer) ou un projet (Terminer, Pause, Deadline,
  Dupliquer), sur ordinateur et iPad avec trackpad (D-190).
- **Planifier › Mois** : repère « en cours » / « prochain » du mois ; barre des objectifs du trimestre à la couleur
  de leur état (En cours en violet), code couleur dans le « i » (D-191).
- **Ma semaine** : les tâches bonus montrent leur projet comme les autres (colonne sur ordinateur, lien sous le
  titre sur iPhone).

## 1.5.2 — 2026-11

- **Cap de la semaine** : un modèle d'IA pouvait laisser un morceau de sa réponse dans le texte (« …","projectId":"… »).
  Le texte s'arrête désormais au premier guillemet droit et le lien au projet est récupéré ; le schéma envoyé à
  l'IA rend `projectId` obligatoire, comme l'exige le mode strict des fournisseurs.
- **Recherche (⌘K)** : seulement ce qui est ouvert ; les tâches faites, projets terminés ou abandonnés et objectifs
  clos n'y remontent plus (D-184).
- **« Compléter » une fiche et « Compléter le budget »** : même correction du schéma (champs facultatifs → `null`),
  l'appel passe en mode strict au lieu du repli en JSON libre.

## 1.5.1 — 2026-11

- **Barres d'avancement** : le remplissage part de la gauche, d'une seule couleur (bleu avance, vert dans les
  temps, orange retard), sans gris en plus ; le trait reste « attendu à ce jour » (D-180).

## 1.5.0 — 2026-11

- **Barres d'avancement** des projets du mois (Ma semaine, rapports) : la partie remplie = le travail fait (%), un
  trait = ce qui devrait être fait à ce jour ; bleu au-delà (avance), orange jusqu'au trait (retard) (D-180).
- **Clore un objectif ou un méta-objectif** : bouton « Clore… » (Atteint, Partiel, Raté, Abandonné), « Rouvrir ».
  Un objectif clos est grisé partout (D-181).
- **Tâches de l'Inbox qui attendent** (sans deadline ni récurrence) : orange après 30 jours, « Toujours utile ? »
  après 60, avec « Garder » ou « Supprimer ». Seuils dans Configuration (D-182). Migration : colonne `task.kept_at`.
- **Jetons** : un jeton révoqué peut être supprimé, son nom est à nouveau libre (D-183).

## 1.4.2 — 2026-11

- **Envies à part** : elles ne sont plus dans l'Inbox et le moteur ne les propose plus (ni l'IA). Dans Planifier ›
  Semaine, un groupe **« Envies »** en bas : « + Semaine » pour en vivre une cette semaine, hors budget (D-178).
- **Partage de plusieurs photos depuis l'iPhone** : seule la première arrivait. Le Raccourci les envoie une par
  une avec un même numéro (`captureId`) et Mémento les range dans le même souvenir ; dates et titre automatique
  suivent toutes les photos (D-179). Guide du Raccourci réécrit pas à pas
  (D-177, D-179).

## 1.4.1 — 2026-11

- **+ iPhone** : « + Envie » depuis Ma semaine (avec « + Tâche ») et Idées (avec « + Idée de projet ») (D-176).
- **Envie** : une seule façon de l'ajouter, le panneau avec **Où** ; le champ rapide sans lieu d'À vivre est
  remplacé par un bouton « + Envie » (D-176).

## 1.4.0 — 2026-11

Un cap clair pour la semaine, et des retours iPhone / iPad.

- **Cap de la semaine** : en haut de Ma semaine et de Planifier › Semaine, les **2 grandes actions** de la semaine
  (« Poser le **carrelage** de la salle de bain »), écrites par l'IA **le lundi matin** d'après le temps prévu par
  projet, puis gardées. **↻** dans Planifier › Semaine pour les réécrire ; un clic pour les modifier à la main. Sans
  IA : les 2 projets qui ont le plus de temps prévu. Remplace les « pourquoi » qui tournaient (et leur réglage de
  vitesse) ; la page Cap ne change pas. Prompt « Cap de la semaine » en Configuration › IA (D-175).
- **Dupliquer une tâche** depuis sa fiche : copie à faire, juste sous l'originale, sans deadline ni semaine (D-174).
- **Dates** : un ✕ efface chaque date facultative (le « Réinitialiser » de l'iPad ne vidait rien) (D-174).
- **Envie avec lieu** : « + Envie » ouvre un panneau Quoi / Où / Durée / Domaine ; le lieu va dans la description
  avec un lien de carte (D-174).
- **+ iPhone sur Expériences** : « + Souvenir (photos) », « + Envie » ou « Vécue sans photo », quel que soit
  l'onglet (D-174).
- API : `GET` / `PUT /week-plans/{week}/focus`, `POST /week-plans/{week}/focus/refresh` (interface),
  `POST /tasks/{id}/duplicate`, `placeId` dans `POST /experiences`. MCP : `get_week_focus`, `set_week_focus`,
  `duplicate_task`.
- Données : migration `0012` (colonne `focus` de la semaine).

## 1.3.0 — 2026-11

Expériences et souvenirs : ce qu'on a vécu (photos, lieux, personnes), ce qu'on aimerait vivre (envies), un
seul menu « Expériences ».

- Chaque appel à l'IA est mesuré dans le journal (fonction, durée, tokens dont réflexion, relance, hôte), sans son
  contenu, pour trouver d'où vient la lenteur (D-156).
- **Souvenirs** : chaque expérience vécue a son souvenir (photos, lieu, personnes, une phrase, une note), y compris
  les anciennes (D-157). **« + Souvenir »** sur le téléphone ou **partage** depuis Photos par le Raccourci iPhone
  : date, lieu et titre pré-remplis, écran de vérification, photos envoyées en
  arrière-plan ; « Rattacher » à une expérience prévue, fusion avec un souvenir du même jour (D-158 à D-160).
- **Lieux par leur nom** (OpenStreetMap, désactivable), mémorisés une fois ; **proches** en Configuration ; domaine
  déduit des personnes (D-161 à D-163).
- **Domicile** (nom et adresse en Configuration) : une photo prise chez soi est « à la maison », et le reste après un
  déménagement. Ailleurs, aucun lieu choisi d'office : les lieux proches sont proposés ; une adresse ne donne pas de
  titre. Fiche souvenir : « ‹ Retour », modification dans le panneau comme partout (D-173).
- **Revivre** : journal par mois, carte (un point par lieu, rayon de vie), fiche avec galerie plein écran et
  parcours des photos, « Il y a un an » sur Ma semaine, bilan **« Vivre »** dans le rapport trimestriel et la page
  Expériences (D-166, D-167).
- **Un seul menu « Expériences »** : onglets **Vécues** (journal, carte), **À vivre** (prévues, envies) et
  **Bilan** (D-170).
- Lieux plus fiables : Photon prend le relais quand Overpass ne répond pas, l'écran de vérification recherche autour
  des photos dès leur arrivée, la recherche par nom donne d'abord, à moins de 100 km, les
  lieux qui contiennent les mots tapés, et « Garder … à l'endroit des photos » pour un lieu absent d'OpenStreetMap
  (D-169, D-171, D-172).
- **Envies** : la réserve d'expériences s'appelle désormais « Envies » ; « + Envie », et un lien ou un lieu partagé
  depuis l'iPhone devient une envie (titre lu sur la page ; texte, dates, prix et lieu dans la description). Le
  moteur en propose toujours quand la cible du mois n'est pas tenue (D-171).
- API : `/captures`, `/souvenirs`, `/photos`, `/places`, `/persons`, `/map`, `/living` ;
  jeton **capture** (D-168). MCP : `list_souvenirs`, `get_souvenir`, `update_souvenir`, `search_places`,
  `list_persons`, `get_living_report`.
- Données : les photos vont dans `photos/` du dossier de données (même bind, même sauvegarde) ; migrations `0010` et `0011` (D-171 : les envies d'avant deviennent des envies de la réserve).

## 1.2.0 — 2026-11

Demandes : repères de planification, expériences, aide de l'IA pour remplir la semaine.

### Fonctionnalités

- **Tâche planifiée** : une pastille discrète « Cette semaine » ou « Sem. du … » sur chaque tâche prévue dans le plan
  de cette semaine ou d'une semaine à venir (Inbox, projets, objectifs, Tâches, Expériences, fiche) (D-151).
- **« Faite le »** : la date et l'heure de fin d'une tâche faite se corrigent dans sa fiche, comme si elle avait été
  cochée à ce moment-là ; jamais dans l'avenir (D-152).
- **« J'ai vécu une expérience »** : un souvenir s'ajoute directement, déjà fait, Famille par défaut ou dans un
  projet ; la réserve propose aussi Famille par défaut (D-153).
- **Cible d'expériences par mois civil**, partout (une semaine compte pour le mois de son jeudi) ; le réglage de
  fenêtre glissante disparaît ; le rapport mensuel affiche « faites / cible » (D-154).
- **« Compléter le budget »** (Planifier › Semaine) : l'IA propose 1 à 3 tâches qui tiennent dans le temps restant,
  sans toucher à la sélection, chacune avec une étiquette, une raison courte et ses mots clés en gras (D-155).

### API, MCP et IA

- `plannedWeek` sur les tâches ; `PATCH /tasks/{id} { doneAt }` ; `POST /experiences/lived` et outil MCP
  `log_experience` ; `POST /ai/fill-week` (interface seulement) ; prompt « Compléter le budget » modifiable.

## 1.1.0 — 2026-11

Demandes (budget, répartition, graphe des projets) et lot 2 de l'audit v1.0.

### Fonctionnalités

- **Budget = fait + prévu** : la charge d'une semaine ou d'un mois compte ce qui est déjà fait dans la période (jour
  de Paris), plus ce qui reste prévu. Une tâche faite en avance consomme sa semaine et libère la suivante. « Plus de
  budget disponible » quand le fait atteint le budget (alerte, jamais bloquant) (D-137).
- **Planifier › Mois** : « Répartition prévue » par domaine, au-dessus des alertes (D-138).
- **Ma semaine** : graphe « Projets du mois » (aide à côté du titre) ; rien d'écrit pour un projet dans les temps ;
  projet terminé grisé, « terminé » à la place du délai ; « dans les temps » partout (D-139).
- Un projet ne « rate » pas : « Terminer » = réussi ; un récurrent non fini au changement de mois est abandonné, ses
  tâches faites restent faites (D-140).

### Règles et rapports

- Une semaine à cheval appartient au mois de son jeudi ; le rapport mensuel attend sa dernière semaine ; le rapport
  trimestriel attend la clôture des objectifs récurrents (D-142).
- Récurrentes, replanification, mois d'un projet rouvert, renouvellement par duplication, journal complété (D-143).
- Migrations de données une seule fois (D-141).

### API, MCP et IA

- Créations en plusieurs étapes en un appel, tout ou rien : tâche + semaine, projet + tâches + promotion, plusieurs
  projets (D-144).
- Un `GET` n'écrit jamais ; 409 pour un nom pris, 404 pour un jeton inconnu ; booléens stricts ; `GET /tasks` par pages.
- MCP : paramètres décrits, outils marqués lecture / destructifs, un jeton lecture ne voit que la lecture, nouveaux
  `list_tasks`, `list_inbox`, `get_task` (D-146). OpenAPI : erreurs et droits par opération.
- Données envoyées à l'IA délimitées et marquées « non fiables » ; une clé enregistrée ne part que vers son serveur
  (D-145).

### Données, exploitation

- Import vérifié à blanc avant toute écriture ; copie de sécurité ensuite, 5 gardées ; copies en mode 600 (D-145).
- La base refuse un statut inconnu et un jour qui n'existe pas ; index sur les colonnes filtrées (migration 0009).
- `/health` lit la base ; échecs de connexion et appels MCP journalisés ; recherche masquée dans les logs.
- Image de production allégée (578 → 378 Mo), dépendances à jour ; compose d'exemple : MCP sans accès aux données,
  ports sur `MEMENTO_BIND_IP` (D-147).
- Tests : sessions, révocations, chaque outil MCP, worker (D-148) ; parcours de bout en bout (Playwright).
- Documentation resynchronisée ; statut de chaque décision (D-149).

## 1.0.0 — 2026-11

Première version publiée. Correctifs issus de l'audit de sortie v1.0.

### Sécurité et accès

- Authentification décidée sur la route reconnue par le serveur, quelle que soit l'écriture de l'URL.
- Une seule liste des routes ouvertes aux jetons (`apps/api/src/access.ts`) ; le reste est réservé à l'interface.
  Fermés aux jetons : réglages, « Marquer comme revu », génération de rapport, écriture sur domaines et groupes (D-123).
- Paramètres du serveur MCP validés par les schémas du domaine, puis encodés.
- Suppression d'un projet : le journal garde le contenu des tâches supprimées.
- Limite de connexion par adresse réelle ; proxy à déclarer dans `MEMENTO_TRUST_PROXY`.
- En-têtes CSP, Permissions-Policy (et HSTS derrière HTTPS) ; les images des descriptions s'affichent en lien.

### Données et robustesse

- Règles de récurrence limitées à des clés et valeurs connues ; recherche d'occurrence bornée.
- Dates : seulement des jours qui existent (422 `INVALID_DATE`).
- `pnpm db:check` : contrôle en lecture seule des dates et récurrences déjà enregistrées.
- Transactions SQLite prises en écriture dès le début (plus d'échec sous verrou court).
- Jobs planifiés : tout ou rien, relancés jusqu'à réussir, échec signalé une fois dans les notifications.
- Rapports : période valide et terminée exigée (à partir de l'heure du job).
- `pnpm db:backup` / `pnpm db:verify` et procédure de restauration testée.

### Planification

- Fin de semaine : seules les tâches encore planifiables sont reportées.
- Un prérequis d'un autre projet, une fois fait, ne verrouille plus la tâche.
- Une nouvelle proposition de semaine garde les tâches déjà faites.

### Livraison

- Licence MIT, version unique dans tous les paquets, CI (lint, typage, tests à plusieurs dates et en ordre aléatoire,
  audit des dépendances, scan de l'image), image construite depuis un tag, version épinglée dans le compose.
- Dépôt public sans données personnelles ; une installation neuve démarre vide (seed générique).

## 0.x — 10/2026 à 11/2026

Versions de développement, non publiées comme telles : voir l'historique Git.
