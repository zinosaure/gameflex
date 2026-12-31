# Les briques de l'interface

Une brique par fichier : une section, une ligne, un champ, une liste, une carte, une question. Chaque page s'en compose, les réglages comme le menu
d'une partie, et rien d'autre ne dessine une ligne ou un bouton à sa façon.

Le modèle est **la charte des bandes**, que le porteur a choisie sur maquette le 2026-12-29 (`docs/reports/2026-12-29-la-charte-des-bandes/`) : elle a
remplacé les groupes en boîtes du 2026-11-13. Chaque fichier dit sa règle en tête, avec sa raison et sa date ; ce document dit laquelle prendre, et
les règles qui valent pour toutes.

| Où | Quoi |
|---|---|
| `bricks/` | les briques |
| `styles/pieces.css` | leur dessin, une fois : une ligne, un champ, un bouton, une carte, la feuille du bas, la lumière de la manette |
| `styles/bands.css` | les bandes d'une liste, et la page qu'on ouvre d'elles (`settings/Bands.jsx`, `shell/Page.jsx`) |
| `styles/appearance.css` | ce qu'un joueur choisit, et rien d'autre : la police, les couleurs, l'espacement, la pente (`libs/appearance.js`) |
| `styles/launcher.css` | les écrans des consoles et des jeux, la barre du haut |
| `styles/play.css` | une partie et son menu (`screens/play/menu/`) |

Sur la dev, `/admin/templates/gallery` les montre toutes à la suite, `/admin/templates/game` les écrans d'une partie qu'on ne provoque pas à volonté.

## Laquelle prendre

| On veut | La brique |
|---|---|
| ranger des lignes sous un titre | `Section` (`title`, `help`, `sense`), puis `Rows` |
| ouvrir une page, ou agir sur place | `NavRow` ; `opens` dit ce que la ligne fait ; `SplitRow` quand un geste se pose à son bord droit |
| un élément d'une liste, et ce qu'on peut en faire | `BandRow` : elle s'ouvre sur place, sur ses liens |
| un élément d'une liste qui se lit seulement | `ItemRow` : son nom, puis ce qu'on en sait |
| un renseignement | `InfoRow` : son nom, sa valeur dessous ; `GameFacts` pour un jeu |
| quelqu'un | `PersonRow` ; `AccountName`, `Avatar` dans une autre ligne |
| un réglage oui ou non | `SwitchRow`, un choix de deux valeurs |
| une valeur parmi plusieurs | `SelectRow`, repliée sur sa ligne ; `RadioRow`, à découvert, quand le choix fait toute sa section |
| plusieurs valeurs à la fois | `MultiSelectRow`, repliée sur sa ligne ; `CheckRow`, une case |
| une période, un jour | `DateRangeRow` ; `Calendar` |
| une grandeur | `RangeRow`, une glissière ; un petit nombre, `CountRow`, « − 2 + » |
| écrire | `TextRow` ; `AddressRow` pour une adresse réseau ; `FileRow` pour un fichier |
| un code à chiffres | `CodeField` pour l'écrire, `CodeCells` pour le montrer, `CodeRow` parmi d'autres champs, `CodeShown` pour relire le sien (`CodeField.jsx`) |
| recopier une valeur | `CopyField` ; `QrCode` |
| un bouton qui aide un champ | `FieldButton`, sous le champ |
| le geste d'une section qui n'a que lui | `ActionButton`, sur toute sa largeur ; deux, `FormButtons` |
| enregistrer | `SaveSection`, au changement ; `Rows auto` pour ce qui s'enregistre sans elle ; `ButtonSection` et le `FormButton` de `ui/Forms.jsx` pour ce qui se tape, se crée ou se lance |
| une liste | `Listing`, toujours : sa recherche, ses filtres (`FilterGroups`), sa pagination, ses lignes fantômes, son « Aucun… » |
| rien à montrer, hors d'une `Listing` | `EmptyState` |
| ce qui a une image | `Slides`, la file ; `GameCard` et `SaveCard` (`Cards.jsx`) dessus ; `GameImages` pour celles d'un jeu |
| des nombres | `Figures`, trois au plus ; `Columns`, dans le temps ; `ShareRow`, des parts |
| un journal | `LogRow` |
| un téléchargement | `DownloadRow` |
| une demande à répondre | `RequestRow` (`RecentNotices.jsx`) |
| une question, un renseignement par-dessus la page | `useConfirm`, `useAlert` (`use-confirm.jsx`) : la feuille du bas (`shell/Sheet.jsx`) |
| détruire | `DangerSection`, `DangerRow` |
| renvoyer à un guide, « Bon à savoir » | `GuideSection` ; `TextSection` |
| un état dit par sa couleur | `Pill` |
| nommer un bouton de manette | `Glyphs` : ses formes et ses flèches en icônes, le reste en lettres |

## Les règles

### Une section

- Un trait et un titre de la même couleur, une description, puis ce qu'elle contient. **Pas de boîte** : une ligne est un texte sur le fond de
  la page.
- **La couleur dit ce que la section fait** (`sense`, `globals/sections.js`), pas de quoi elle parle : modifier, ajouter, jouer, informer, détruire,
  facultatif.
- **Chaque section a sa description** (le porteur, 2026-12-08), une phrase, la même quel que soit l'état. Hors de la version publiée, la console signale
  l'oubli (`[section]`). Une section qui porte le nom de sa page ne le répète pas.
- **L'ordre d'une page : ses listes, ses autres sections, « Plus », « Danger », puis « Bon à savoir » et « Guide »**, toujours en dernier. Une section qui
  ne mène qu'ailleurs suit celles qui règlent.
- Une section dont les réglages ne valent pas dans le choix du moment reste à l'écran, grisée (`disabled`). Un réglage n'est jamais caché.

### Une ligne

- **Toujours dans cet ordre : son titre, sa valeur dessous, en couleur, puis son sous-titre ; et à son bord droit l'icône de ce qu'elle fait, rien
  d'autre** (le porteur, 2026-12-30 : « Évite les valeurs sur le côté droit. […] Le format est toujours ainsi : Titres (icône), Valeur (colorée),
  Sous-titres »). Un lien, un réglage, un renseignement, un téléchargement : `RowText` et `valueLine` l'écrivent, une fois. Dans une `Listing`, tout ce
  qu'on sait d'un élément est son sous-titre, joint par « • ».
- **Un élément par ligne**, jamais deux côte à côte (le porteur, 2026-12-30 : « Évite des mettre les doubles (ou plus) colonnes. Parce que sur certaines
  écrans le rendu n'est pas parfait »). Seuls vont par deux les boutons d'un formulaire, une adresse et son port, le retour et l'avance rapides.
- **Un trait sépare deux lignes, jamais deux réglages** (le porteur, 2026-12-29 : « Tu peux remettre les interlignes mais pas dans les formulaires et
  switches »). Chaque brique dit ce qu'elle est (`.gf-drop`, `.gf-set`, `.gf-field`), `pieces.css` pose les traits : aucune page n'en déclare.
- **Celles qui ouvrent une page viennent en dernier** (le porteur, 2026-12-30 : « si une fenêtre/un formulaire à des liens de profondeur alors, il faut
  qu'ils soient à la fin »), après ce qui se lit, se règle ou agit sur place ; seul ce qui détruit ou éteint reste après elles. L'épreuve des pages et
  celle des menus le vérifient (`misplaced`, `tools/recette/common.js`).
- **Elle s'ouvre sur ses liens** (`BandRow` ; le porteur, 2026-12-29 : « au lieu d'afficher les boutons tu affiches les liens comme sur les bandes ») : pas de
  boutons sous une ligne, et pas de page qui ne ferait que porter des liens. Une page reste pour ce qui se remplit, se cherche ou se regarde. Une
  seule ligne est ouverte à la fois, dans l'adresse (`useOpenRow`, `settings/SettingsPage.jsx`).
- **Son bord droit dit ce qu'elle fait** (`NavRow`, `opens`) : un chevron ouvre une page, « ? » pose une question, la poubelle rouge supprime (après la
  sienne), « i » renseigne, la flèche qui sort mène ailleurs, celle qui descend télécharge ; un geste sur place a son icône (`icon`).
- **Pas d'icône devant une ligne** : la bande a la sienne. Il n'y a là qu'une image (une pochette, une vignette), un avatar, ou le signe d'un avis
  (`Sign`).
- **`label` et `help` ne changent jamais.** Ce qui dépend de la valeur ou de l'état est une note sous le contrôle (`note`, `RowNote`).
- Une valeur sans état a la couleur de ce qui est choisi ; un état a la sienne (`Pill`), et « 0 … » est en rouge.
- **Un geste seul dans sa section, qui agit aussitôt, est un bouton sur toute sa largeur** (`ActionButton` ; le porteur, 2026-12-30). Celui qui détruit
  est une ligne de « Danger », celui qui ouvre une page une ligne de « Plus ». **Jamais des interrupteurs et des liens dans
  la même section.**

### Un réglage

- **Toujours replié sur sa ligne** (`DropRow` ; le porteur, 2026-12-29 pour un choix, 2026-12-30 pour les autres) : un choix, un interrupteur, plusieurs
  valeurs, une période, un nombre, une glissière. Son bord droit dit lequel (`kind`) : le rond d'un seul choix, l'interrupteur, la case de plusieurs, le
  calendrier, « ± », les curseurs. La flèche du bas est celle d'une ligne qui s'ouvre sur ses liens.
- **Il faut l'ouvrir pour le changer** (le porteur, 2026-12-30, sur les glissières : « C'est plus sécurisé ça évite qu'on fasse une fausse manip sans se
  rendre compte et qu'on change les données »). Ouvert, il a le fond d'une ligne ouverte.
- Jamais de valeurs côte à côte, pour deux comme pour cent ; au-delà de douze, une recherche en tête ; le même écart partout entre deux valeurs, des ronds
  ou des cases (`.gf-set`).
- Plusieurs à la fois : « valeur 1, valeur 2, +4 autres » sous le nom, et une pile de cases dessous.
- À la manette : A l'ouvre sur la valeur en service, B le replie sans rien changer ; replié, GAUCHE et DROITE passent à la voisine, sauf dans le menu
  d'une partie (`FoldedSteps`, `use-steps.js`), où changer un réglage rend la partie.

### Un formulaire

- **Ce qui a un état prédéfini s'enregistre au changement** (un interrupteur, un choix, une glissière), après un décompte de deux secondes au bas de
  l'écran, un seul pour toute la page, qu'« Annuler » arrête (`SaveSection`, `use-auto-save.js`, `save-countdown.jsx`) ; un toast dit la suite.
  `immediate` pour une préférence de l'appareil : elle se voit tout de suite. **Le bouton est pour ce qui se tape, se crée ou se lance.**
- **Un formulaire à bouton attend son bouton, interrupteurs compris** (le porteur, 2026-12-30) : un interrupteur à côté d'un champ qui se tape allume
  le bouton, il ne part pas seul.
- **Ce qui s'enregistre seul a un éclair après son nom** (`AutoMark`) : `SaveSection` le pose, `Rows auto` ailleurs. Rien de tel dans une partie, sur un
  filtre, ou sur un choix qui ne fait que montrer autre chose.
- **Un champ part avec ce qu'on sait déjà** : « https:// » au début d'une adresse (`libs/address.js`), le nom du compte d'ici chez un autre serveur.
- Les champs d'un formulaire tiennent dans une seule section ; le bouton a la sienne, après eux, sans titre ni description (`ButtonSection`) : son état,
  puis le bouton. **La réponse prend la place de l'état**, avec son icône et sa couleur (`useFormReply`).
- Un seul formulaire à bouton par page ; une liste n'a pas de champ pour y ajouter une entrée, l'ajout a sa page.
- Un champ : son nom au-dessus, son aide dessous, ou à sa place ce qui y est faux, en rouge.
- **Un code a des cases**, qu'on l'écrive ou qu'on le lise. Seul sur son écran, son dernier chiffre l'envoie.
- Deux boutons sont côte à côte, jamais l'un sur l'autre. Un bouton porte un texte OU une icône.

### Une question

- **Toujours la feuille du bas** (le porteur, 2026-12-29), son fond d'un bord à l'autre, son contenu à 1200 points au plus : jamais une fenêtre au milieu,
  jamais un panneau sur le côté. Le geste sans danger est à gauche et reçoit la lumière.

### Des images

- **Ce qui a une image défile, ce qui se compare est un tableau, ce qui se cherche est une liste.**
- Une carte est une image, et ce qu'elle est se lit dessus. Une sauvegarde dit le temps de jeu qu'on avait, puis sa date.
- Un long bouton de chaque côté de la file ; pas de repère de page.

### À la manette

- Tout ce qui s'atteint porte `data-nav` et `data-key` ; le clavier, la manette et la télécommande passent par `libs/input.js` : une page n'écoute pas les
  touches elle-même.
- **La lumière inverse ce qu'elle éclaire** (`#859`) : fond clair, texte sombre ; rien ne change de taille.
- Une zone (`data-nav-zone`) se quitte par ses bords ; une feuille ou un choix déplié (`data-nav-layer`) garde la lumière jusqu'à B ; une file
  (`data-slides`) défile avec elle.
- `tools/recette/pages.js` vérifie que la croix atteint chaque commande de chaque page.

### Ce qu'un joueur choisit

Mon compte › Préférences › Apparence (`account/Appearance.jsx`) : la pente, la police, les couleurs, l'espacement, le dessin des titres et des boutons, ce que
disent les bandes fermées, et « Grands titres » à la place des bandes, dans les réglages seulement. C'est gardé avec le compte.

**Une brique lit les variables d'`appearance.css`** (`--tone`, `--row`, `--between`, `--fine`…), jamais une couleur, une taille ou une pente à elle : c'est ce qui
fait qu'un choix vaut partout.
