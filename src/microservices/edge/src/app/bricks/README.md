# Les briques de l'interface

Une brique par fichier (chantier 81). Les règles qui valaient pour toutes, recopiées de l'en-tête de l'ancien
`ui/Bricks.jsx` ; celles du chantier 81 sont dans `docs/roadmap/chantier-81-refonte-des-pages.md` (§0).

```
LES BRIQUES DU LAUNCHER — la direction C (« tuiles et groupes »), choisie et validée par le porteur le
2026-11-13 (docs/reports/2026-11-13-launcher-modeles/composants.html). Définies UNE fois, ici ; le menu de la
partie, les réglages d'un jeu et chaque page des Réglages s'en composent, et rien d'autre ne dessine un groupe,
une ligne, une tuile ou un geste destructif à sa façon.

LES RÈGLES, mesurées sur les modèles :
  - un seul bord gauche : le rond de Retour, les onglets, la recherche, les tuiles, les intitulés, les groupes,
    les textes et les boutons commencent sur la même verticale ; le titre suit le rond sur sa ligne, le fil
    d'Ariane sous le titre, plus petit (PageHeader) ;
  - `mb-3` sous chaque intitulé de groupe (sous son aide quand il en a une), `mt-4` entre deux groupes ;
  - un groupe est un conteneur arrondi (`Rows`), et il a TOUJOURS un titre quand il en existe un honnête (le
    porteur, 2026-11-13 : « chaque section doit toujours avoir un titre si possible »), et SA DESCRIPTION sous le titre
    (chantier 81 ; le porteur, 2026-12-08 : « Il faut que chaque section ait une description » ; `Section` signale
    l'oubli dans la console, `[section]`) ; ses lignes s'ouvrent
    (NavRow ; SplitRow quand un geste se pose à leur bord droit), se règlent sur place (SwitchRow, SelectRow, RangeRow, ChoiceRow, TextRow) ou renseignent (InfoRow : le
    libellé, sa valeur dessous, à gauche — le porteur, 2026-11-16, « Au lieu de les mettre en 2 colonnes ») ;
  - LE TITRE ET LA DESCRIPTION D'UNE LIGNE NE CHANGENT JAMAIS (le porteur, 2026-12-08) : ce qui dépend de sa valeur ou
    de son état est une note SOUS le contrôle (RowNote : `note` de SwitchRow, SelectRow, StackRow ; la note d'une
    option de ChoiceRow) ; une section qui ne vaut pas dans le choix du moment est grisée (`Section disabled`) ;
  - LE BORD DROIT D'UNE LIGNE DIT CE QU'ELLE FAIT (NavRow, `opens`) : le chevron pour une page, « ? » pour une
    question, « i » pour un renseignement, l'icône de son geste ou rien (le porteur, 2026-11-14) ;
  - L'ORDRE D'UNE PAGE : ses listes d'abord, puis ses autres sections, puis « Plus », puis « Danger », puis « Bon à
    savoir » et « Guide », TOUJOURS en dernier (le porteur, 2026-11-14 : « Les sections sont toujours après les
    listings » ; 2026-11-16 : « la section bon à savoir et guide sont toujours en dernier. Même après danger. » ;
    2026-12-09 : « la section plus est toujours en dernier (c'est une règle) ») ; « Guide » renvoie aux documents du dépôt public, en section
    de texte (titres en lien, texte dessous) et non en lignes (GuideSection, TextSection) ;
  - PAS D'ALERTE (le porteur, 2026-11-16 : « retirer les alerts ») : un renseignement est une ligne d'une section
    d'informations (InfoRow) ou l'aide d'un groupe (`help`), une erreur une ligne atténuée (Note) ;
  - UN GROUPE QUI SERT DE FORMULAIRE N'A PAS DE TRAITS, ses lignes espacées d'un mb-3, et ses interrupteurs n'y ont
    pas d'icône à gauche ; un groupe de liens a ses traits d'un bord à l'autre (le porteur, 2026-11-14 ; Rows) ; LES LIGNES D'UN
    LISTING NE SONT PAS UN FORMULAIRE : une liste garde ses traits, même quand ses lignes sont des interrupteurs (le
    porteur, 2026-12-09, sur les codes de triche ; `gf-listing-rows`) ;
  - UN INTERRUPTEUR EST EN COLONNE : son titre, l'interrupteur dessous au bord gauche, sa description, sa note
    (SwitchRow ; le porteur, 2026-12-09 : « On va garder les switches comme ça pour le moment ») ; L'INTERRUPTEUR EST UNE
    PASTILLE, celle de la fiche d'un jeu : verte allumé, rouge éteint, sans bouton qui glisse (le porteur, le même jour :
    « remplacer le design du switch par des pastilles vert ou rouge (quand c'est off) » ; launcher.css) ; SON ICÔNE
    D'INTERRUPTEUR DANS LA PASTILLE, à gauche de son texte, allumée ou éteinte comme lui, la pastille à la marge de
    `py-1 px-2` ; le titre, la pastille et la description serrés (le porteur, le même jour) ;
  - LE BOUTON D'UN FORMULAIRE A SA PROPRE SECTION, après celles de ses champs (ButtonSection ; `#844`, le porteur,
    2026-12-07 : « il faut les rendre dans une section indépendante. Avec toujours un texte juste au dessus de la ligne
    horizontale ») : son état (saveState, ou celui du geste), le trait, le bouton. Exceptionnellement, elle n'a ni
    titre ni description, un mt-3 la sépare de la section d'avant (`#917`, le porteur, 2026-12-09). Il remplace
    SubmitRow, qui le posait dans l'encadré du groupe (2026-11-13) ;
  - LA RÉPONSE D'UN BOUTON SE DIT À LA PLACE DE SON ÉTAT (`#917` ; le porteur, 2026-12-09 : « au lieu d'avoir le
    skeleton.Modal. On peut tout simplement mettre le message retour dans la partie texte du FormButton ») : une icône
    pleine et plus grande (bi-check-circle-fill, bi-x-circle-fill, bi-exclamation-triangle-fill, bi-info-circle-fill),
    en haut à gauche, puis le texte à sa droite, le tout dans la couleur de la réponse — success, danger, warning,
    info ; plusieurs choses à dire en puces sous le texte (`lines`) (useFormReply, la propriété `reply` de
    ButtonSection) ; elle s'efface au prochain changement d'un champ. L'état a son icône aussi, le « i » gris. La fenêtre de Skeleton ne reste qu'à
    une double confirmation. CE QUI N'A PAS DE BOUTON OÙ RÉPONDRE PASSE PAR UN TOAST DE SA COULEUR (le porteur,
    2026-12-09, issue #101 : « Oui un toast avec l'état », « Toast aussi avec état si réussit ») : une ligne qui agit,
    un geste de « Danger », la réussite d'un formulaire qui quitte sa page (son échec, sous le bouton) ;
  - UN GESTE QUI N'APPARTIENT À AUCUN GROUPE EST UNE LIGNE, pas un bouton (« Les boutons orphelins […] ne doivent
    pas être des boutons mais des liens ») : ce qui détruit dans la section « Danger » (DangerSection, DangerRow),
    le reste dans le groupe « Plus » ; grisée quand le geste n'est pas disponible, sa raison en sous-titre ;
  - TOUTE CONFIRMATION EST LA FENÊTRE DE SKELETON (useConfirm ; « utilise skeleton.Feedback pour les fenêtres de
    confirmation partout dans le launcher ») ;
  - LES BOUTONS SONT PLEINS, et leur couleur vient de leur sorte et de leur lieu : primary pour valider et danger
    dans les Réglages ; sur les écrans, success pour le geste principal et les ronds, les autres couleurs gardées
    (secondary, warning, danger) ; un choix segmenté primary et outline-primary partout (libs/ui.js, `useButton()` ;
    le porteur, 2026-11-14) ;
  - LE BOUTON D'UN FORMULAIRE EST FormButton (Forms.jsx) : « ••• » tant que rien n'a changé, une ligne au-dessus ;
  - UN SEUL FORMULAIRE À BOUTON PAR PAGE (`#850` ; le porteur, 2026-12-07) : un deuxième devient une page enfant,
    ouverte par une ligne de « Plus » (de « Danger » s'il détruit) ; une section qui s'enregistre au changement n'a
    pas de bouton et ne compte pas ;
  - UN BOUTON PORTE SOIT UN TEXTE, SOIT UNE ICÔNE, JAMAIS LES DEUX (le porteur, 2026-11-13) : les gestes sont
    des boutons de texte ; LE BOUTON D'UN CHAMP EST SOUS LE CHAMP, SUR TOUTE SA LARGEUR, ET C'EST UN TEXTE (FieldButton ;
    le porteur, 2026-12-09 : « Faire passer le bouton en dessous du champ et en w-100 avec du texte et non du icône ») —
    plus de bouton accolé ni d'icône seule à côté d'un champ, sauf le bouton des filtres d'une liste, accolé à sa
    recherche (le porteur, 2026-12-09 : « Il n'est pas concerné »). Les lignes et les tuiles, qui ne sont pas des
    boutons, gardent icône et libellé ;
  - une ligne EMPILÉE (un sélecteur, un champ, une glissière, un choix) n'a pas d'icône : son contrôle prend la
    largeur ;
  - un seul arrondi, 10 px, pour tout ce qui est arrondi (`$gf-radius`, bootstrap.scss ; le porteur, 2026-12-08 :
    « mets tous les aroundis à 10px ») : boutons, champs, tuiles — une tuile est un bouton —, le groupe d'une section
    (launcher.css, `.gf-list`), les fenêtres, les toasts, les pastilles.
```
