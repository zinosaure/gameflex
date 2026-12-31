# Le moteur des ports

Le paquet `cores/ports/AstroHybrid-Linux-X64-<version>.zip` que déballe l'image `streamex-ports-astrohybrid`. C'est le
chemin d'[AstroHybrid](https://github.com/jedijak14/AstroHybrid), porté sous Linux et posé sur notre Kyty :

- **AnyPS5** relie le code d'un jeu PS5 (déjà en x86-64) en programme Linux et fournit ses bibliothèques système ;
- **la couche graphique de notre Kyty** (KytyPS5 officiel et les correctifs de `tools/kyty/`) rend l'image :
  `kyty_gpu.so`, et trois bibliothèques presque vides qui prennent la place de `libSceAgc.prx`, `libSceAgcDriver.prx` et
  `libSceVideoOut.prx`.

Le paquet ne contient rien d'un jeu : chaque jeu se construit chez le joueur, depuis sa copie, à sa première partie.

Depuis la version 0.2.0 (2026-11-29, journal 898), la couche graphique est celle de notre Kyty, et non plus celle de la
fourche U59 de Jetsku, qu'avait choisie AstroHybrid. Sur U59, *FF XVI* s'arrêtait après deux images. Sur notre Kyty, il
joue ses menus et son ouverture, et *Astro Bot* atteint son écran-titre à 60 images/s
([rapport](../../../../../../../docs/reports/2026-11-29-ff16-recompilation/README.md)).

## Reconstruire le paquet

```sh
OUT=<dossier> src/microservices/runtimes/streamex/consoles/ports-astrohybrid/engine/build.sh <version>
```

La recette clone les sources publiques, applique les correctifs puis construit, dans des conteneurs jetables :
- AnyPS5, à la version éprouvée par AstroHybrid, avec ses correctifs puis les nôtres ;
- notre Kyty : le dépôt officiel au commit de `tools/kyty/build.sh`, ses correctifs, puis ceux de la couche graphique.

AnyPS5 se construit avec GCC, Kyty avec Clang, tous deux sous Debian trixie ; la recette assemble ensuite le paquet.
Les sources et les constructions vivent dans des volumes Docker (`port-src`, `port-anyps5-build`, `port-kyty-build`) :
plusieurs Go, jamais dans un dossier en mémoire vive. Les sources d'AnyPS5 et celles de Kyty ont chacune leur marque :
changer l'une ne reconstruit pas l'autre. La première fois : une quarantaine de minutes, ~16 Go de mémoire.

| Fichier | Rôle |
|---|---|
| `build.sh` | la recette |
| `Dockerfile.anyps5`, `Dockerfile.kyty` | les images de construction |
| `anyps5/*.patch` | nos correctifs d'AnyPS5, après les 27 d'AstroHybrid |
| `kyty-gameflex/*.patch` | la couche graphique sur notre Kyty, après `tools/kyty/patches` |
| `gen-kyty-gpu-nids.py` | la table du pont : toutes les fonctions graphiques de Kyty, et les fonctions du noyau qu'AnyPS5 lui renvoie |
| `gen-linux-exports.py` | les exportations de `kyty_gpu.so` (l'API que le pont définit, et les NID), et les trois bibliothèques de remplacement |
| `link-kyty-gpu.py` | la liaison de `kyty_gpu.so` depuis la construction de Kyty |
| `kyty-gpu-unresolved.txt` | les fonctions graphiques qu'un jeu porté importe, que Kyty ne réalise pas : le pont les lie à 0, comme Kyty seul |
| `link-agc-fallback.py` | `libSceAgcFallback.prx` : la `libSceAgc` d'AnyPS5 sous un autre nom, en repli derrière Kyty (ses constructeurs de paquets de commandes) |

Les correctifs de `kyty-gameflex/` se travaillent dans une branche `hybrid` posée sur la branche `gameflex` de notre Kyty,
puis s'exportent (`git format-patch gameflex..hybrid`).

## Ce que font nos correctifs

| Côté | Correctif |
|---|---|
| AnyPS5 | `libkernel` charge `kyty_gpu.so` par `dlopen` (AstroHybrid ne le fait que sous Windows) |
| AnyPS5 | une lecture du noyau vers une page que Kyty protège passe par un tampon |
| AnyPS5 | en mode hybride, toute la mémoire directe va à Kyty : taille libre, libération vérifiée, projections par lots, protection par type, statistiques des tables de pages. *FF XVI* dimensionnait sa mémoire sur la réponse d'AnyPS5, puis Kyty la lui refusait |
| AnyPS5 | en mode hybride, l'AMM (le gestionnaire de mémoire asynchrone) réserve sa plage, projette, libère et protège par Kyty, et les réservations du jeu vont à Kyty : Kyty ne projette à adresse fixe que dans une plage qu'il a réservée. Sa plage de 288 Gio tient dans la fenêtre du pont si `KYTY_GPU_GUEST_GIB` vaut 384 |
| AnyPS5 | `AudioOut2` : une poussée sans tranche avancée ne valide rien et rend la main dès qu'il y a de la place, comme sur la console (et dans le `libAudio2` de Kyty), au lieu d'attendre qu'un autre appel en rende une. *FF XVI* pousse plus souvent qu'il n'avance, depuis le fil qui avance : son son se figeait après 23 ms |
| AnyPS5 | en mode hybride, l'AMM suit les règles de l'AMM de notre Kyty, écrites pour *FF XVI* : un retrait s'applique tard (`KYTY_AMM_UNMAP_DELAY`, 900 s par défaut, plus tôt et du plus ancien quand la réserve de l'AMM manque de pages) ; ses pages quittent les registres tout de suite mais restent projetées, avec leur mémoire, jusque-là. Un retrait emporte les projections qu'il contient entièrement, et une projection qu'il ne fait qu'entamer garde ses pages. Une nouvelle projection garde les pages déjà projetées dans sa plage, contenu compris (la page qu'elle partage avec sa voisine, ou une page qu'un retrait tardif tient encore), et ne projette que les trous. Avec des retraits immédiats, *FF XVI* s'arrêtait à son premier combat (« attempted to access invalid address ») |
| AnyPS5 | l'hôte : un événement GPU porte la donnée que Kyty y met (`(contexte << 16) \| identifiant`, ses répétitions comptées dans `fflags`), lue par les fonctions de Kyty ; l'événement vblank s'ajoute au flip. Les jeux Unreal lisaient un compteur en guise de type d'événement |
| AnyPS5 | le relieur : la fonction qui lance le `module_start` d'un module du jeu pose un cadre racine `{0, 0}`, comme le point d'entrée. `ld.so` l'appelait avec son propre `rbp`, et la remontée de pile d'Unreal (*FF VII Rebirth*) lisait au travers |
| Kyty | les 14 correctifs d'AstroHybrid qui s'appliquent à notre Kyty : le pont, le démarrage tardif, le relais de la manette |
| Kyty | le pont : une fonction que Kyty ne réalise pas et qu'un jeu importe (`kyty-gpu-unresolved.txt`) rend 0 et note son premier appel, comme le stub d'import de `kyty_emulator` ; le vblank passe par l'hôte comme le flip. La remplaçante `libSceAgc.prx` charge `libSceAgcFallback.prx` après `kyty_gpu.so` : une fonction de `libSceAgc` que Kyty n'a pas va aux constructeurs d'AnyPS5 (les modules du moteur Unreal en appellent une vingtaine) |
| Kyty | le pont sous Linux : `dlopen`, convention d'appel System V, module fautif par `dladdr`, le gestionnaire de fautes « premier » par `sigaction`, les plages cédées par l'hôte adoptées ; `sceVideoOutDeleteFlipEvent` passe par le pont, comme son pendant d'ajout |
| Kyty | ce que le pont fait **à la place du lanceur de Kyty**, puisque c'est AnyPS5 qui charge le jeu : lire le `param.json` du jeu avant de dimensionner sa mémoire (sans lui, *Astro Bot* manquait de mémoire directe) ; terminer à zéro une lecture fautive du parcours SRT compilé (sinon, un pointeur nul au premier `DispatchIndirect`) ; prendre les réglages d'environnement de `kyty_emulator` (`Config::ApplyEnvironment`) ; nommer le code du jeu pour le chien de garde par `dladdr` (son rapport construisait le chargeur de Kyty hors du fil principal) |

## Ce que le lancement fournit

- **Les réglages de KytyPS5 et la fiche du jeu**, que le kernel passe à une partie Ports comme à une partie PS5
  (`emulator_params.go`), et que streamex pose dans l'environnement. Parmi eux, la **mémoire unique**
  (`KYTY_UNIFIED_MEMORY=1`), avec le périphérique `/dev/dma_heap/system` que le kernel donne aux parties que Kyty rend.
  Sans elle, *FF XVI* attendait 2 s par image le drapeau qu'un de ses shaders écrit.
- **Le correctif de code de la fiche** (`KYTY_GAME_PATCH`, le `gamePatch` de `patches/ps5/<jeu>/settings.json`), que
  `run-astrohybrid.sh` applique au programme relié par leur adresse (`apply-gamepatch.py`). L'image du jeu y commence au
  premier segment chargé (`0x400000`). Sans lui, *Astro Bot* s'arrête au bout de deux minutes, comme lancé par Kyty seul.
- **Le magasin de shaders de la console du jeu** : le dossier `shaders` de la PS5 du compte, monté en `/opt/shaders`
  (`portShadersMount`). Le lanceur fait de `<jeu>.shaders` un lien vers lui : le magasin de Kyty ne dépend que des
  sources du recompilateur et des pipelines (`KYTY_SHADER_STORE_STAMP`), que la couche graphique ne touche pas, et Kyty
  l'écrit en place. Une partie PS5 et une partie Ports du même jeu se servent l'une l'autre. Le cache Vulkan
  (`<jeu>.bin`) reste dans le dossier du port : il dépend du pilote, et l'image PS5 a son RADV corrigé.
- **Le plafond mémoire de la PS5** (20 Go) : Kyty y tient les 12,5 Go du jeu, comme dans une partie PS5.

## Ce que couvre la table du pont

AstroHybrid tirait sa table des seuls imports d'*Astro Bot* : 101 fonctions. Un autre jeu s'arrêtait au chargement sur
la première fonction qu'*Astro Bot* n'appelle pas, même quand Kyty la réalise. La table complète en compte 214 : toutes
les fonctions graphiques de Kyty, plus les fonctions du noyau qu'AnyPS5 lui renvoie.

Restent hors de la table, et le jeu qui les importe s'arrête au chargement :
- les fonctions qui manipulent une file d'événements du noyau ou un de ses événements, sans fonction du pont
  (`sceVideoOutAddVblankEvent`, `sceVideoOutGetEventId`…) : ces objets sont ceux d'AnyPS5 ;
- les fonctions que Kyty ne réalise pas. Lancé par Kyty seul, un jeu les reçoit sous forme de fonctions qui renvoient
  0 ; relié par AnyPS5, il refuse de démarrer.

`tools/port/gameflex_port.py coverage` les nomme avant tout essai, avec leur bibliothèque, à partir du jeu relié.
