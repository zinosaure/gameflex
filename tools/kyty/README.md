# KytyPS5 construit par GameFlex

**Le dépôt officiel plus nos patchs** : [`KytyPS5/KytyPS5`](https://github.com/KytyPS5/KytyPS5) au commit de
base (`BASE` dans `build.sh` : `61db2f8`, le `main` du 2026-11-26, soit `KytyPS5-2026-11-26-b3d8c04` plus un commit ;
rebasé le 2026-11-28 depuis `a0b083c`, voir « Le rebasage du 2026-11-28 » plus bas ; avant, le 2026-11-23 depuis
`91c5820`, chantier 78 : [rapport](../../docs/reports/2026-11-23-kyty-rebasage/README.md)). Le téléphone garde
`a0b083c` (`BASE_PHONE`) tant que sa branche n'est pas rebasée. Plus nos
patchs : `patches/` pour le serveur (un patch par commit, décrits ci-dessous par leur numéro ou leur titre),
`patches-phone/gameflex-phone.patch` pour le téléphone (un seul patch : sa branche reçoit celle du serveur par fusion,
une série ne s'y rejoue pas). `tools/kyty/build.sh` clone le dépôt officiel à ce commit et applique les patchs.

**Plus de fourche depuis le 2026-11-18** (chantier 63 ; le porteur : « on travaille que par des patchs […] Ce que je
ne veux pas c'est d'avoir des repos avec le code source des émulateurs »). Les patchs ont été tirés de l'ancienne
fourche `zinosaure/KytyPS5`, supprimée de GitHub le 2026-11-18 (`gameflex` à `4e516772`, `gameflex-phone-2` à `54976526`) : appliqués à `91c5820`, ils
redonnent leurs arbres, fichier pour fichier. Le code se change dans un clone de travail local du dépôt officiel
(`~/Github/KytyPS5`, branches `gameflex` et `gameflex-phone-2`, jamais poussées), puis les patchs se réexportent
(`tools/emulator-patches.sh export kyty`). Le lot 2 de l'amont (12 commits, pas encore construit) attend dans ce clone,
branche `lot2-2026-11-17`.

**Plus de fichiers de patch depuis le 2026-11-09, et pas de pull request vers l'éditeur** (le porteur, le 9 : « on ne va pas faire de pull requests vers KytyPS5 » — la fourche est notre code, publié parce qu'il est GPL) (le porteur, le 8 au soir : « il faut arrêter avec ça ! il faut du
vrai changement de code »). Ce fond tient toujours : le code se lit, se corrige et se refait dans le clone de
travail comme n'importe quel code ; changer Kyty, c'est un commit sur la branche, puis l'export des patchs — et son
entrée ici, avec sa mesure. Seule la livraison est en patchs (2026-11-18).

**0001 — une option de compilation** : `KYTY_COMPACT_ADDRESS_SPACE`. Elle range tout l'espace
d'adresses du jeu sous 512 Gio — la plage du jeu jusqu'à 256 Gio, la région étendue (128 Gio) juste
après au lieu de 512 Gio posés à 8 Tio, le point de pliage du GPU égal à la base étendue — pour
qu'il tienne dans les 39 bits d'un téléphone (chantier 17, `#367`). Chez Kyty ces valeurs servent
dans des contextes `constexpr` : c'est une option de compilation, pas un réglage. Le serveur peut
prendre cette construction : *Richman 11* y joue à l'identique.

**Depuis le 2026-11-05, elle tient aussi les gros jeux Unreal** (`#524`, journal 440). Leur couche PS5
réserve 512 Gio d'un seul tenant, mais n'en emploie que le bas (133 Gio pour *KH3*) et trois projections
de 32 Mio à `0x8fc0000000`, ses images d'affichage, au-delà des 39 bits d'un téléphone. La réservation
est donc plafonnée à 176 Gio sans le dire au jeu, et ces adresses repliées sur la fin de l'espace du jeu
(`CompactFoldedAddress` : `0x8fc0000000` devient `0x3fc0000000`) : à la projection, et là où le GPU les
reçoit (sortie vidéo, cibles de rendu et de profondeur, textures). Le jeu Unreal 5 met ces images à zéro
au processeur, un `memset` à l'adresse d'origine : la faute est rattrapée, les registres qui nomment
cette plage sont réécrits et l'instruction reprend (`FoldCompactAddresses`). L'option coupe aussi la
mémoire unique : le tas système prend 12 Gio de pages physiques d'un coup, Android tuerait l'application.

**0002 — l'extension barycentrique optionnelle** (`#373`). Kyty exigeait
`VK_KHR_fragment_shader_barycentric` : son recompilateur lit chaque paramètre interpolé d'un
pixel shader comme trois entrées *per-vertex* qu'il mélange lui-même avec `gl_BaryCoordKHR`. Turnip
(Mesa 26.1.6 comme `main`) n'a pas cette extension — l'Adreno 830 du S25 était refusé au choix du
périphérique. Avec le patch, l'extension est demandée si elle existe ; sinon chaque paramètre
devient une entrée interpolée par le matériel (le chemin que Kyty réservait déjà aux paramètres
*flat*, et celui de shadPS4 pour tout), et les VGPR I/J du shader lisent zéro — `v_interp_p2` ne
s'en sert pas. L'arrivée est automatique (`GraphicContext::fragment_shader_barycentric_enabled`
→ `ShaderRecompiler::SetFragmentBarycentricSupported`) ; `KYTY_NO_FRAGMENT_BARYCENTRIC=1` dans
l'environnement force ce chemin sur un GPU qui a l'extension, pour l'éprouver sur x86_64 (le banc,
avec `FORCE_NO_BARYCENTRIC=1`). Ce que ça perd : les shaders qui calculent leurs propres I/J
(interpolation personnalisée) — ils lisent l'interpolation du matériel à la place. Depuis
`KytyPS5-2026-10-22` (`890393f`), Kyty démarre seul sans l'extension, mais un shader qui en a
besoin échoue toujours : le patch ne garde que le chemin du recompilateur, la variable
`KYTY_NO_FRAGMENT_BARYCENTRIC` et la ligne de la console.

**0003 — les lignes du chargeur sur la console** (`#373`). Kyty tait ses lignes LOGF par défaut,
et le journal de l'application ne reprend que la console : sur le téléphone, on ne voyait pas quels
modules un jeu charge. `Loading: <module>` passe donc sur la console, et surtout le refus de la
libc du jeu : Kyty ne charge `sce_module/libc.prx` que si `IsFileExisting` répond oui (un
`stat()`), et l'écartait **sans rien dire** — ses imports deviennent alors des bouchons, et le
premier appel plante loin de la cause. La ligne `libc.prx not loaded: <chemin> is not a file
(errno …)` dit le chemin résolu et l'erreur.

**0004 — les choix GPU et la pile d'un planificateur utilisé trop tôt** (`#373`). Une ligne
`Vulkan device paths: mesh_shader=… subgroup=défaut/min/max wave64=… shared_int64_atomics=…
depth_feedback=… provoking_vertex_last=…` : les chemins que Kyty prend sur ce GPU (au banc,
RADV : `true 64/32/64 true true true true`). Et quand `CommandScheduler::CheckActive` échoue —
le planificateur servi avant son premier `Begin` —, les adresses de retour de la pile
(`_Unwind_Backtrace`), à retrouver par `addr2line -f -C -e kyty_emulator <adresse − base>` ; la
base sous Box64 est `BOX64_LOAD_ADDR` (`0x6800000000`).

**0005 — un défaut « lecture » sur une page lisible est une écriture** (`#373`). Kyty suit la
mémoire du GPU par défauts de page (`RenderContext::HandleFault`) : une écriture invalide ses
caches, une lecture relit le GPU. Une page n'est illisible que si un *read watcher* l'a rendue
inaccessible ; ailleurs elle reste lisible, et seule une écriture peut y faire défaut. Sous Box64,
le type d'accès est reconstruit — et une écriture rapportée en lecture partait relire le GPU,
créait un tampon avant toute commande et arrêtait Kyty. `PageManager::IsReadWatched` le dit ;
les huit premiers défauts sont tracés (`GPU page fault at … reported …, handled as …`). Au banc
(x86) : uniquement des écritures, sur trois pages qui reviennent.

**0006 — le suivi GPU garde le droit d'exécution** (`#373`). Le gestionnaire de pages protège en
`Mode::Read` puis rend en `Mode::ReadWrite` : `PROT_READ`, puis `PROT_READ|PROT_WRITE` — le droit
d'exécution disparaissait de toute page suivie. Une page où du code du jeu côtoie des données du
GPU devenait non exécutable ; Box64, qui vérifie la protection avant de traduire du x86, s'arrêtait
dessus (S25 : `GPU page fault at 0x901f9c000: reported execute`). `ProtectTransient` (son seul
appelant est le gestionnaire de pages) garde l'exécution — `ExecuteRead`, `ExecuteReadWrite` —,
seule une page inaccessible le reste. Et un défaut d'exécution sur une page lisible n'est plus
relu comme une lecture : il n'est pas du suivi, Kyty le laisse à ses autres gestionnaires. La
trace dit aussi les compteurs de la page (`read watchers`, `write watchers`).

*(0007 est retiré au rebasage du 2026-11-28 : l'éditeur lit ces enregistrements par sa table affine.)* **0007 — les lectures formatées d'un tampon choisi par le GPU, de toute largeur** (`#431`,
2026-10-24). *Final Fantasy VII Rebirth* (PPSA08668) s'arrêtait à 38 s, avant sa première image :
« shader resource tracking: … buffer descriptor is not a valid runtime value; GPU-selected access
requires a scalar, raw 8/16-bit, raw DWORD x1/x2/x3/x4, or formatted X load ». L'instruction est
`BUFFER_LOAD_FORMAT_D16_XY` (MUBUF `0x81`, à `pc 0x37c` — celle que l'issue
[#1796](https://github.com/KytyPS5/KytyPS5/issues/1796) avait vue avant que Kyty sache la
décoder), et son descripteur se calcule dans le shader. Par ce chemin (`IndirectBuffer`, l'accès
par adresse), Kyty ne savait lire qu'**une** composante formatée de 32 bits
(`LoadIndirectFormattedX`) ; un descripteur fixe, lui, lit toutes les largeurs
(`LoadFormattedPrepared`). Le patch :
- accepte les lectures formatées X, XY, XYZ, XYZW et leurs variantes D16
  (`MemoryInfo::SupportsIndirectBufferLoad`) ;
- convertit chaque composante que son `DST_SEL` choisit (mot 3 du descripteur, trois bits par
  composante), par la fonction de conversion que Kyty avait déjà pour X ;
- pour D16, range deux composantes par mot comme `LoadFormattedPrepared` : demi-flottants pour un
  format flottant ou normalisé, entiers bornés sinon. Le format n'étant connu qu'à l'exécution,
  une fonction de plus (`indirect_buffer_format_integer`) dit s'il est entier.

Une lecture X de 32 bits suit exactement l'ancien calcul. Vérifié sur le serveur (Kyty de
l'éditeur + ce seul patch, sans `KYTY_COMPACT_ADDRESS_SPACE`) : *FF7 Rebirth* atteint son écran
titre en une minute, puis le menu principal et « Nouvelle partie » — les couleurs fausses, comme
*FF7 Remake* (textures BC6H).

*(0008 est retiré au rebasage du 2026-11-23 : l'éditeur a deux compteurs de 8 bits, [rapport](../../docs/reports/2026-11-23-kyty-rebasage/README.md).)* **0008 à 0012 — ce qu'il manquait ensuite à *FF7 Rebirth*** (2026-10-24, joué par le porteur
sur la dev, un arrêt de Kyty à chaque fois, un patch à chaque fois) :
- **0008, le compteur des « observateurs d'écriture » d'une page sur 15 bits** au lieu de 7
  (`pageManager.cpp`) : passé le menu, une page de 4 Kio portait plus de 127 tampons du GPU —
  « PageManager fatal: write-watcher overflow », sortie 66. L'état d'une page passe d'un à deux
  octets. Le diagnostic de 0006 (`WatcherCounts`) range désormais les deux compteurs sur 16 bits.
- **0009, des pools de descripteurs à la taille des ensembles** (`descriptorHeap.cpp`,
  `shaders.cpp`) : un pool neuf qui ne pouvait pas tenir un seul ensemble arrêtait Kyty
  (`descriptorHeap.cpp:57`). La création d'un ensemble trop grand pour être poussé note son besoin
  par type (`RequireDescriptorPoolSize`), les pools suivants le couvrent, et la console le dit
  (« Descriptor pools grow: … »). Pas revu à l'essai suivant : non confirmé.
- **0010, DCC en blocs indépendants de 64 et de 128 octets à la fois** (`pm4Handlers.cpp`) : un
  réglage valide sur RDNA2, traité en « Not implemented ». Kyty ne garde la valeur que pour son
  vidage de débogage ; 64 octets, la contrainte la plus stricte.
- **0011, CMASK et DCC alignés différemment** (`pm4Handlers.cpp`), et trois drapeaux voisins
  (indices VRS dans CMASK, combinateur DCC désactivé, clés d'effacement DCC) dans la vérification
  des cibles (`debug.cpp`) : Kyty dessine sans ces métadonnées ; une ligne au journal au lieu d'un
  arrêt.
- **0012, une cible de format COLOR_INVALID est éteinte** (`renderDraw.cpp`) : le bloc couleur
  ignore ce que le shader y écrit ; Kyty voulait la dessiner (« unsupported render-target format
  combination: layout=0 »).

**Où *FF7 Rebirth* s'arrêtait le 2026-10-24** : à la première scène, « unknown PS5 render-target
tile mode: 0x0000000c ». La conclusion d'alors — « le jeu emploie un huitième agencement » — était
fausse : la valeur change d'un essai à l'autre au même endroit (`0x0c`, `0x0a`, `0x1e`, `0x1c`,
`0x13`), et aucune n'est celle d'une vraie cible. Voir 0018, et la suite plus bas.

*(0013 est retiré au rebasage du 2026-11-23 : le décodeur de l'éditeur choisit d'après l'image décodée.)* **0013 — les vidéos d'un décodeur ouvert en 10 bits sortent en P010** (`#431`, 2026-10-24 ;
`videoDec2Decoder.cpp/.h`, `libVideoDec2.cpp`, `libVdecsw.cpp`). La vidéo d'ouverture de
*FF7 Remake* restait « en deux et verte ». Le jeu ouvre le décodeur VP9 (`Videodec2`) en
**profil 2** (10 bits), puis recopie chaque image dans ses propres textures (luminance R16,
chrominance R16G16) comme du **P010** : 16 bits par échantillon, des lignes de deux fois le pas
en octets, la chrominance entrelacée juste après la luminance (`pas en octets × hauteur`). Kyty
rendait toujours du NV12 8 bits : le jeu lisait la moitié de chaque image par ligne, et sa
chrominance dans une zone jamais écrite — des zéros, donc du vert. Mesuré en remplissant le reste du
tampon de pages numérotées : la ligne r de la chrominance du jeu venait de la page 1080 + r.
Avec le patch, un décodeur VP9 de profil 2 ou 3, ou HEVC Main 10 (`HighBitDepthProfile`), rend du
P010 (FFmpeg convertit, même un flux 8 bits — celui de *FF7 Remake* l'est), et
`frame_pitch_in_bytes` dit le double du pas. Les autres profils gardent le NV12. Vérifié sur la
dev : la vidéo d'ouverture en couleurs, plein écran.

**0014 — le découpeur GPU choisit ses constantes par des branches** (`#431`, 2026-10-24 ;
`gpu_tiler_standard64_3d.inc`, `gpu_tiler_prt.comp`, `gpu_tiler_prt_3d.comp`). Le menu et tout
*FF7 Remake* sortaient en aplats sarcelle cernés d'orange. Une capture RenderDoc (`--rd`) l'a
situé dans la dernière passe, et dans ses tables de couleurs 3D (32×32×32, R16G16B16A16,
« standard 64 Ko ») : leurs colonnes 16 à 31 recopiaient les colonnes 0 à 15. La même table, lue
dans la mémoire du jeu et redécoupée selon addrlib (Mesa), est propre ; texel par texel, Kyty
mettait le bit 3 de x au bit 15 de l'adresse, là où AMD met le bit 4. La source de Kyty est
juste ; c'est sa compilation : `ELEMENT_BYTES == 8 ? uvec4(3, 3, 3, 4) : … uvec4(2, 3, 3, 3)`
sur une constante de spécialisation devient un `OpSpecConstantOp Select` de vecteurs à condition
scalaire, et Mesa 26.1 ne l'applique qu'à la première composante — les trois autres prennent le
dernier cas. Touché : toute texture 3D « standard 64 Ko » de 1, 2, 4 ou 8 octets par texel (pas
16 : le BC6H était donc juste), et les deux découpeurs PRT. Le patch écrit ces choix en `if`
(plus aucun `Select` de vecteurs dans le SPIR-V). Vérifié sur la dev : le menu dans ses vraies
couleurs (l'épée bleutée, la lumière blanche au-dessus).

**0015 — les requêtes d'occlusion se demandent aussi par l'environnement** (`#445`,
2026-10-24 ; `main.cpp`). Depuis `KytyPS5-2026-10-23-6aaa533`, Kyty sait compter sur le GPU ce que
le jeu demande des objets cachés (`--occlusion-queries`) ; sans l'option, tout compte comme
visible. *FF7 Remake* en jeu (aux portillons, mode « Résolution ») : **13,5 i/s au lieu de 10**,
un tiers des appels de dessin (330 par image au lieu de ~1 070) ; rien au menu, qui ne cache rien.
La fiche des paramètres de GameFlex ne passe que des variables d'environnement : le patch fait
valoir `KYTY_OCCLUSION_QUERIES=1` (`0` l'éteint) comme l'option, que la fiche règle par
l'interrupteur « Occlusion queries » (allumé par défaut, `shipped/ps5/kyty.json`).

**Le passage à `6aaa533`** (2026-10-24) : 0001 et 0003 à 0014 s'appliquent tels quels ; **0002**
est rebasé — l'éditeur a ajouté des champs à `GraphicContext` (requêtes d'occlusion) et un
paramètre au constructeur de `PipelineCache`, ce qui déplaçait trois contextes. `build.sh` reclone
désormais un arbre qui n'est pas à la version demandée (`.gameflex-tag`) : le clone est superficiel
et ne peut pas changer d'étiquette.

**Notre construction du téléphone ne passe pas ce jeu au serveur** : avec 0001 à 0007 et
`KYTY_COMPACT_ADDRESS_SPACE`, Kyty s'arrête avant, au chargement de la libc du jeu
(`sce_module/libc.prx`, « Unhandled host exception … address=0xffffffffffffe908 »,
`runtimeLinker.cpp:716`). **Isolé le 2026-10-28 : c'est 0001, l'espace compact** — pour
*Kingdom Hearts III + Re Mind* et *Clair Obscur* au moins, qui s'arrêtent au même endroit. Les jeux
Unreal PS5 réservent 512 Gio d'un seul tenant (`sceKernelReserveVirtualRange`, `len =
0x8000000000` à partir de 64 Gio), plus que les 256 Gio du jeu en espace compact. Kyty refuse
(`0x8002000c`), et le jeu s'arrête sur son erreur fatale. Le même arbre, 0005 et 0006 compris, mais
compilé sans l'espace compact, amène ces deux jeux à leur premier écran
([rapport](../../docs/reports/2026-10-28-unreal-ps5-telephone/README.md), `#524`). *FF7 Rebirth*
s'arrête à la même adresse que *Clair Obscur* : très probablement la même cause, non vérifiée.
Le serveur prend donc sa propre construction, `build.sh --server` : l'éditeur et les
patchs 0007 et suivants, sans l'espace compact, dans `/src-server` du même conteneur. C'est elle qui
est dans `cores/ps5/` de la dev et de la release depuis le 2026-10-24.

**0013 révisé** (2026-10-24, la revue de [KytyPS5#1877](https://github.com/KytyPS5/KytyPS5/pull/1877),
où il est proposé) : `QueryDecoderMemoryInfo` annonce la taille d'image du P010 (elle restait à
16 Mio, trop peu en 4K 10 bits), et Vdecsw, qui ne décode que de l'AVC, n'est plus touché. Le
patch est identique à la PR. Les binaires de `cores/ps5/` et le paquet du téléphone portent encore
la version d'avant : rien ne change pour *FF7 Remake* (2048×1088), ils la prendront à la prochaine
livraison.

**0016 — le cache de shaders, par l'environnement et marqué de la révision de Kyty** (`#487`,
2026-10-26 ; `main.cpp`, `pipelineSerialization.cpp`). Depuis `KytyPS5-2026-10-24`, Kyty peut
garder les shaders et les pipelines d'un jeu (`_PipelineCache/<jeu>.shaders`) et les recompiler au
démarrage, avant la première image (`--shader-cache`) ; son lanceur l'allume par défaut, la ligne
de commande non. Le patch fait valoir `KYTY_SHADER_CACHE=1` (`0` l'éteint) comme l'option ; la
fiche de GameFlex a l'interrupteur « Shader cache », allumé, et le lanceur le pose quand aucun
paramètre n'en décide (`kytyAuto`). Kyty reconnaît son cache à la date de son exécutable
(`/proc/self/exe`) : sous Box64, c'est Box64, dont la date ne bouge pas quand Kyty change — un cache
écrit par un autre Kyty serait relu. Le patch ajoute à l'en-tête la révision de Kyty
(`KYTY_GIT_REVISION`). Côté serveur, `unpack-emulator.sh` recopie désormais notre construction avec
sa date (`cp -p`) : recopiée à neuf à chaque partie, elle jetait le cache. Vérifié sur la dev :
*FF7 Remake*, la première partie écrit 0,8 Mo, la seconde relit 87 programmes, 91 modules et 65
pipelines en 11 ms.

**0017 — un jeu qui sort de lui-même ne fait plus planter Kyty** (`#522`, 2026-10-28 ;
`libC.cpp`, `libKernel.cpp`). Le `exit()` du jeu appelait le `::exit()` de l'hôte, qui détruit les
objets statiques alors que les fils du jeu et la boucle de la fenêtre tournent encore. Le fil de
l'image lisait alors `Config::GetVblankFrequency()` sur un `g_config` détruit, et une sortie propre
finissait en « Unhandled host exception », exit 65. C'était le cas de *FF XVI* (`return from main
= 0`) et de *Tekken 8* au serveur ([rapport](../../docs/reports/2026-10-27-ps5-serveur/README.md)).
Le patch sort comme Kyty le fait déjà quand on ferme sa fenêtre (`Emulator::Execute`) : par
`std::quick_exit`, après avoir vidé la console, pour que les lignes qui disent pourquoi le jeu est
parti ne se perdent pas. Le code de sortie est celui du jeu, et GameFlex dit « le jeu s'est arrêté
de lui-même » (`#504`).

**0018 — seules les cibles que le dessin écrit sont vérifiées, et un dessin « mesh » de plus de
65 535 groupes part en plusieurs lancements** (2026-10-30, *FF7 Rebirth* à sa première scène ;
`debug.cpp`, `ShaderIR.h`, `Translate.cpp`, `renderDraw.cpp`). Trois arrêts de Kyty, trouvés au
banc en pilotant le jeu au clavier (écran-titre, « Nouvelle partie », jusqu'à la scène) :
- **La vérification des cibles regardait un emplacement que le dessin n'écrit pas.** Avant chaque
  dessin, `hw_check` vérifie « la première cible liée » : masque et adresse, sans le format. Une
  cible COLOR_INVALID (que 0012 éteint déjà pour le dessin) passait donc, et sans cible du tout
  (une passe de profondeur seule), Kyty vérifiait quand même l'emplacement 0 et ce qu'une passe
  précédente y avait laissé. *FF7 Rebirth* lie une cible COLOR_INVALID à `0x1000` dont les autres
  champs ne veulent rien dire (agencement `0x1c`). Une cible n'est plus liée sans format, et rien
  n'est vérifié sans cible liée ; une ligne au journal le dit, une fois.
- **Un dessin « mesh » de 89 198 à 135 747 groupes** : « mesh draw exceeds host workgroup limits:
  135747x1 ». Vulkan ne garantit que 65 535 groupes par axe, et RADV n'en donne pas plus en X.
  Le dessin part en lancements de 65 535 groupes au plus ; chacun pousse son premier groupe dans
  un sixième mot des paramètres du dessin (`MeshFirstGroupDword`), que le shader ajoute à son
  `WorkGroupID.x`. Pas de groupe de remplissage : le mode « fast launch » (un groupe = un
  meshlet, lu par son numéro) marche aussi. Le même arrêt est ouvert chez l'éditeur pour *Astro
  Bot*, sur l'axe des instances ([#624](https://github.com/KytyPS5/KytyPS5/issues/624)).
- **FMASK sur une cible à un échantillon** : un FMASK n'existe que pour le multiéchantillonnage,
  et Kyty dessine sans lui de toute façon. Une ligne au journal au lieu d'un arrêt.

*FF7 Remake* avec 0018, au banc : écran-titre, « Nouvelle partie », la vidéo d'ouverture en
couleurs, puis le jeu (« Chapitre 1 », Cloud sur le train).

**Où *FF7 Rebirth* s'arrête maintenant** (2026-10-30) : toujours à sa première scène, mais pour une
raison établie. Le bloc de registres que le jeu donne pour l'emplacement 0
(`IT_SET_CONTEXT_REG_INDIRECT`, des paires registre/valeur lues dans sa mémoire, paires 42 à 57)
porte bien les numéros de registres d'une cible (`0x318` BASE, `0x31c` INFO… `0x3b8` ATTRIB3),
mais des **valeurs qui sont des flottants** : `0x3f7c1c5e` (0,985), `0xbf260775` (−0,649),
`0x3e1b1b8a` (0,1515)… — à la place de `0x10040730` pour INFO, `0x4dc6c000` pour ATTRIB3 dans les
blocs précédents. Seule BASE vaut `0x10` (`0x1000`, l'adresse de la cible éteinte). Le pixel shader
écrit bien cet emplacement (`CB_SHADER_MASK` 0xf), et Kyty s'arrête sur l'un de ces champs, un
différent selon l'ordre des dessins : agencement, dimension, format. Mesuré au banc :
- les mêmes flottants d'un essai à l'autre, à des adresses différentes : ce sont des données du
  jeu, pas un reste au hasard ;
- aucune copie du GPU (`DMA_DATA`, `COPY_DATA`, `WRITE_DATA`) n'écrit ce bloc ;
- la mémoire n'a pas changé 550 ms plus tard, les fils du jeu tournant : ce n'est pas une lecture
  trop tôt.

C'est donc le code du jeu, sur le processeur, qui écrit ces valeurs dans le bloc.

**D'où il les prend** (2026-10-30, surveillance en écriture,
[rapport](../../docs/reports/2026-10-30-ps5-rebirth-et-comparaison/README.md)) : le jeu recopie
par `memcpy` les valeurs de l'« image de registres » de l'objet cible (128 octets désignés par
`objet + 0x28`). Pour cette cible, l'image n'est pas une description de cible : ses 8 premiers
octets sont le chaînage d'une réserve de blocs libres (`0x10_e1adaa80`, le bloc voisin), et le
reste des restes d'un autre usage. `BASE = 0x10` en est la moitié haute. Le jeu emploie donc une
description **jamais remplie, ou déjà libérée**. Ce n'est pas une fonction de Kyty qui lui rend une
mauvaise structure, comme on le supposait : aucune fonction AGC ne manque, aucune allocation
n'est refusée. Reste à trouver pourquoi le jeu la laisse vide sous Kyty. La cible éteinte, le jeu
entre dans sa cinématique (l'image reste fausse) : ce n'est pas une correction, non livré.

*(0020 est retiré au passage à `91c5820` : l'éditeur a la même chose.)* **0020 — une faute sur une page écrite par le GPU rapatrie toute la plage modifiée autour d'elle**
(2026-10-30, `#610` ; `bufferCache.cpp`). Quand le jeu touche une page que le GPU a écrite, Kyty
la rapatrie, et chaque rapatriement vide le GPU (`CommandScheduler::Wait(CurrentTick())`). Il le
faisait page par page, alors que le jeu passe ensuite aux pages voisines : un anneau qu'il
remplit, un résultat qu'il lit d'un bout à l'autre. *Expedition 33* vidait ainsi le GPU 5 000 à
8 000 fois par tranche de 10 s. Le patch rapatrie d'un coup la plage modifiée contiguë qui
contient la page, dans le même tampon, à 1 Mio au plus de chaque côté. Les fautes suivantes sur
ces pages ne font plus que lever la protection. Mesuré au banc, même binaire avec et sans, deux
fois chacun, dans la cinématique d'ouverture : 960 à 1 400 attentes par tranche de 10 s au lieu
de 4 600 à 5 700, et **2,78 et 2,82 images/s au lieu de 2,32 et 2,34** (+20 %). Rien ne change
quand la plage se réduit à la page. Livré à la dev le 2026-10-30 avec 0018 ; la release et Gamebox
attendent la validation du porteur. Le numéro 0019 n'existe pas ici : c'est celui du patch de
résolution, rangé dans le
[rapport](../../docs/reports/2026-10-30-kyty-performance/README.md).

**0021 — les copies sans PlayGo ni DLC** (2026-10-31, `#523` ; `libPlayGo.cpp`,
`additionalContent.cpp`, `emulator.cpp`). Certaines copies de jeux PS5, les rétroportages
« DUPLEX » (*FF XVI* et *FF Resonance* au serveur), remplacent PlayGo, AppContent et les droits
par leurs propres bibliothèques (`fakelib/`), que Kyty ne charge pas. Elles n'ont plus de
`sce_sys/playgo-chunk.dat`, et déclarent leurs DLC dans un `dlc_emu.ini`. *FF XVI* ouvrait PlayGo,
recevait « PlayGo non pris en charge », et s'éteignait au bout d'une seconde. Deux changements :
- **sans fichier de morceaux, PlayGo répond que le jeu est entièrement installé** (1 000
  morceaux), ce que `--playgo-hack` ne faisait que sur demande. Un paquet de console en a toujours
  un : son absence veut dire une copie ;
- **les DLC déclarés dans `dlc_emu.ini` sont enregistrés** comme ceux de `--addcont` : une section
  par DLC, avec son `content_id`, son `download_status` et, s'il est `INSTALLED`, son `mount_point`
  sous `/app0`. Ceux de `--addcont` gardent la main.

*FF XVI* lit alors ses DLC (`/addcont1/… → /game/dlc300/…`). Au banc, les jeux sans fichier de
morceaux qui démarraient déjà ne changent pas : *Tekken 8*, *Wukong* et *Expedition 33* prennent
le repli et tiennent tout le banc, *Neptunia* n'appelle pas PlayGo.

*(0022 est retiré au passage à `91c5820` : l'éditeur a la même chose.)* **0022 — `s_endpgm_ordered_ps_done` termine un pixel shader** (2026-10-31, `#523` ;
`ScalarAluOps.cpp`). Un pixel shader à sections ordonnées (POPS, les transparences rendues dans
l'ordre) finit par cette instruction, que la table de Kyty ne connaissait pas. Le décodeur la
sautait, traversait le bourrage `s_code_end`, et lisait les données collées après le programme
comme des instructions : un registre `ttmp7`, puis un codage qui n'existe pas sur RDNA2. *FF XVI*
s'arrêtait là, à 20 s. Lue comme `s_endpgm`, elle le mène à ses réglages système, avec l'aperçu en
3D. Désassemblé à part avec `llvm-objdump` (`--mcpu=gfx1030`), le shader se termine bien à cette
instruction. 0021 et 0022 sont livrés à la dev le 2026-10-31 à 17:48
([rapport](../../docs/reports/2026-10-31-ff16-playgo/README.md)) ; la release et Gamebox attendent
la validation du porteur.

**0023 — plus de 64 images par shader** (2026-10-31, `#523` ; `ShaderIR.h`). Un pixel shader de
*FF XVI* échantillonne plus de 64 images, la limite du recompilateur de Kyty
(`ShaderInfo::MaxImages`). Elle passe à 256 : rien d'autre dans Kyty ne suppose 64, et RADV en
accepte bien plus par étape.

**0024 — les tables de descripteurs de tampons lues par index** (2026-10-31, `#523` ;
`ResourceTracking.cpp`, `ResourceMaterialization.cpp`). À 128 s, un shader de copie de *FF XVI*
prend chacune de ses destinations dans une table de descripteurs. Il la lit par
`buffer_load_dwordx4`, à l'index de son numéro de groupe Y, puis la rend uniforme par
`v_readfirstlane`. Kyty savait lire ainsi des tables de descripteurs d'images (celles des matériaux
d'Unreal), pas de tampons : il refusait le shader (« GPU-selected access requires… »). Trois
changements :
- l'analyse accepte ce motif pour un tampon, quand chaque fil actif au `readfirstlane` a exécuté
  la lecture ;
- l'écriture va dans un tampon choisi parmi des candidats : un par numéro de groupe, ou celui
  qu'une valeur fixe du lancement désigne ;
- au lancement, le chargeur lit chaque candidat dans la table, au pas du descripteur de la table.

Seules les écritures prennent ce chemin : les lectures gardent le leur. Dans *FF XVI*, la table a
16 descripteurs pour 16 groupes.

**0025 — une lecture Ampr vers une zone non mappée rend une erreur** (2026-10-31, `#523` ;
`libAmpr.cpp`). *FF XVI* lit 512 Kio de texture dans des tampons dont il a démappé la fin par une
commande AMM, 0,5 s plus tôt. Kyty copiait le fichier par `memcpy` et plantait sur la première page
non mappée (« Unhandled host exception … access=2 »), dans la partie du porteur comme au banc. La
lecture vérifie maintenant sa destination, zone par zone, et rend `EFAULT`, comme le moteur DMA de
la console finirait en faute de page. Le jeu continue. Une zone seulement réservée (protection
nulle) compte comme non mappée.

Avec 0023 à 0025, *FF XVI* tient tout le banc et entre dans son introduction, où l'image se fige
(l'obstacle suivant). Au banc, sur la base de la dev, rien ne change pour *Expedition 33* (3,26
images/s dans la cinématique, l'image juste), *FF7 Remake*, *Wukong*, *Tekken 8* et *Neptunia* ;
0025 ne s'y déclenche jamais. Livrés à la dev le 2026-10-31 à 20:52
([rapport](../../docs/reports/2026-10-31-ff16-playgo/README.md)) ; la release et Gamebox attendent
la validation du porteur.

**0026 — la mémoire unique** (chantier 41 P1, porté sur 0025 le 2026-11-02 ; journaux 405 et 406).
Avec `KYTY_UNIFIED_MEMORY=1` et le tas dma-buf du noyau (`/dev/dma_heap/system`, que le kernel
donne aux parties PS5 quand la machine l'a), la mémoire directe du jeu est tirée de ce tas et importée
entière dans le GPU : les tampons de Kyty en sont des vues, sans copie ni suivi par fautes de page.
Sans le tas, ou à 0, l'ancienne mémoire. Le patch porte aussi, dans les deux modes, les dessins
indirects des mesh shaders sur le GPU (P4) et deux règles de rechargement d'images (P3). *FF7
Remake*, le même binaire éteint puis allumé : 7,6 → 11,2 images/s en régime, la même image
([rapport](../../docs/reports/2026-11-02-kyty-memoire-unique/README.md)). *Expedition 33* y avait
bloqué le GPU (chantier 41) : pas revalidé.

**0027 — les compteurs d'occlusion écrits par le GPU** (2026-11-02, journaux 410 et 411 ;
`occlusionQueries.cpp`, `bufferCache.cpp`, `graphicsRun.cpp`). Pour chaque requête d'occlusion,
Kyty vidait le GPU pour écrire le résultat avec le processeur : 99,5 % de ses attentes, ~450 vidages
par image dans *FF7 Remake*. En mémoire unique, quand les vidages en attente sont un début et sa fin
autour d'une seule requête, le GPU écrit lui-même les compteurs dans la mémoire du jeu, avant
l'étiquette de fin de tube, comme celui de la console ; la prédication attend ces écritures avant de
lire. Les autres formes et l'ancienne mémoire gardent l'ancien chemin. *FF7 Remake* : 11,2 → 21,8
images/s en régime, la même image
([rapport](../../docs/reports/2026-11-02-kyty-attentes/README.md)).

**0028 — la taille de rendu d'un jeu Unreal** (2026-11-02, journaux 416 et 417 ; `fileSystem.cpp`).
Les jeux Unreal lisent au démarrage une ligne de commande (`/app0/ue4commandline.txt` pour *FF7
Remake*, `/app0/uecommandline.txt` pour *Wukong*). Avec `KYTY_UE_SCREEN_PERCENTAGE=<n>` (10 à 200),
Kyty leur sert une copie de ce fichier qui y ajoute `r.ScreenPercentage=<n>`
(`-ini:Engine:[SystemSettings]:…` et `-dpcvars=…`) : le moteur calcule son image à <n> % de sa sortie
et la remet à la taille de l'écran ; ses menus gardent leur finesse. Les fichiers du jeu ne sont pas
touchés ; hors de 10-200, ou sans la variable, rien ne change. *FF7 Remake* en jeu : 2040×1148 à
29 images/s tout seul, **960×540 à 60 images/s** à 50 %, la même scène
([rapport](../../docs/reports/2026-11-02-kyty-apres-compteurs/README.md)). L'exécutable de *Wukong* ne
contient ni `-ini:` ni `-dpcvars` : l'option n'y agissait pas, mesuré (journal 428) ; 0035 lui ouvre un autre chemin. Depuis 0040, la variable est `KYTY_UE_RENDER_HEIGHT`, une hauteur.

**0029 — l'attente d'une commande du GPU hors de la pile du jeu** (2026-11-02, journal 418 ;
`graphicsRun.cpp`). `GuestGpu::SendCommandSync` attendait sa commande sur un `std::binary_semaphore`
posé sur la pile de l'appelant. L'appelant peut être un fil du jeu, dont la pile est la mémoire du
jeu ; en mémoire unique (0026), c'est une projection dma-buf, où le futex partagé de ce sémaphore
échoue (`EFAULT`) : libstdc++ lève `std::system_error` (« Bad address », *Tekken 8* s'arrête à
14 s) ou un réveil se perd (*FF XVI* attend pour toujours après avoir lancé ses fils de travail).
Le sémaphore vit désormais sur le tas. Les deux jeux, mémoire unique allumée, vont aussi loin que sans
elle ([rapport](../../docs/reports/2026-11-02-kyty-apres-compteurs/README.md)).

*(0030 est retiré au rebasage du 2026-11-23 : l'éditeur applique la fonction de transfert, `50c0c066`.)* **0030 — un tampon d'affichage flottant encodé en sRGB** (2026-11-03, journal 421 ;
`swapchain.cpp`). *FF7 Remake* affiche dans un tampon RGBA 16 bits flottant
(`0xc001000622000000`) : de la lumière **linéaire**, que la sortie vidéo de la console encode pour
l'écran. Kyty la recopiait telle quelle dans sa fenêtre 8 bits : les tons moyens et les ombres
sombraient (une valeur linéaire de 0,2 affichée à 20 % au lieu de ~48 %), et le réglage de luminosité
du jeu n'y pouvait rien. Sans HDR, la trame passe désormais par une image sRGB (une copie
« blit » vers un format sRGB applique la fonction de transfert), dont les bits sont recopiés dans la
trame 8 bits ordinaire. Même scène : luminance moyenne 13,6 → 55,4 sur 255, les pixels presque noirs
75 % → 0,6 %, toujours 60 images/s ([rapport](../../docs/reports/2026-11-02-kyty-apres-compteurs/README.md)).
Le `main` de l'éditeur a le même défaut (son drapeau « source linéaire » ne sert qu'aux conversions HDR).

*(0031 est retiré au rebasage du 2026-11-23 : l'éditeur a la même chose, `75026cbe`.)* **0031 — une poussée bloquante d'AudioOut2 attend que la file ait de la place** (2026-11-03, journal
422 ; `libAudio2.cpp`). Sur une vraie sortie, `AudioOut2ContextPush` bloquant ne se réglait que sur la
file de SDL (40 ms) et revenait aussitôt, la file du contexte (celle que `GetQueueLevel` montre au
jeu) encore pleine. Wwise (*Wukong*) relance son mixeur juste après une poussée : le mixeur, sans
place, se rendormait, et seul le fil de secours du jeu le relançait ~140 ms plus tard — le son
tournait à 30 % du temps réel, par coupures. La poussée attend maintenant, comme sur la console, que
la file ait de nouveau de la place. Même combat : poussées par 10 s 746 → 930 (938 = temps réel),
trous dans le son 111,5 s → 3,4 s, même cadence ([rapport](../../docs/reports/2026-11-02-kyty-apres-compteurs/README.md)).
Le `main` de l'éditeur a la même poussée.

**0032 — le cache de shaders reconnu à ses sources** (2026-11-03, journal 423 ;
`generate_version.cmake`, `kytyGitVersion.h.in`, `CMakeLists.txt`, `pipelineSerialization.cpp`).
L'en-tête du cache portait la date de l'exécutable (0016 y ajoutait la révision) : chaque
construction le jetait, et le porteur reperdait ses shaders à chaque patch, même un patch du son. La
génération de `kytyGitVersion.h`, déjà refaite à chaque construction, calcule maintenant une empreinte
(SHA-256) des sources dont dépendent les enregistrements du cache : `src/graphics/shader/` (le
traducteur) et `src/graphics/host_gpu/renderer/` (les pipelines et ce qui les décrit), sans
`renderer/cache/` (les caches de mémoire). L'en-tête prend cette empreinte au lieu de la date ; la
date ne sert plus que si l'empreinte manque. 0029, 0030 et 0031 n'y touchent pas : avec 0032, ils
auraient gardé le cache.

**0033 — un jeu Unreal ne se tue plus quand son ramasse-miettes dépasse 10 s** (2026-11-03, journal
427 ; `fileSystem.cpp`). Quand un ramasse-miettes dure plus de 10 s et que des objets attendent encore
le fil de rendu, le moteur plante exprès (`UObject::AbortInsideMemberFunction`). C'est ce qui arrête
*Wukong* dans `MainThread` à l'écran du chapitre 1. Quand le jeu lit sa ligne de commande, Kyty écrit
`gc.EnableTimeoutOnPendingDestroyedObjectInShipping=0` dans sa configuration sauvegardée
(`/download0/<projet>/saved/ps5/engine.ini`), dernière couche que lit le moteur et qu'il garde en
réécrivant le fichier ; ce dossier est celui du jeu, jamais ses fichiers d'origine. Au banc, la variable
passe de 1 à 0 en mémoire. Si le fil de rendu était vraiment bloqué, le jeu resterait figé au lieu de
planter.

**0034 — une image de calcul en entiers signés 16 bits à quatre canaux** (2026-11-03, journal 428 ;
`ShaderIR.h`, `ResourceMaterialization.cpp`, `generate_version.cmake`). Le mode Performance (legacy) de
*Wukong* lie en écriture seule une image 4×3 au format `k16_16_16_16SInt` ; Kyty s'arrêtait sur
« storage image descriptor 1 uses unsupported format 70 ». Il sait déjà écrire ces images en passant
par une vue non signée (`RawSignedStorageFormat`, pour `k32SInt` et `k16SInt`) : ce format rejoint la
liste. Le patch garde aussi le cache de shaders : ces programmes s'arrêtaient, aucun enregistrement
n'en dépend. Le `generate_version.cmake` ne reprend l'ancienne empreinte que si celle des sources est
exactement celle de 0034 ; un autre changement du traducteur donne une nouvelle empreinte.

**0035 — la taille de rendu par la configuration sauvegardée** (2026-11-03, journal 428 ;
`fileSystem.cpp`). `KYTY_UE_SCREEN_PERCENTAGE` écrit aussi `r.ScreenPercentage` dans le même `engine.ini`
que 0033, seul chemin qui atteigne *Wukong*. Le dossier survit maintenant à la partie : à chaque
démarrage, Kyty retire ce qu'il y avait écrit et remet le réglage courant (éteint, plus de ligne). *Wukong*,
mode Performance (legacy), au banc : scène en 1920×1080 à 15 images/s tout seul, 1288×724 à 20-21 à 67 %,
**960×540 à 24** à 50 %, 636×360 à 26 à 33 %.

**0036 — le titre de la fenêtre nomme Kyty** (2026-11-03, journal 429 ; `kytyGitVersion.h.in`). streamex
retrouve la fenêtre de l'émulateur à son titre (`window_name` : « Kyty ») et y lit sa cadence. Les
constructions de l'éditeur s'appellent « Official build KytyPS5-… », les nôtres s'appelaient « Source
build … » : plus de fenêtre, donc plus de cadence au panneau, depuis nos premiers binaires. Au banc,
aucune fenêtre sous ce nom avant le patch, une après ; ce fichier n'entre pas dans l'empreinte du cache.

**0037 — une lecture de fichier vers le tas de Kyty n'est plus refusée** (2026-11-03, journal 431 ;
`libAmpr.cpp`). Avant de lire, Kyty vérifie que la destination est dans les projections du jeu. Celle de
*Kingdom Hearts III* n'y est pas : son `malloc` vient du tas de Kyty lui-même. La lecture de sa première vidéo
échouait, et le jeu s'arrêtait à 12 s (« Apr read failure 8002000e »). Hors des projections du jeu, Kyty regarde
maintenant si la plage est projetée (`mincore`). Au banc : 240 s sans faute, jusqu'à son menu de nouvelle partie.

**0038 — le cache de shaders se relit une fois le tas d'images créé** (2026-11-03, journal 431 ;
`renderContext.cpp`, `pipelineCache.cpp/.h`, `generate_version.cmake`). `RenderContext` construit son cache de
pipelines avant son tas d'images, et le préchauffage se faisait dans ce constructeur : la disposition du tas était
encore nulle. Un pipeline qui échantillonne le tas faisait tomber RADV (`get_sampler_desc`). *FF7 Rebirth*, le seul à
s'en servir ici, plantait donc à 3 s dès sa deuxième partie, son cache étant valable depuis 0032. Le préchauffage passe
après les constructeurs. L'empreinte reprise par 0034 suit : rien de ce qui est enregistré ne change.

**0039 — le budget des textures compte la mémoire du jeu importée** (2026-11-03, journal 432 ; `vma.cpp`). 0026 retirait
les 12,4 Gio importés de ce qui est utilisé, pas de ce qui est disponible, et RADV annonce sur un GPU intégré deux tiers de
la mémoire comme « locale », qui servait de plancher : Kyty se croyait 18 Gio pour ses textures, quand 14,6 Gio tiennent dans
une soumission. Le ménage commençait à 13,5 Gio et s'alarmait à 16,8 Gio, après le débordement. En mémoire unique, le budget
part des tas réels moins la mémoire importée : 8,8 et 12 Gio sur le 780M. Sans elle, rien ne change. *Wukong* ne bouge pas (22-24
images/s) ; *Rebirth* ne passe pas pour autant, ses images sont retenues par son tas (voir le rapport).

**0040 — une hauteur de rendu, et la configuration de ceux qui la gardent chez eux** (2026-11-04, journal 433 ;
`fileSystem.cpp`). `KYTY_UE_RENDER_HEIGHT` (540, 720) remplace `KYTY_UE_SCREEN_PERCENTAGE` : un même pourcentage ne voulait pas
dire la même chose, parce que le moteur le compte depuis la sortie du jeu (1080p pour *FF7 Remake*, 4K pour *KH3*). Kyty calcule
le pourcentage : base 1080 si le jeu déclare s'adapter à l'écran (`ATTRIBUTE3 & 4`) ou si c'est *Wukong* (`b1`, dont le mode legacy
compte depuis 1080p), 2160 sinon. `r.DynamicRes.OperationMode=0` part avec lui dans `engine.ini` : la résolution dynamique de *KH3*
reprenait la main. Et *KH3* lit sa configuration dans `/app0/<projet>/saved/config/ps5/engine.ini`, là où rien ne s'écrit : ce chemin
mène au fichier de `/download0`, dans `MountPoints::ResolvePath`, car le jeu le lit par APR et une redirection dans `KernelOpen` ne se
voit pas. La ligne de commande de 0028 reste : *FF7 Remake* ne demande jamais `engine.ini`. *KH3*, la même scène : 26,5 images/s tout seul,
49,7 à 720p, **57,2 à 540p** ; *FF7 Remake* 59,3 à 540p, *Wukong* 23,2 ([rapport](../../docs/reports/2026-11-03-kyty-cadence/README.md)).

**0041 — les commandes de projection de la lecture rapide projettent vraiment** (2026-11-04, journal 433 ; `libAmpr.cpp`, `memory.cpp`). `AprCommandBufferMapBegin` et
`AprCommandBufferMapDirectBegin` (« projette cette zone, puis lis dedans ») n'étaient que des bouchons : Kyty ne projetait rien. *FF XVI* s'en sert pour ses textures : ses lectures tombaient dans des trous, puis ses
propres fils y écrivaient. Elles produisent maintenant la commande de projection d'AMM. Et le contrôle de 0037 ne laisse plus passer un trou de l'espace du jeu : `mincore` y compte une réservation sans droit
d'accès, et la copie plantait Kyty au lieu de rendre l'erreur que la console rendrait. *FF XVI* : 153 projections sur 330 s, plus aucun trou ni erreur de lecture.

**0042 — ce qu'un jeu déclare pour sa hauteur de rendu** (2026-11-04, journal 434 ; `fileSystem.cpp`). `KYTY_UE_RENDER_BASE` (1080, 2160) dit depuis quoi elle se compte, à la place du cas *Wukong* écrit en dur dans 0040 ; `KYTY_UE_RENDER_VARIABLE` dit quelle variable la porte (`r.ScreenPercentage`, ou `r.SecondaryScreenPercentage.GameViewport` pour *Tekken 8*). Les deux viennent du correctif du jeu (`patches/ps5/<identifiant>/settings.json`, chantier 43).

*(0043 est révisé au rebasage du 2026-11-23 : la pause qui relance l'horloge passe de 4 grains à 1, ce qu'exige le test de l'éditeur.)* **0043 — la poussée d'AudioOut2 garde son rythme** (2026-11-04, journal 437 ; `libAudio2.cpp`). Quand la file du contexte se vidait, son horloge repartait de l'instant présent et oubliait le retard du réveil. Depuis 0031, ce réveil en retard allonge chaque poussée bloquante : un peu plus lente que le temps réel, jusqu'à ce que la file de SDL se vide et que le son coupe. *FF7 Remake* au banc, même passage, toujours à 60 images/s : 0030 une coupure en 4 minutes, 0031 et 0042 environ 16 toutes les 10 s, 0043 une en 3 min 20. L'horloge garde maintenant ce retard ; seule une pause de plus de 4 grains la relance. *Wukong*, pour qui 0031 a été écrit, ne régresse pas : 355 → 75 ms de manques sur le même parcours ([rapport](../../docs/reports/2026-11-04-kh3-brulures-son-ff7/README.md)).

**0044 — les réglages du moteur d'un jeu** (2026-11-04, journal 438 ; `fileSystem.cpp`). `KYTY_UE_ENGINE_SETTINGS` (« a=1;b=2 ») s'écrit dans le même `engine.ini` que 0033. Le moteur peut réécrire ce fichier sans commentaires : les noms écrits la dernière fois restent à côté (`gameflex-engine-settings.txt`), et un réglage retiré du préréglage quitte le fichier au démarrage suivant. Sans « = », une entrée est ignorée : « none » veut dire aucun. *Wukong* 22 → 31-32 images/s, *KH3* 30 → 35-36 ([rapport](../../docs/reports/2026-11-04-kyty-shadps4-maj-30-images/README.md)).

**0045 — les shaders compilés à côté, et un toast** (2026-11-05, journal 440, `#623` ; `pipelineCache.cpp/.h`, `renderDraw.cpp`, `systemOverlay.cpp/.h`). `KYTY_COMPILE_ASIDE=1` : pour un dessin de géométrie dans une passe avec profondeur (indexé, `z_enable`, pas une liste de rectangles), un shader nouveau attend son tour, au plus un quart du temps du fil de commandes, et son pipeline se construit sur un autre fil ; le dessin est sauté en attendant. Le calcul reste immédiat, parce que les jeux lisent ce qu'il écrit. **Les autres dessins ne se sautent pas** : sauter tout rendait le décor de *Wukong* rose, pour toute la partie, une passe qui ne tourne qu'une fois laissant sa cible telle quelle ([comparaison](../../docs/reports/2026-11-05-compilation-a-cote-telephone/mesure/a-cote-rose.jpg)). *Wukong*, caches vides, une fois en jeu : 30-33 images/s sans chute pendant 100 s, au lieu de chutes à 0-1 ; image identique. Les pipelines passent d'un `vector` à un `deque` de modules : un module construit à côté garde son adresse. `KYTY_SHADER_TOAST=0` retire le toast, « Compilation des shaders : N » en bas à gauche, dans l'image, donc dans le flux et sur le téléphone ([capture](../../docs/reports/2026-11-05-compilation-a-cote-telephone/mesure/toast.jpg)).

**0046 — un GPU sans mesh shaders abandonne leurs dessins** (2026-11-05, journal 442, `#628` ; `pipelineCache.cpp`, `vulkanWindow.cpp`, `systemOverlay.cpp/.h`). Turnip n'a pas de mesh shaders, et `EXIT_NOT_IMPLEMENTED` arrêtait *KH3* et *FF7 Remake* sur le S25 à leur premier dessin de ce type. Ces dessins sont désormais abandonnés, par le chemin que Kyty prend déjà quand un dessin dépasse les limites du GPU. Le journal dit le premier, puis le compte tous les 100 000, et l'écran dit « des objets manquent » pendant 20 s. `KYTY_NO_MESH_SHADER=1` prend ce chemin sur un GPU qui les a, pour le banc ; aucun effet sur le serveur sans cette variable. Corrige aussi un défaut de 0045 : un dessin abandonné laissait `m_defer_translation` allumé pour le shader de calcul suivant. **C'est un essai** : des objets manquent, la vraie traduction reste à faire si ces jeux en valent la peine.

**0047 — la table de couleurs sans mesh shaders** (2026-11-05, journal 442, `#628` ; `gpu_layered_quad.vert`, `pipelineCache.cpp/.h`, `renderDraw.cpp`, `CMakeLists.txt`). Avec 0046 seul, *KH3* est noir : le dessin abandonné remplit sa table de couleurs (`32×32×32`, un quad par tranche). Un vertex shader intégré couvre la cible et écrit `gl_Layer`, et le pixel shader du jeu calcule la vraie table. Seulement pour un quad de 4 sommets, instancié autant de fois que le côté d'une cible cubique, une couleur, sans profondeur, avec un pixel shader qui lit la tranche et au plus un paramètre ; le reste est abandonné. Sans effet sur un GPU qui a les mesh shaders.

*(0048 est retiré au rebasage du 2026-11-23, avec 0013.)* **0048 — les images VP9 restent en NV12** (2026-11-05, journal 443, `#631` ; `videoDec2Decoder.cpp`). L'éditeur a ajouté `MakeVp9PictureInfo` dans `91c5820` (`56b01bcd`) : le jeu reçoit désormais `bit_depth = 8` et copie chaque image en conséquence. Notre 0013 continuait d'écrire du P010 pour un décodeur VP9 de profil 2 : la vidéo d'ouverture de *FF7 Remake* est devenue rose, puis verte, avec une bande à droite, sur le serveur comme au téléphone. Annoncer 10 bits ne convient pas (image blanche) : le VP9 repasse donc en NV12, comme le code de l'éditeur le prévoit, et 0013 ne garde le P010 que pour le HEVC Main 10.

**0049 — le titre de la fenêtre dit la taille d'image** (2026-11-05, journal 446 ; `window.cpp`, `swapchain.cpp`, `fileSystem.cpp`, `common/gameflexStatus.h`). Le porteur : « rajouter dans performance panel la résolution du jeu depuis l'émulateur. Car actuellement on a que le Gateway Résolution ». Le titre porte déjà la cadence, que le serveur et le téléphone lisent (`sessionstatus.TitleFPS`) ; il porte maintenant `render: LxH`, la scène que Kyty demande à un jeu Unreal (le pourcentage de 0040 appliqué à sa base, 16:9), et `output: LxH`, l'image que le jeu rend à la console (`PrepareFrame`). `sessionstatus.TitleResolution` les lit. Un jeu qui n'est pas Unreal n'a que sa sortie.

**0051 — demander moins souvent au pilote où en est le GPU** (2026-11-05, journal 449 ; `commandScheduler.cpp`). `PopPendingOperations` tourne à chaque dessin et appelait `MasterSemaphore::Refresh`, donc `vkGetSemaphoreCounterValue`, donc un `ioctl` : 9 % du fil de commandes dans *KH3* à l'échiquier (profil `perf`, binaire à symboles). Il ne le fait plus que si l'opération en attente la plus ancienne n'est pas déjà connue comme finie, et une fois sur seize. Au banc, réglages du téléphone : ce fil passe de 7,9 à 7,1 ms par image, sa part dans le noyau de 16 à 11 %, la même image. Au téléphone, chaque appel traverse en plus Box64 et KGSL.

**0053 — un fil qui rend la main en boucle dort** (2026-11-07, journal 468, `#645` ; `pthread.cpp`). Le fil de rendu d'Unreal appelle `scePthreadYield` 900 000 à 1 040 000 fois par seconde pour attendre (*FF7 Remake*, *KH3*, journal 467) : sur la console, il a un cœur à lui ; sous Kyty, il en garde un entier sur l'hôte, à 100 %, dont un tiers dans le noyau. Après `KYTY_YIELD_SPIN` appels de suite (64 par défaut ; 0 rend le `yield` d'origine), le fil dort `KYTY_YIELD_SLEEP_US` microsecondes (50). La série repart quand plus de 200 µs passent au-delà de ce sommeil entre deux appels : le fil a travaillé entre-temps. Au banc, même parcours : *KH3* en 3D 25-26 images/s avant comme après, son fil de rendu de 99 à 13 % d'un cœur ; *FF7 Remake* 57-58 → 55-56 images/s, son fil de rendu de 100 à 29 %, tout le jeu ≈ 265 → 200 % de processeur. 20 µs, une marge de minuteur d'une microseconde ou 512 appels avant de dormir donnent la même chose : la perte de *FF7 Remake* ne tient pas à la durée du sommeil. *FF7 Remake* est limité par le GPU (98 %) sur un processeur qui partage son énergie avec lui : une piste, pas une mesure. Livré le 2026-11-07 : Kyty du serveur de dev, paquet `r7` du téléphone. Le téléphone, où ce cœur manque, reste à mesurer.

**0054 — la résolution de la console est un réglage** (2026-11-07, journal 469, `#645` ; `gameflexStatus.h`, `videoOut.cpp`, `fileSystem.cpp`). La console de Kyty annonçait une télé 4K à tout jeu qui ne déclare pas la détection de la résolution (règle de l'éditeur, `61761b65`), et la « télé » 1080p restait sans effet : aucun jeu Unreal ne la consulte (journal 468). `KYTY_OUTPUT_RESOLUTION` (1080 par défaut, la plus petite qu'offre une PS5, ou 2160) devient la réponse de `sceVideoOutGetOutputStatus` pour tous les jeux (code 1 ou 2), et, pour un jeu Unreal, la taille des images qu'il rend à la console : `PS5.DefaultBackBufferWidth/Height` = 1920×1080 dans son `engine.ini`, sauf si son correctif donne sa propre taille. La hauteur de rendu (0040, 0042) compte désormais depuis cette résolution, au lieu de la règle de `attribute3` ; `KYTY_UE_RENDER_BASE` accepte 540, 1080 ou 2160 pour un jeu qui dessine en dessous de sa sortie ; cette base s'écrit pour une console 1080p et suit la résolution de la console (×2 en 4K), sauf si le correctif fixe lui-même la taille de sortie. Le journal de la partie le dit (« console output 1080p »).

**0055 — le plafond de cadence suit le flux** (2026-11-07, journal 469, `#645` ; `videoOut.cpp`). Au-dessus de 30 images/s, *Wukong* donne ses images par paires : deux à 2-5 ms d'écart, puis rien pendant ~55 ms (écart moyen 30 ms, médian 55 ms, `diag_rythme.py`). Le flux, à 30 images/s, n'en voit qu'une sur deux : environ 17 images distinctes par seconde, les « gros sauts » que voit le porteur. `KYTY_FRAME_RATE_CAP` montre au plus une image tous les n vblanks, comme si le jeu avait demandé `sceVideoOutSetFlipRate` (le mécanisme de `diag_fliprate.py`, journal 467) : `auto`, le défaut, prend la cadence du flux (`STREAMEX_FPS` au serveur, `GAMEFLEX_STREAM_FPS` au téléphone), un nombre fixe la sienne, `0` n'en met aucune. Au banc, *Wukong* plafonné à 30 : écart médian 33,3 ms, moyen 33,8, une quinzaine d'écarts sur 300 au-delà de 50 ms (la moitié sans plafond). Le journal de la partie dit le plafond retenu (« Frame rate cap: »).

**0056 — un correctif de code par l'environnement** (2026-11-07, journal 469, `#645` ; `emulator.cpp`). Kyty applique déjà les correctifs de code au format GoldHEN/ETAHen (`--game-patch <json>`, `gamePatch.cpp` : retrouvés par leur contenu dans le module chargé, refusés pour un autre titre ou une autre version). Sans option sur la ligne de commande, `KYTY_GAME_PATCH` en donne un, son JSON sur une ligne ; tout ce qui n'est pas du JSON (`none`) est ignoré. Les correctifs de jeu de GameFlex le remplissent par le réglage texte « Correctif de code du jeu », sans rien changer au lanceur du serveur ni du téléphone. Le premier : *Astro Bot* (01.019.000), dont le code range sa sortie 3840×2160 en dur (`0x2b2deb`) ; il sort en 1920×1080 avec, son image propre, sa cadence presque inchangée (limité ailleurs que par ses pixels).

**0057 — le guetteur dit qui attend quoi** (2026-11-07, journal 470, `#632` ; nouveau `gameflexWatchdog.h`, `videoOut.cpp`, `swapchain.cpp`, `graphicsRun.cpp`, `commandScheduler.cpp`, `pthread.cpp`, `eventQueue.cpp`, `eventFlag.cpp`, `semaphore.cpp`). Un jeu figé sur un écran noir n'écrit rien (*KH3* au téléphone, juste après sa vidéo des logos). Chaque point où un fil peut attendre note ce qu'il attend (`WaitNote` : trois écritures, sans horloge) : les attentes du jeu (`scePthreadMutexLock`, `scePthreadCondWait`/`Timedwait`, `scePthreadJoin`, `sceKernelWaitEqueue`, `sceKernelWaitEventFlag`, `sceKernelWaitSema`, `sceKernelUsleep`/`Nanosleep`), celles de la présentation (acquérir une image de la swapchain, la présenter, la recréer, attendre la dernière présentation d'une image préparée), celles du fil GPU (sans travail, une commande synchrone, une soumission à l'hôte) et ce qu'une commande suspendue du GPU invité attend (`wait_reg_mem` : l'adresse, la valeur lue, la fonction, la référence, le masque). Un fil guetteur (« GF watchdog ») les écrit sur la console après 10 s sans nouvelle image présentée, puis toutes les 30 s, cinq fois au plus : les fils qui attendent depuis 3 s ou plus, avec leur nom, et ce que le fil de présentation a trouvé dans la file des flips. `KYTY_WATCHDOG=0` le coupe. Son inclusion dans `commandScheduler.cpp` suit l'en-tête du fichier : le bloc d'inclusions d'après est le contexte de 0004, appliqué après. **Le 2026-11-07 au soir** (paquet `r10`) : chaque attente du jeu note aussi d'où le jeu l'appelle (`__builtin_return_address(0)`, nommé par le chargeur « eboot.bin+0x… »), et les fils qui dorment en boucle sont écrits un par un, avec leur nom ; deux relevés au plus (à 10 s puis 30 s plus tard), douze attentes longues au plus, pour tenir dans les 200 lignes que le téléphone relaie. Au téléphone, `r9` avait montré *KH3* figé sans flip en attente, GPU au repos, six fils en boucle de `sceKernelUsleep`. **Le 2026-11-07 dans la nuit** (paquet `r11`) : `r10` a montré, au téléphone, que le fil principal du jeu n'est dans aucune attente notée pendant l'écran noir. Le guetteur dit maintenant ce que fait chaque fil depuis la dernière image : son temps de processeur (lu dans `/proc/self/task`), ses appels des bibliothèques de la console (`PRINT_NAME`, en tête de chaque fonction de Kyty, pose un `CallNote` : la fonction, le code du jeu qui l'appelle, les seize derniers appels, la profondeur), l'appel où il reste coincé depuis 3 s ou plus, et, pour un fil occupé à 30 % ou plus, l'endroit où il tourne : huit regards par un signal (`SIGRTMIN + 6`, sur la pile de secours), dont le gestionnaire lit l'adresse interrompue (sous Box64, l'adresse x86 de l'invité). Essayé sur un faux blocage : le fil qui tourne sans rien appeler, celui qui interroge en boucle et celui coincé dans un appel sont nommés, avec leurs adresses.

**0058 — l'avis de compilation : une roue, et passif** (2026-11-08, journal 476, `#650` ; `systemOverlay.cpp/.h`, `window/swapchain.cpp`, après 0057). Le porteur : « mettre le toast de la compilation shaders en haut à gauche et au lieu d'écrire du texte […] seulement un spinner avec à l'intérieur le nombre de shaders ». L'avis de 0045 (« Compilation des shaders : N », en bas à gauche) devient une roue de 48 px en haut à gauche (le panneau de performances est en haut à droite), le nombre au centre, réduit à trois et quatre chiffres. **Et il ne fait plus présenter d'images** : actif (`visual.active`), il demandait au fil de présentation de remontrer la dernière image à chaque vblank que le jeu laissait libre, et chaque shader changeait la révision : un jeu à 30 images/s en présentait jusqu'à 60 pendant les compilations (*Astro Bot* : 43 comptées ; *Clair Obscur* : 25,7 pour 9 vraies), deux fois le travail du GPU et de l'écran X. L'avis et celui des mesh shaders de 0046 sont désormais *passifs* (`SystemOverlayVisualState::passive`) : dessinés sur chaque image présentée, ils n'apparaissent et ne disparaissent que par la révision, et `NeedsSystemOverlayRefresh` ne les remontre que si rien n'a été présenté depuis 250 ms (la roue tourne encore, quatre fois par seconde, pendant un blocage). Au banc, *KH3* cache vide : la roue en haut à gauche (98, puis 162 shaders), 30 images/s présentées pendant les compilations. Kyty du serveur de dev reconstruit avec 0057 et 0058 (l'ancien binaire sur Gamebox, `-avant-0058`).

**0059 — tous les compteurs d'occlusion écrits par le GPU** (2026-11-08, journal 485, `#650` ; `occlusionQueries.cpp/.h`, `cache/bufferCache.cpp/.h`, nouveau shader `occlusion_dumps.comp`, `CMakeLists.txt`). **Remplace la voie GPU de 0027**, qui ne prenait qu'une requête d'un seul dessin, isolée : *Astro Bot* ouvre des requêtes de plus de 64 dessins et les imbrique, et chaque `RELEASE_MEM` faisait attendre au fil des commandes que le GPU ait tout fini (la moitié de son temps au Jardin céleste). En mémoire unique, `PublishOnGpu` recopie les résultats des requêtes hôte depuis la dernière publication (`vkCmdCopyQueryPoolResults`, qui attend les dessins sur le GPU), puis un calcul d'un seul fil par dump ajoute ses échantillons au compte courant (tenu sur le GPU, dans un tampon visible du processeur) et écrit les 16 compteurs comme `WriteZPassCounters` : paires, requêtes imbriquées et requêtes de plusieurs dessins, dans l'ordre des commandes, avant l'étiquette. La voie processeur, quand une adresse n'a pas de fenêtre en mémoire unique, reprend ce compte après son attente puis le rend au GPU. `BufferCache::WriteQueryResult` part ; `UnifiedGpuWriteTarget` le remplace. Sans mémoire unique, rien ne change. Au banc, *Astro Bot* au Jardin céleste en mémoire unique : 4,0 → 4,7 images/s, le fil des commandes de 100 % à 40 % ([rapport](../../docs/reports/2026-11-08-astro-bot-jardin-celeste/README.md)).

**0060 — les dessins qui écrivent en mémoire, par séries** (2026-11-08, journal 486, `#650` ; `renderDraw.cpp`, `render.h`, `context.cpp`, `pipeline/shaderResourceBarrier.h`, `pm4Handlers.cpp`, `graphicsRun.cpp`). Kyty ignore les synchronisations du jeu et entourait chaque dessin qui écrit en mémoire de deux barrières complètes, la passe de rendu coupée : 578 par image au Jardin céleste d'*Astro Bot*, qui en enchaîne 99 % sans aucune synchronisation entre eux. La console ne les ordonne pas entre eux tant que le jeu ne le demande pas. `g_guest_sync_epoch` avance à chaque synchronisation demandée (`ACQUIRE_MEM`, `CS`/`VS`/`PS_PARTIAL_FLUSH`, écritures des caches `CB`/`DB`) ; un dessin qui écrit continue la série du précédent s'il le suit sans rien d'enregistré entre eux, dans la même époque, sans barrière ni passe coupée ; la barrière d'après est posée par `CommandBuffer::EndRendering`, par où passe tout ce qui sort d'une passe, et un dessin ordinaire ferme la passe s'il en reste une en attente. Au banc, mémoire unique : 4,7 → 5,6 images/s dans le vol, 4,9 → 5,5 dans le jardin ; *Wukong* inchangé (mêmes images, même charge).

**0061 — la synchronisation suit le jeu** (2026-11-08, journal 488, `#650` ; commit `gameflex 0061` : nouveau `renderer/guestSync.h/.cpp`, `renderContext.h`, `context.cpp`, `render.h`, `renderDraw.cpp`, `renderCompute.cpp`, `cache/streamBuffer.cpp/.h`, `cache/bufferCache.cpp`, `image/image.cpp`, `pipeline/shaderResourceBarrier.h/.cpp`, `graphicContext.h`, `window/vulkanWindow.cpp`, `commandProcessor.h`, `pm4Handlers.cpp`, `graphicsRun.cpp`). Sur la console, les dessins, calculs et copies DMA d'une file se recouvrent jusqu'à ce que le jeu demande une attente ; Kyty ignorait ces paquets et entourait chaque commande qui écrit de deux barrières `ALL_COMMANDS`/`MEMORY_READ|WRITE` — sur RADV, chacune vide calculs et pixels, réécrit et invalide le L2, vide les caches CB/DB : ~3 000 par image au Jardin céleste d'*Astro Bot*. La classe `GuestSync`, possédée par le `RenderContext`, tient l'état du flux : chaque attente du jeu (`ACQUIRE_MEM` → `ALL_COMMANDS` ; `CS_PARTIAL_FLUSH` → `COMPUTE_SHADER` ; `VS_PARTIAL_FLUSH` → avant rastérisation ; `PS_PARTIAL_FLUSH` → fragments, tests, sortie couleur ; écritures des caches CB/DB → leurs étages et accès ; `DMA_DATA` avec `CP_SYNC` → les transferts ; `WAIT_REG_MEM` sur une étiquette que le GPU doit encore écrire → `ALL_COMMANDS`) devient UNE barrière posée avant la commande suivante, qui rend visibles les écritures notées depuis la précédente (`Wrote` : dessins dont les shaders écrivent, calculs, transferts), avec des accès destination précis. Supprimés : les deux barrières de chaque calcul, celles de chaque copie DMA (ordonnées entre elles seulement si elles se recouvrent), celle des arguments indirects, la règle `repeated_write` des images, le mécanisme de 0060, `ShaderWriteHazardBarrier`/`ShaderWriteBarrier`/`MakeShaderWriteDependency`. Les étiquettes de `RELEASE_MEM` s'écrivent par `vkCmdWriteBufferMarker2AMD` (mot bas, mot haut), la fin de chaîne de la console, sans barrière, quand le GPU a l'extension. La fin d'un tampon de commandes relâche ce que la série doit encore. Pas d'interrupteur : l'ancien chemin n'existe plus. Au banc, *Astro Bot* au Jardin céleste : les bulles dans les tampons −59 %, les calculs vidés 99,6 → 44 %, les étiquettes 94 → 9,5 %, 5,27 → 5,53 images/s ; *Wukong* inchangé. *Clair Obscur* a perdu le GPU (`ErrorDeviceLost`, `MODE2 reset`) tant que le `CP_SYNC` de `DMA_DATA` n'était pas honoré : il remet ses compteurs à zéro par DMA puis les lit par calcul indirect ([rapport](../../docs/reports/2026-11-08-refonte-synchronisation-kyty/README.md)).

**0062 — alimenter le GPU** (2026-11-08, journal 488, `#650` ; commit `gameflex 0062` : `commandScheduler.h/.cpp`, `renderDraw.cpp`, `renderCompute.cpp`, `graphicsRun.cpp`, `commandProcessor.h`). Kyty soumettait un tampon par liste du jeu (27 par image) ; 69 % de ces soumissions trouvaient le GPU à sec, qui attendait 2 ms à chaque frontière, 30 % du temps. `Recorded()` à chaque dessin ou calcul : tous les 64, s'il ne reste au GPU qu'un tampon en cours et rien derrière (ou si le tampon dépasse 4 096 commandes), soumission — le GPU trouve le suivant dans sa file au lieu d'attendre que le noyau le lui tende (0,6 ms à chaque fois) ; `FlushAtBoundary()` à la fin d'une liste : soumission sauf si le GPU a deux tampons d'avance et le tampon n'est pas plein ; `FlushBeforeIdle()` avant que le fil ne s'endorme ou ne tourne sur une file bloquée : tout part, un tampon jamais soumis ne fait attendre aucune étiquette. Points fixes inchangés (suspension, flip, attentes). Pas d'interrupteur. Au banc : 5,53 → 6,55 images/s, le GPU occupé 72 → 82 %.

*(Retiré par 0103 le 2026-11-24 : un raté y enregistrait un dessin avec une ressource fausse.)* **0063 — la lecture SRT spécule** (2026-11-08, journal 488, `#650` ; commit `gameflex 0063` : `cache/bufferCache.h/.cpp`). Le recompilateur lit sur le processeur les tables de ressources d'un shader à l'enregistrement ; une adresse dans une plage que le GPU peut encore écrire faisait soumettre et attendre la fin de tout (`Finish`) : dans *Astro Bot*, 40 fois par image, 1,9 ms chacune, sur deux adresses (des compteurs de 32 octets) dont la valeur était inchangée 5 196 fois sur 5 218. `SrtSpeculation` par adresse : huit attentes de suite sans changement, dans une plage de 256 octets au plus, rendent le mot stable ; la lecture prend la valeur en mémoire sans attendre et la vérifie quand le travail GPU est passé (`VerifySrtSpeculations`) ; un écart révoque le mot pour de bon et se dit sur la console (les 50 premiers). Un dessin a pu partir avec une valeur périmée : un défaut d'une image, une fois par mot. Au banc : 6,55 → 6,70 images/s ; au jardin, deux mots révoqués en 450 s (4 → 0 : un compteur remis à zéro).

**0064 — le planificateur lit où en est le GPU en mémoire** (2026-11-09, journal 488, `#650` ; commit `gameflex 0064` : `masterSemaphore.h/.cpp`, `commandScheduler.h/.cpp`). Pour décider de soumettre, le planificateur demandait au pilote où en était le GPU (`vkGetSemaphoreCounterValue`, un ioctl) tous les 64 dessins : 3 % du fil des commandes au profil d'*Astro Bot*. Chaque tampon de commandes finit par un `vkCmdWriteBufferMarker2AMD` qui écrit son propre tick dans un mot visible du processeur quand tout son travail est fini ; `MasterSemaphore::Progress()` lit ce mot, le planificateur sait où en est le GPU sans rien demander ; sans l'extension, il demande au pilote comme avant. Le mot ne dit que l'exécution : les écritures de ce travail peuvent rester dans les caches du GPU, donc la mémoire se lit et les ressources se réemploient après le sémaphore que le noyau signale une fois les caches réécrits (`KnownGpuTick`), inchangé. Au banc, 0064 à 0066 ensemble (A/B la même nuit, mêmes conditions, deux parties chacun) : 6,74-6,78 → 6,67-6,85 images/s au Jardin céleste d'*Astro Bot* — rien de mesurable : le fil des commandes n'y est pas le goulot (50 % d'un cœur dans le jardin), ces refontes comptent où il sature (*KH3*, *Tekken 8*, le téléphone).

**0065 — les écritures GPU en attente dans un vecteur trié** (2026-11-09, journal 488, `#650` ; commit `gameflex 0065` : nouveau `cache/pendingGpuWrites.h/.cpp`, `cache/bufferCache.h/.cpp`). Chaque lecture d'une table de ressources demandait si son mot tombe dans une plage que le GPU peut encore écrire ; ces plages étaient un `std::map` par adresse de départ, parcouru depuis la première plage assez longue pour atteindre le mot (la plus longue jamais vue fixait cette distance) et, pour les questions sur une plage, depuis le début : 7 % du fil des commandes (le parcours et la marche de l'arbre). `PendingGpuWrites` les garde triées et disjointes (les plages qui se recouvrent ou se touchent fusionnent, avec le tick le plus récent) : chaque question est une recherche dichotomique. Mesuré avec 0064 et 0066 : voir 0064 ; `PendingGpuWrites::Find` pèse 2,4 % du fil (la dichotomie à chaque lecture SRT), contre 7 % pour l'ancien parcours.

**0066 — les textures retrouvées une fois par descripteur** (2026-11-09, journal 488, `#650` ; commit `gameflex 0066` : `cache/textureCache.h/.cpp`, `pipeline/descriptors.cpp`, `render.h`). Pour chaque texture de chaque dessin, `ResolveTexture` décodait le descripteur, calculait la disposition tuilée de l'image (`ImageInfo::UpdateSize`) et cherchait dans le cache page par page (`FindImagesInRegion`, `SameBacking`, la résolution des recouvrements) : 12 % du fil des commandes, pour des liaisons qui se répètent d'image en image. La liaison trouvée pour un descripteur et une ressource de shader est gardée avec la génération du cache de textures, qui avance à chaque image enregistrée ou libérée : tant qu'elle n'a pas bougé, et que l'image trouvée était seule sur sa mémoire, le même descripteur lie la même image, et seul ce que `FindImage` fait une fois l'image en main est refait (le toucher LRU, la matérialisation d'un effacement de couleur en attente). Les descripteurs de tas d'images dépendent de ce qui est projeté : résolus à chaque fois. Mesuré avec 0064 et 0065 : voir 0064 ; les textures passent de 12 à 8 % du fil (le cache se vidait trop souvent : 0068).

**0067 — la soumission grossit avec l'avance du GPU** (2026-11-09, journal 488, `#650` ; commit `gameflex 0067` : `commandScheduler.cpp`). Le 0062 nourrissait le GPU par petits tampons dès qu'il n'en avait qu'un en cours ; `vkQueueSubmit` coûtait 17 % du fil des commandes (52 soumissions par image d'*Astro Bot*, ~0,5 ms chacune : un appel système et la marche du pilote sur chaque tampon référencé), et chaque passage d'un tampon au suivant 0,6 ms au GPU. Un petit tampon ne part que si le GPU est à sec ; tant qu'il a du travail en file, le tampon grossit jusqu'à 2 048 commandes ; à la frontière d'une liste du jeu, il part si le GPU est à sec ou s'il n'a qu'un tampon en vol et qu'au moins 256 commandes sont prêtes. Au jardin : 6,83 images/s (0066 : 6,67-6,85), GPU 85 % inchangé.

**0068 — une liaison de texture survit aux images enregistrées ailleurs** (2026-11-09, journal 488, `#650` ; commit `gameflex 0068` : `cache/textureCache.h/.cpp`, `pipeline/descriptors.cpp`, `render.h`). Le cache du 0066 se vidait à chaque image enregistrée ou libérée, où qu'elle soit. Le cache de textures tient une génération par bloc de 1 Mio (hachée, 65 536 compteurs), avancée pour les blocs sous une image enregistrée ou libérée ; une liaison gardée porte la somme sur les blocs de la mémoire qu'elle décrit et reste juste tant que la somme n'a pas bougé. Avec 0069, la fourche finale au jardin : 6,87 images/s, GPU 85 %.

**0069 — les transferts ordonnés avec ce qui les entoure** (2026-11-09, journal 488, `#650` ; commit `gameflex 0069` : `renderer/guestSync.h/.cpp`). L'exception à « la synchronisation suit le jeu » : *Clair Obscur* perdait le GPU (`ErrorDeviceLost`, `ring comp_1.2.1 timeout`, remis par le noyau) à 160-210 s avec 0061 seul comme avec tout, jamais avec le Kyty d'avant ; la bissection au banc a désigné les barrières retirées autour des transferts : « transferts seuls » tient 330 s à 13,7 images/s, « calculs seuls » plante à 213 s, les deux ensemble tiennent à 13,2. Une copie ou un remplissage attend les écritures de shaders qui le précèdent, deux transferts sur les mêmes octets restent ordonnés, la commande qui suit un transfert l'attend ; les dessins suivent toujours les attentes du jeu. Le jeu remplit ses compteurs par DMA 6 500 fois par seconde et les lit depuis ses shaders sans attente que le processeur de commandes décode : tant que ce paquet n'est pas trouvé, l'ordre est imposé. *Clair Obscur* : tient 330 s à 15,4 images/s (0060 : 11,5 ; +34 %), même image ; *Astro Bot* au jardin : 6,87 images/s.

**0070 — un pixel sur quatre là où l'image fait deux fois sa fenêtre** (2026-11-09, journal 490, `#650` ; commit `gameflex 0070` : `emulatorConfig.h/.cpp`, `main.cpp`, `vulkanWindow.cpp`, `graphicContext.h`, `pipeline/shaders.cpp`, `dynamicState.h/.cpp`). Le réglage « Ombrage réduit » de la fiche de Kyty (`--coarse-shading`, `KYTY_COARSE_SHADING`, actif par défaut) : `VK_KHR_fragment_shading_rate` en 2×2 pour les dessins dont la fenêtre fait au moins deux fois la hauteur de la fenêtre de Kyty, la taille à laquelle l'image est montrée ; les dessins plus petits restent exacts. Sans le réglage, l'extension n'est pas activée et les pipelines gardent leurs états dynamiques. *Astro Bot* au jardin, mémoire unique, scène 1920×1080 : 7,00 → 7,55 images/s, sans différence visible dans un flux 540p ; avec sa scène en 960×540, le seuil n'est pas atteint (8,61 → 8,63). Validé sur *Wukong* (28,9), *Tekken 8* (30, GPU 51 %), *Clair Obscur* (14,9, 330 s sans perte du GPU). La branche du téléphone le reçoit par une fusion (`gameflex-phone-2`).

**0071 — le fil des commandes dit où passe son temps** (2026-11-09, journal 491, `#654`, chantier 48 P0 ; commit `gameflex 0071` : `common/commandThreadProfile.h` (nouveau), `graphicsRun.cpp/.h`, `commandScheduler.h/.cpp`, `masterSemaphore.cpp`, `bufferCache.cpp`, `videoOut.cpp`, les étapes du dessin, `performanceOverlay.cpp`, `main.cpp`, `emulatorConfig`). Chaque instant du fil des commandes sous une seule cause (travail ou attente, avec son motif), si bien que les causes s'additionnent à la durée d'une image ; par image, les paquets par type, dessins, barrières, tampons et raisons de soumission, suspensions de label (écriture GPU en route, ou rien sur le GPU), sondages, mémoire Vulkan allouée ; chaque tampon horodaté sur le GPU (occupé, vide en attendant le processeur, vide avec du travail en file). Dans les détails du calque, et `--perf-log <secondes>` l'écrit dans le journal (`[perf]`). La ligne compacte « CPU waiting on GPU », qui additionnait plusieurs fils, montre désormais les attentes du seul fil des commandes. *Astro Bot* au jardin : 116 ms par image, le fil attend des labels 47 ms (300 allers-retours avec le GPU), travaille 66 ms ; le GPU travaille 84 ms et reste vide 31 ms ([rapport](../../docs/reports/2026-11-09-chantier-48-p0/README.md)). Livré sur la dev (`0056bcd4`, l'ancienne en `-p70` sur Gamebox).

**0072 — une attente du jeu sur la valeur d'un shader continue derrière une barrière** (2026-11-09, journal 492, `#654`, chantier 48 P1 ; commit `gameflex 0072` : `graphicsRun.cpp`, `cache/bufferCache.h/.cpp`, `common/commandThreadProfile.h`). Au jardin d'*Astro Bot*, la file graphique attend environ neuf fois par image un drapeau que son travail de calcul pose à 1 : à chaque fois le fil soumettait, puis sondait jusqu'à ce que le GPU l'ait écrit, 35 ms par image où le GPU et le fil se relaient. Ce calcul est enregistré avant, sur la même file Vulkan : le GPU exécute le flux dans l'ordre, et une barrière suffit à ce que tout ce qui suit l'attente passe après lui. Une adresse gagne la confiance après quatre attentes terminées sur la valeur attendue ; chaque attente acceptée sur confiance est vérifiée, et une erreur révoque l'adresse pour de bon. Le calque compte ces attentes (« trusted waits »).

**0073 — les écritures GPU en route expirent une fois par tampon terminé** (2026-11-09, journal 492 ; commit `gameflex 0073` : `cache/pendingGpuWrites.h/.cpp`, `cache/bufferCache.h/.cpp`). Les listes d'écritures en route ne se parcourent plus à chaque question, seulement quand le GPU a fini un nouveau tampon.

**0074 — une liaison de texture gardée est vérifiée contre son image** (2026-11-09, journal 492 ; commit `gameflex 0074` : `cache/textureCache.h/.cpp`, `pipeline/descriptors.cpp`). *Wukong* s'arrêtait dès son chargement avec 0072 (« TextureCache: texture requires rediscovery before final acquisition ») : le cache des liaisons de 0066 et 0068 rendait une liaison dont l'image avait été désinscrite ou devait être reliée. Le cache ne la rend plus que si son image est inscrite, sans profondeur jointe et sans reliaison due. Défaut latent depuis 0066, révélé par le nouvel ordre des attentes.

*(Retiré par 0103 le 2026-11-24, avec 0063 et 0098.)* **0075 — un mot de table révoqué regagne la confiance** (2026-11-09, journal 492 ; commit `gameflex 0075` : `cache/bufferCache.h/.cpp`). Une fois les attentes de drapeaux levées, le fil attendait 33,6 ms par image le GPU pour lire une table de ressources : un compteur de lumières d'*Astro Bot* change une fois au chargement (4, puis 6 pour de bon), et la spéculation de 0063 l'avait révoqué à jamais. La confiance revient après deux fois plus d'attentes inchangées que la fois précédente ; seule la cinquième différence révoque le mot.

*(Sa part des mots de table est retirée par 0103 le 2026-11-24 ; celle des attentes du jeu reste.)* **0076 — les prédictions se vérifient depuis la liste de celles qui attendent** (2026-11-09, journal 492 ; commit `gameflex 0076` : `cache/bufferCache.h/.cpp`). La vérification parcourait toutes les adresses jamais vues ; le jeu tourne sur un anneau de drapeaux, et la carte ne fait que grandir : 21 % du fil des commandes au profil, le décodage PM4 passé de 2 à 19 ms par image. Les vérifications parcourent maintenant la seule liste de celles qui attendent. *Astro Bot* au jardin : décodage 19 → 1,5 ms par image, 9,36 → 9,75 images/s.

**0077 — une attente acceptée lit son drapeau là où elle est dans le flux** (2026-11-09, journal 492 ; commit `gameflex 0077` : `cache/bufferCache.h/.cpp`). La vérification de 0072 lisait le drapeau en mémoire une fois le travail de l'écrivain fini, parfois longtemps après, quand le jeu l'avait déjà remis à 0 : les trois drapeaux les plus attendus d'*Astro Bot* (file graphique, un par image d'un anneau de trois) étaient révoqués pendant le chargement, et chacune de leurs attentes vidait le GPU, ~40 ms. À chaque attente acceptée, le GPU copie désormais le drapeau, derrière une barrière, dans un petit tampon lisible par le processeur, à la place de l'attente dans le flux : la valeur que le processeur de commandes aurait vue. La vérification lit cette copie une fois le tampon fini ; 1 024 emplacements, et une attente qui les trouve tous pris se suspend comme avant. *Astro Bot* au jardin : 9,75 → 12,08 images/s, le GPU occupé 98 %, vide 0,9 ms par image en attendant le processeur (20 avant), 7 tampons soumis par image (32 avant), même image ([rapport](../../docs/reports/2026-11-09-chantier-48-p1/README.md)). Avec 0072 à 0076, livré sur la dev (`08ee6389`, l'ancienne en `-p71` sur Gamebox) ; validé sur *Wukong* (29,98), *Tekken 8* (30), *Clair Obscur* (14,72, 330 s sans perte du GPU).

**0078 — écarté** (2026-11-09, journal 492) : la spéculation des mots de table sans limite de plage. *Clair Obscur* n'y gagnait que dans le bruit, et un mot d'une grande plage s'est trompé cinq fois avant d'être révoqué ; le commit reste sur une branche locale de la fourche, `essai-0078` ([rapport de P1](../../docs/reports/2026-11-09-chantier-48-p1/README.md), §4).

**0079 — les écritures GPU en route se cherchent derrière un filtre de blocs de 64 Kio** (2026-11-09, journal 493, `#654`, chantier 48 P2 ; commit `gameflex 0079` : `cache/pendingGpuWrites.h/.cpp`). Chaque mot lu dans une table de ressources demande si le GPU peut encore l'écrire : une recherche binaire dans les plages en route. Depuis que le GPU travaille en même temps que le fil (0077), un millier de labels restent en vol, et cette recherche, mot après mot, prenait 10 % du fil au jardin d'*Astro Bot* (profil `perf`). Un bit par bloc de 64 Kio que touche une plage, refait quand des plages expirent, répond à la plupart des mots sans la recherche. Tables de ressources : 17,2 → 11,1 ms par image.

**0080 — les opérations différées n'interrogent le pilote que si le mot de progression du GPU les dit finies** (2026-11-09, journal 493 ; commit `gameflex 0080` : `commandScheduler.cpp`, `masterSemaphore.h`). `PopPendingOperations` tourne à chaque dessin et demandait au pilote où en est le GPU (un appel système) un dessin sur seize tant que l'opération la plus ancienne n'était pas sue finie : 1,6 % du fil pour rien quand le GPU est derrière. Il ne le demande plus que lorsque le mot que le GPU écrit à la fin de chaque tampon (0064) la dit finie ; le sémaphore décide toujours. Sans ce mot, un appel sur seize comme avant.

**0081 — un dessin qui reprend le précédent garde ses cibles de couleur** (2026-11-09, journal 493 ; commit `gameflex 0081` : `colorRenderTarget.cpp`, `render.h`, `renderDraw.cpp`, `renderCompute.cpp`, `cache/textureCache.h/.cpp`, `cache/bufferCache.h/.cpp`, `guest_gpu/hardwareContext.h`). Au jardin, 98,7 % des dessins reprennent les cibles du précédent (diagnostic), et trouver une cible, la toucher et vérifier ses effacements de métadonnées coûtait 6,5 % du fil à chaque dessin. Un emplacement garde la cible que le dessin précédent a trouvée ; un dessin la reprend telle quelle quand rien d'autre que des écritures de registres n'est venu entre les deux : le même tampon de commandes, les mêmes registres (comparés champ par champ), aucune image inscrite ou retirée (`TextureCache::Epoch`), aucun remplissage ni copie (`BufferCache::Transfers`), aucun calcul ni dessin consacré à une opération d'image. Un essai qui gardait l'image trouvée dans une table (sans sauter le toucher et les métadonnées) ne gagnait que 0,8 ms ; il est écarté. Cibles : 6,1 → 3,3 ms par image.

**0082 — un étage qui reprend le dessin précédent garde ses textures et ses échantillonneurs** (2026-11-09, journal 493 ; commit `gameflex 0082` : `pipeline/descriptors.h/.cpp`). 80 % des étages de sommets et 55 % des étages de pixels reprennent le programme et les descripteurs d'image et d'échantillonneur du dessin précédent. Aux mêmes conditions que 0081, `PrepareBindings` reprend les images, leurs vues et les échantillonneurs tels quels et les lie pour ce dessin ; `RebindImages` garde leurs vues, et un étage dont une image doit être retrouvée se résout en entier au dessin suivant. Textures : 12,0 → 6,2 ms par image.

**0083 — un dessin qui reprend le précédent garde sa cible de profondeur** (2026-11-09, journal 493 ; commit `gameflex 0083` : `depthRenderTarget.cpp`, `render.h`, `guest_gpu/hardwareContext.h`). Comme 0081 : la description et l'image de la profondeur ne dépendent que des registres de profondeur ; les tests de profondeur et de pochoir se relisent à chaque dessin.

**0084 — un programme essaie d'abord le module qu'il a trouvé la dernière fois** (2026-11-09, journal 493 ; commit `gameflex 0084` : `pipeline/pipelineCache.h/.cpp`). `FindModule` comparait la spécialisation d'un dessin à chaque module de son programme, 1,2 % du fil ; les dessins consécutifs d'un programme veulent presque toujours le même. Rien de mesurable au jardin. Avec 0079 à 0083, livré sur la dev (`7e6db46f`, 0077 en `-p77` sur Gamebox) : au jardin d'*Astro Bot*, le fil des commandes travaille 41 ms par image au lieu de 61, 7,9 µs par dessin au lieu de 11,7, même image ; validé sur *Wukong* (29,98), *Tekken 8* (30) et *Clair Obscur* (14,77, sans perte du GPU) ([rapport](../../docs/reports/2026-11-09-chantier-48-p2/README.md)).

**0085 — un accès indexé aux registres passe par un tableau local** (2026-11-09, journal 495, `#654` ; commit `gameflex 0085` : `frontend/translate/Control.cpp`, `Translator.h`, `ir/ShaderIR.h`, `ValueOpcodes.inc`, `backend/spirv/spirvEmitterMemory.cpp`, `spirvEmitterInternal.h`, `spirvEmitterModule.cpp`, `spirvEmitterProgram.cpp`, `spirvEmitterInstructions.h` ; les tests dans le commit suivant). `V_MOVRELS_B32` lisait `VGPR[base + M0]` en comparant M0 à chaque registre de la base jusqu'au dernier du shader, `V_MOVRELD_B32` réécrivait chacun d'eux par une sélection : ~2 500 comparaisons et autant de sélections par sommet dans la végétation d'*Astro Bot*, dont RADV gardait les masques dans des registres scalaires qu'il devait déborder. Les registres restent des valeurs SSA ; un accès indexé y dépose ceux qu'il peut atteindre (`VgprIndexBegin`, `VgprIndexPut`), puis lit l'élément que M0 désigne (`VgprIndexGet`) ou l'écrit et relit les registres (`VgprIndexSet`, `VgprIndexTake`). Le SPIR-V passe par un tableau local en morceaux d'au plus 64 registres : RADV garde un tableau de 256 octets au plus en registres, un accès indexé y devient un arbre binaire de branchements, et met un plus grand en mémoire de travail. Juste pour tout index. Deux formes antérieures, qui gardaient les registres eux-mêmes dans un tableau, ont fait remettre le GPU à zéro (`EliminateReadLane` ne voyait plus un `V_READLANE` qui relit un `V_WRITELANE`, une lecture de voie qu'une vague incomplète peut ne pas avoir) : branches locales `essai-0085` et `essai-0085-parties`. Au jardin d'*Astro Bot*, **12,06 → 15,95 et 16,06 images/s**, GPU 81 → 61,4 ms par image, image identique ; *Tekken 8* au menu 18,80 → 21,47, *Clair Obscur* 14,77 → 15,65, *Wukong* 30, sans perte du GPU. Un shader concerné compile ~27 % plus longtemps chez RADV, une fois par cache. Banc de tests : `--movrel-compile-only` (sans GPU) et `--movrel-only` (sur le GPU) ([rapport](../../docs/reports/2026-11-09-chantier-48-p3/README.md), §6).

**0086 — une lecture qui ne peut pas fauter part sans condition** (2026-11-09, journal 496, `#654` ; commit `gameflex 0086` : `backend/spirv/spirvEmitterMemory.cpp`, `spirvEmitterInternal.h` ; le banc de tests dans le commit suivant). Sur un périphérique dont `robustBufferAccess2` arrondit les plages à plus d'un octet (RADV : 4), Kyty teste lui-même les bornes du jeu, et entourait chaque lecture de tampon d'un branchement : « si dans les bornes et voie active, lire, sinon 0 ». ACO devait alors attendre chaque lecture avant la suivante (l'autre côté écrit 0 dans le même registre), recharger son descripteur dans chaque branche, et ne pouvait pas élargir deux lectures voisines : un `s_buffer_load_dwordx4` du jeu donnait quatre branchements, quatre descripteurs et quatre attentes. Un tampon de descripteurs ne peut pas fauter (Kyty exige `robustBufferAccess` et `nullDescriptor`, un tampon absent est un descripteur nul, chaque emplacement lu est écrit à chaque dessin) : la lecture part sans condition et la même condition choisit sa valeur ou le défaut (`EmitReadOrDefault`), le jeu lit exactement les mêmes valeurs. Les lectures scalaires et les lectures brutes ou formatées des tampons de descripteurs passent par là ; les adresses physiques (BDA, tampons indirects), LDS, GDS, scratch, atomiques, écritures et lectures cohérentes gardent leur branchement. Pendant une telle lecture, les voies que le jeu n'active pas adressent `UINT32_MAX`, hors de toute liaison (`EmitterState::read_lanes`, dans `ByteAddress`) : le matériel rend 0 sans toucher la mémoire, sans quoi une boucle dont les voies sortent une à une lisait pour les voies éteintes (un dessin plein écran d'*Astro Bot* 1,12 ms au lieu de 0,56-0,98 dans une première forme). Au jardin d'*Astro Bot*, **15,95 et 16,06 → 19,17 et 19,87 images/s** (première forme 19,63 et 19,92) ; *Tekken 8* au menu 21,47 → 22,51, *Clair Obscur* 15,65 → 16,37 ; *Wukong*, *FF7 Remake* et *KH3* au plafond de 30, avec moins de GPU ; images identiques, mêmes lectures entre voies dans les 453 modules communs du jardin, sans perte du GPU. Un pipeline compile plus longtemps à froid, une fois par cache. Banc de tests : `--compile-only [n]` compile et valide sans GPU tous les cas nommés ([rapport](../../docs/reports/2026-11-09-chantier-48-p3/README.md), §7).

**0087 — une lecture après une lecture ne prend pas de barrière ; une profondeur en lecture seule n'écrit rien** (2026-11-10, journal 497, `#654` ; commit `gameflex 0087` : `graphicContext.h`, `renderer/image/image.cpp`, `renderer/context.cpp`, `renderer/depthRenderTarget.h`, `renderer/renderDraw.cpp`). `Image::GetBarriers` posait une barrière dès que le masque d'accès changeait, même d'une lecture à une autre dans la même mise en page, et chaque barrière attendait tous les étages graphiques et de calcul ; une profondeur liée en lecture seule déclarait aussi une écriture (son enregistrement était toujours `STORE`). Au jardin d'*Astro Bot*, une profondeur seulement lue, liée tour à tour comme profondeur et comme texture, prenait ~560 barrières et coupait ~350 passes par image (compteur côté processeur, rapport P3 §8). Un aspect en lecture seule s'enregistre avec `storeOp = NONE` (`DepthAttachmentWritableAspects`), et sa liaison est une lecture ; une barrière qui entre dans une lecture rend l'écriture visible à toutes les lectures de ses étages, l'état de l'image garde ces étages (`VulkanImageState::read_stages`), et une lecture suivante dans la même mise en page et ces étages ne prend aucune barrière ; le tas d'images apprend la sortie de l'état de lecture dès que ses accès comprennent la lecture shader. Au jardin, transitions 803 → 247, passes 407 → 150 par image, barrières 960 → 430, **19,5 → 20,0 images/s** ; *Tekken 8* au menu 22,5 → 23,2, *Clair Obscur* 16,4 → 16,6, *Wukong*, *FF7 Remake*, *KH3* au plafond, images identiques, sans perte du GPU ([rapport](../../docs/reports/2026-11-09-chantier-48-p3/README.md), §8).

**0088 — l'instrument de P4** (2026-11-10, journal 498, `#654`, chantier 48 P4.0 ; commit `gameflex 0088` : `common/commandThreadProfile.h`, `commandScheduler.h/.cpp`, `graphicsRun.h/.cpp`, `bufferCache.cpp`, `pendingGpuWrites`, `image.h/.cpp`, `descriptors.cpp`, `imageHeap.cpp`, `renderDraw.cpp`, `performanceOverlay.cpp`, `videoOut.h/.cpp`). Comme 0071 pour P0, des compteurs dans le calque et `--perf-log`, sans autre effet : la soumission en trois (début, fin, `vkQueueSubmit`), les fermetures d'image par cause et les tampons vides, `WaitFlipDone` avec ou sans affichage en cours, `Image::Transit` par chemin et appelant, les attentes de mots écrits par le GPU selon leur dernier écrivain, la profondeur des points de suspension, `DrawRenderState` construit. Au jardin d'*Astro Bot* : `vkQueueSubmit` 250 µs par appel, `Transit` sans effet 0,39 ms par image, `DrawRenderState` 1,66 ms ; *Clair Obscur* : 5 tampons vides et 2 `WaitFlipDone` sans affichage par image ([rapport P4](../../docs/reports/2026-11-10-chantier-48-p4/README.md), §1).

*(0089 est retiré au rebasage du 2026-11-23 : l'éditeur le fait, `1b7ea368`.)* **0089 — le cache du pilote s'enregistre dans un fil à part** (2026-11-10, journal 498 ; commit `gameflex 0089` : `pipeline/pipelineCache.h/.cpp`). Toutes les cinq minutes, le fil des commandes lisait ~40 Mo hors du pilote (`vkGetPipelineCacheData`), les hachait et les écrivait : 150-280 ms entre deux images dans une partie d'*Astro Bot*. L'enregistrement périodique part dans un `std::async`, un à la fois (le cache du pilote est synchronisé de lui-même) ; le drapeau est atomique, effacé avant la lecture ; l'arrêt attend un enregistrement en cours.

**0090 — la file de Kyty en priorité basse** : essayée le 2026-11-10 (`VK_KHR_global_priority`, `eLow`) pour la capture de streamex qui attend derrière le travail de Kyty ; sans effet mesurable, écartée, aucun commit ([rapport P4](../../docs/reports/2026-11-10-chantier-48-p4/README.md), §2).

**0091 — le cache de shaders survit aux versions qui ne touchent ni les shaders ni les pipelines** (2026-11-10, journal 498 ; commit `gameflex 0091` : `src/generate_version.cmake`, `pipeline/pipelineSerialization.cpp`). L'en-tête du cache portait, en plus de l'empreinte des sources de 0032, la révision de Kyty (ajoutée par 0016 pour Box64) : chaque livraison jetait le cache de chaque compte, et la première partie recompilait tout en sautant les dessins qui attendent. La révision ne compte plus qu'à défaut d'empreinte, avec la date de l'exécutable ; l'empreinte se limite au recompilateur (`shader/`), à `host_gpu/renderer/pipeline/` et aux en-têtes des cibles de rendu qu'il inclut. La remise de l'empreinte de 0034 disparaît (aucun cache d'avant ne peut plus correspondre). Les caches repartent de zéro une dernière fois avec 0091.

**0092 — pas de soumission qui ne nourrit rien** (2026-11-10, journal 498, chantier 48 P4.1 ; commit `gameflex 0092` : `guest_gpu/graphicsRun.cpp`, `renderer/commandScheduler.h/.cpp`, `presentation/videoOut.h/.cpp`). Un point de suspension dont le tampon est vide, et qu'aucune opération n'attend, rend la main au jeu après le travail déjà soumis (`DeferPriorityOperationOnSubmitted`) au lieu de soumettre un tampon vide ; `WaitFlipDone` ne soumet que si un affichage du tampon est en cours, la file d'affichage appelant la soumission hors de son verrou quand elle doit attendre. *Clair Obscur* : 38,2 → 32,3 soumissions par image, plus aucun tampon vide, cadence 16,8 (16,6 sous 0087) ; jardin 20,1 avec la capture ; *Tekken 8* au même écran 22,6 ; *Wukong*, *FF7 Remake* (29,5, GPU 70 %), *KH3* (30,5, GPU 54 %) au plafond, images identiques, sans perte du GPU. Avec 0088, 0089 et 0091, livré sur la dev (`7158f175`, 0087 en `-p87` sur Gamebox) ([rapport P4](../../docs/reports/2026-11-10-chantier-48-p4/README.md), §3).

**0093 — le test de voie du prologue NGG est vrai** (2026-11-10, journal 503, chantier 48 P4, pièce 1 ; commit `gameflex 0093` : `ir/passes/ConstantPropagation.h/.cpp`, `ShaderRecompiler.cpp`, `ir/passes/Tessellation.cpp`, `tests/ShaderRecompilerComputeTests.cpp`). Le prologue NGG d'un shader de sommets refait de `s3` (le nombre de voies que Kyty donne) l'EXEC `-1 >> ((K − s3) & 63)`, que Kyty traduisait en un test de bit par voie : chaque écriture de registre qui suivait devenait une sélection, et la végétation d'*Astro Bot* passait de peu la limite des six vagues (256 registres). En wave64 et à l'étage des sommets seulement, ce test est rendu vrai quand le compte est exactement le `s3` d'entrée (ou `s3 & m`, les six bits bas de `m` à 1, K multiple de 64) ; un compte calculé par le jeu ou un `s3` réécrit gardent leur test. Au jardin, le GPU passe de 46,5 à 38,2 ms par image (la végétation de 3,1 à 1,7 ns par sommet, 168 registres, 6 vagues) ; *Clair Obscur* 16,8 → 17,9 images/s, *Tekken 8* 22,6 → 24,0, les jeux au plafond avec un peu moins de GPU, images identiques ([rapport](../../docs/reports/2026-11-10-chantier-48-p4/README.md), §7 et §9). Le jardin reste à ~21 : le fil des commandes borne. Le magasin de shaders change d'empreinte. Livré sur la dev le 2026-11-10 (0092 sur Gamebox en `-p92`).

*(0095 est révisé au rebasage du 2026-11-23 : les cibles ne sont plus dans l'état, l'éditeur les remet à zéro lui-même ; et `vertex_info[0]` repart à zéro à chaque dessin, l'éditeur ayant retiré cette remise à zéro de ses préparateurs, `8c1db95c`.)* **0095 — l'état du dessin construit une fois** (2026-11-11, journal 509, chantier 48 P4.4 ; commit `gameflex 0095` : `renderer/render.h`, `renderer/renderDraw.cpp`, `common/commandThreadProfile.h`). Chaque dessin construisait sur la pile un `DrawRenderState` de 17 Ko ; il vit dans le `RenderExecutor` et chaque dessin le remet en état (profondeur, étage de pixels, petits champs ; la tessellation seulement après un dessin tessellé). 320-450 → 30-43 ns par dessin, le fil gagne ~1 ms par image au jardin, 0,66 ms dans *FF7 Remake* ; aucune image par seconde gagnée au PC, images identiques ([rapport](../../docs/reports/2026-11-10-chantier-48-p4/README.md), §13). L'empreinte du magasin de shaders ne change pas. Livré sur la dev le 2026-11-11 (0093 sur Gamebox en `-p93`). La branche `essai-0094` (l'instrument de P4.5, §11) n'est pas fusionnée.

**0097 — l'avance aux points de suspension, un réglage par jeu** (2026-11-11, journal 516, chantier 48 P4 ; commit `gameflex 0097` : `guest_gpu/graphicsRun.cpp/.h`, `common/commandThreadProfile.h`, `presentation/performanceOverlay.cpp`, `tests/ShaderRecompilerComputeTests.cpp`). `KYTY_SUSPEND_POINTS_AHEAD` (1 à 16, lu au démarrage du fil GPU) : combien de `sceAgcSuspendPoint` un jeu peut avoir d'avance sur le GPU ; 1 par défaut, le comportement de 0095 pour tous les jeux ; au-delà, les images restent dans l'ordre entre les files (les époques de 0096). Le paramètre « Avance sur le processeur graphique » de la fiche ; le correctif de *Clair Obscur* (`patches/ps5/PPSA17599/settings.json`) le met à 8. Pas global : *Astro Bot* ne démarre plus à 2 (§14).

*(Retiré par 0103 le 2026-11-24 : un raté y enregistrait un dessin avec une ressource fausse.)* **0098 — les mots stables des grandes tables lus d'avance** (2026-11-11, journal 516 ; commit `gameflex 0098` : `renderer/cache/bufferCache.cpp/.h`, `common/commandThreadProfile.h`). La spéculation SRT (0063) ne touchait que les plages de 256 octets au plus ; une grande plage lit d'avance les mots dont la mémoire tient la valeur établie, avec la confiance par mot et la vérification après coup qui existaient. *Clair Obscur* : `wait GPU SRT` 8,0 → 5,8 ms par image, 0 raté ; 18,2 → 19,2 images/s, 20,1 avec 8 points d'avance ; les autres jeux inchangés, images identiques ([rapport](../../docs/reports/2026-11-10-chantier-48-p4/README.md), §16). Livrés sur la dev le 2026-11-11 (0095 sur Gamebox en `-p95`). **Construire sans arbre périmé** : le premier binaire de 0098 venait d'un `build/` incrémental où deux tailles de `g_events` coexistaient (ODR) ; la construction de la dev part d'un `build/` vidé.

**0099 — la souris est le pavé tactile, sans le mode du pavé** (2026-11-17, journal 709, `#762` ; commit `gameflex 0099` : `presentation/window/hostInput.cpp`, `libs/controller.cpp`). GameFlex joue le pavé de la PS5 par la souris, comme celui de shadPS4 : la surface de la manette à l'écran place le pointeur dans la fenêtre, tient le bouton gauche pendant qu'un doigt est posé et presse le droit pour un clic (`PlayStation4.jsx`). Kyty n'en lisait rien : hors du mode « pavé tactile » (F6), les deux boutons de la souris se perdaient, et ce mode ne peut pas rester allumé dans un flux (il dessine un curseur sur le jeu et garde le calque actif). Le bouton gauche pose le doigt de la souris où est le pointeur, F6 ou pas, et le pointeur le déplace ; le bouton droit clique le pavé ; un contact n'est plus un clic (un doigt de l'hôte allumait `PAD_BUTTON_TOUCH_PAD` avec son contact) : les touches TouchPad (Retour arrière, Tab, celle du keymap) le pressent elles-mêmes. Un keymap qui lie un bouton de la souris le garde ; la souris sur le stick droit (F7) laisse le bouton gauche hors du pavé. Un seul doigt, au joueur du clavier (le premier par défaut). Éprouvé sur la dev (*Astro Bot*, [journal](../../docs/reports/2026-11-17-kyty-pave-tactile/journal-kyty-0099.txt)) : le jeu lit le contact, sa position et le clic. Construction incrémentale sur le `build/` qui avait produit 0098 (seuls deux `.cpp` changent, aucun en-tête). L'empreinte du magasin de shaders ne change pas. Livré sur la dev le 2026-11-17 (0098 sur Gamebox en `-p98`) ; téléphone par fusion `54976526`, non construit.

**0100 — un shader de pixels ou de maillage wave32 tourne dans une vague de 32** (2026-11-23, journal 807, `#655` ;
commit `gameflex 0100` : `host_gpu/graphicContext.h`, `presentation/window/vulkanWindow.cpp`,
`renderer/pipeline/shaders.cpp`, `renderer/pipeline/pipelineCache.cpp`). Sur AMD, le sous-groupe de l'hôte fait 64 voies
par défaut : un programme wave32 de pixels ou de maillage y partageait son sous-groupe avec une autre vague. Le
recompilateur lit le scrutin d'une vague de 32 dans son premier mot : les voies 32 à 63 prenaient les bits des voies 0
à 31, et scrutins, lectures de voie et réductions mêlaient deux vagues. Là où l'appareil permet d'imposer une taille à
l'étage (`requiredSubgroupSizeStages` ; le 780M y met les pixels et les maillages, `stages=0xf0`), le pipeline impose la
taille de la vague, et le `host_subgroup_size` du maillage suit. Repris de Kyty U59 (la couche GPU du port AstroHybrid :
`shaders.cpp`, `DeviceCompat::GraphicsSubgroupSize`), sans son repli `KYTY_WAVE32_CLUSTERS`, inutile sur le 780M. Le
journal le dit au démarrage (`Vulkan subgroup: a wave32 pixel shader requires 32, a wave32 mesh shader 32`). Au banc de
démarrage contre le rebasage seul : *FF7 Remake*, *KH3* et *Wukong* identiques au pixel près ; *Clair Obscur*, *Tekken 8*
et *Neptunia* justes, à d'autres instants de leur introduction ; *Astro Bot* s'arrête au même endroit sans son correctif
de jeu ; écran-titre d'*Astro Bot* rendu avec son correctif, à 60 images/s. **L'empreinte du magasin de shaders change**
(`renderer/pipeline/` en fait partie) : le premier lancement de chaque jeu recompile. La bannière sans texte d'*Astro Bot*
reste à voir en vraie partie : le banc ne sait pas sauver un robot. Téléphone par fusion `f399570d`, non construit (sur
Turnip, l'étage des pixels ne figure peut-être pas dans `requiredSubgroupSizeStages` : à lire au premier lancement).

**0101 — un remappage de la mémoire unique attend sur le GPU, pas sur le fil de commandes** (2026-11-24, journal 819,
chantier 79 ; commit `gameflex 0101` : `renderer/cache/bufferCache.cpp/.h`, `renderer/commandScheduler.cpp/.h`,
`renderer/render.h`). Avant de relier une plage de la mémoire du jeu (`BindUnifiedPieces`, une liaison creuse), le fil de
commandes vidait le GPU (`Finish`) dès que la plage avait des vues que le GPU pouvait encore lire, puis attendait la
liaison elle-même sur une barrière (`waitForFences`). Pendant ce temps, le GPU n'avait rien à faire. Le travail déjà
enregistré est maintenant soumis, la liaison attend son tour sur la chronologie maîtresse, et signale une chronologie à
elle, que chaque soumission suivante attend (`WaitInLaterSubmits`, d'où `MaxSemaphores` à 4). *Wukong*, relevé de Kyty
(`--perf-log 10`) : au chargement, l'attente `wait GPU remap` faisait 110, 14, 12 et 8 ms par image sur des fenêtres de
10 s, et quelques dixièmes en régime établi ; elle est à zéro partout. Sans effet sur le téléphone : 0001 y coupe la
mémoire unique.

**0102 — le cache de tampons se souvient des plages que couvrent ses vues, jusqu'à ce qu'elles changent** (2026-11-24,
journal 819, chantier 79 ; commit `gameflex 0102` : `renderer/cache/bufferCache.cpp/.h`). `UnifiedWindow` parcourait la
table ordonnée des vues de la mémoire unique pour chaque tampon de chaque dessin (13 % du fil de commandes de *Wukong*
sous `perf`), alors que la réponse ne change que quand les vues changent. 1024 cases retiennent les dernières plages
trouvées, avec la génération des vues ; `BindUnifiedPieces` avance la génération. Seul, le même cache ne gagnait rien (le
fil et le GPU s'attendaient l'un l'autre, [rapport](../../docs/reports/2026-11-24-kyty-shaders-et-fil-de-commandes/README.md)) ;
avec 0101, si. *Wukong*, même trajet et mêmes instants, 100 s de régime établi : 40,0 à 41,0 images/s → **41,8 à
42,2** ; le poste `buffers` du fil de commandes 4,47 → 3,05 ms par image ; le GPU en attente du processeur 4,70 → 3,55 ms
par image ; le fil de commandes 73 → 70 % d'un cœur. *Clair Obscur* 17,0 → 17,6, *FF7 Remake* (720p) 47,6 → 47,4,
*Astro Bot* (carte des galaxies, GPU à 99 %) 37,0 → 36,9 : images justes, aucune perte du GPU. L'empreinte du magasin de
shaders ne change pas (ni `shader/`, ni `renderer/pipeline/`) : les caches des joueurs restent bons.

**0101 et 0102 sont livrés sur la dev le 2026-11-24, puis retirés le même jour** (journal 820). Septième partie d'essai,
*Clair Obscur* avec ses caches, à l'écran-titre : le GPU se bloque (une file de calcul, celle des soumissions en gang,
puis la file graphique ; `MODE2 reset` du GPU entier). Le même blocage existe sans eux (*Wukong*, le 2026-11-15, et les 8
et 9 novembre) : rien ne prouve que 0101 en est la cause, rien ne prouve le contraire. Le Kyty d'avant est remis sur la
dev ; les deux patchs restent dans la série, à éprouver de nouveau une fois le blocage compris.

**0103 — les tables de ressources ne sont plus lues d'avance** (2026-11-24, journal 822 ; commit `gameflex 0103` :
`renderer/cache/bufferCache.cpp/.h`, `common/commandThreadProfile.h`). Décision du porteur (« on fait comme tu l'as
recommandé »). 0063 prenait en mémoire, sans attendre le GPU, un mot de table qu'il pouvait encore écrire, une fois ce
mot sorti inchangé de huit attentes ; 0098 l'étendait aux grandes plages. La valeur du GPU n'était vérifiée qu'après
coup : un raté, c'était un dessin **déjà enregistré avec une ressource fausse**. *Clair Obscur* en avait un à chaque
démarrage, *Astro Bot* 4 à 15 par partie, et l'un d'eux tombe juste avant le blocage du GPU du 2026-11-24 (l'écran-titre
de *Clair Obscur*). Ces mots attendent de nouveau le GPU (`FinishPendingGpuWritesUnder`) ; le code de 0063 et 0098 est
supprimé, avec ses trois compteurs du relevé (`SrtReadAhead`, `SrtHeld`, `SrtMissed`). Mesuré aux mêmes endroits :
*Clair Obscur* 17,6 → 17,1 images/s, *Astro Bot* (carte des galaxies) 36,9 → 36,7 ; plus aucun raté. La spéculation des
attentes du jeu (`FlagSpeculation`, 0072 et 0077) n'est pas touchée : elle place une barrière, et le GPU copie la valeur à
l'endroit de l'attente.

**0101, 0102 et 0103 livrés ensemble sur la dev le 2026-11-24** (journal 822), après quatre parties d'essai sans raté
ni blocage du GPU : *Wukong* 42,0 images/s en régime établi (40,2 avant), *Clair Obscur* 17,9 et 17,8 (17,0 avant), son
écran-titre passé deux fois, *Astro Bot* (carte des galaxies) 38,8 (37,0 avant). Construction propre (`build/` vidé :
0103 change la taille de `g_events`, le cas d'ODR de 0098). L'ancien binaire est gardé hors du dépôt ; téléphone pas
encore fusionné.

**0104 — une projection AMM automatique garde les pages déjà projetées ; un retrait AMM s'applique en retard**
(2026-11-28, journal 880, `#523` ; commit `gameflex 0104` : `kernel/memory.cpp`). *FF XVI* plantait trois à quatre
minutes après « Commencer », toujours sur un en-tête de son tas, lu ou écrit juste avant une limite de page
(`BackgroundJobExecutor00`, `ResourceThread0x`). Les sondes du [rapport](../../docs/reports/2026-11-28-ff16-nouvelle-partie/README.md)
ont montré deux choses : le jeu projette ses tampons voisins arrondis à 64 Kio, si bien que deux voisins partagent la page
de leur jonction (445 fois dans l'ouverture), et Kyty la remplaçait à la seconde projection ; puis ses tâches de fond
lisent et écrivent dans des blocs plusieurs minutes après que le jeu a retiré leur mémoire (sur la console, elles ont fini
depuis longtemps ; ici, une image émulée en dure plusieurs). Désormais :
- `MapAutomaticMemory` ne projette que les trous de sa plage : une page déjà projetée garde sa mémoire et son contenu ;
- un retrait (`UnmapAmmMemory`) enlève les projections automatiques qu'il contient entièrement, garde les pages d'une
  projection qu'il ne fait qu'atteindre, et ne s'applique que `KYTY_AMM_UNMAP_DELAY` secondes plus tard (900 par défaut ;
  deux minutes ne suffisaient pas), ou plus tôt, le plus ancien d'abord, quand la mémoire automatique manque ; ce que le
  jeu projette de nouveau entre-temps reste.

Au banc, *FF XVI* (nouvelle partie, mémoire unique) : 14 minutes sans plantage ni blocage du GPU — l'ouverture, le combat
des Primordiaux, puis Clive dans la grotte, qui répond aux commandes, à 13-14 images/s. Garder toute la mémoire retirée
(un essai) menait aussi plus loin, mais épuisait la mémoire automatique (12,2 Gio) à 571 s.

**0105 — le blanc SDR d'une sortie HDR vaut 100 nits, `KYTY_HDR_SDR_WHITE`** (2026-11-28, journal 880 ; commit
`gameflex 0105` : `shaders/gpu_video_out_overlay.frag`, `gpu_video_out_hdr10_to_sdr.inc`, `window/swapchain.cpp`).
Kyty montrait une sortie PQ sur un écran SDR avec 250 nits pour blanc : *FF XVI*, le seul jeu d'ici à sortir en HDR, y
était à un cinquième de la pleine luminosité (sa grotte jouable : 21/255 en moyenne). Le blanc est une constante poussée
au shader de sortie, 100 nits par défaut (31/255 au même endroit), réglable par `KYTY_HDR_SDR_WHITE` (10 à 10 000). Les
jeux qui sortent en SDR ne passent pas par cette conversion.

**0104 et 0105 livrés sur la dev le 2026-11-28** (journal 880) ; l'ancien binaire est gardé dans `cores/ps5/` sous le
nom `…-dfe0f3b-avant-0104` (un nom que l'image ne prend jamais). Téléphone pas encore fusionné.

**Le rebasage du 2026-11-28** (journal 882, [rapport](../../docs/reports/2026-11-28-ff16-nouvelle-partie/README.md#le-son-et-le-rebasage-sur-kyty-du-26-novembre)) :
nos commits rejoués sur `61db2f8`, 98 commits de l'éditeur plus loin (son `AudioOut2` et `ngs2` refaits, traducteur de
shaders, cache de résolutions). **Le grésillement de *FF XVI* disparaît** : un défaut toutes les 256 échantillons
(5,33 ms), mesuré 0,318 avant et 0,002 après dans le son pris au banc, au même endroit de la sauvegarde du porteur ;
le porteur le confirme en partie. Sur 88 commits, **83 restent** :
- **partis** : **0007** (l'éditeur lit maintenant les enregistrements choisis par le GPU par sa table affine ; notre
  lecture D16 indirecte détournait ce chemin et cassait son test `TestGpuSelectedBufferRecords`), **0038** (il crée le
  tas d'images avant le cache de pipelines, `832d6dac`), **0081**, **0082**, **0083** (son `ResolveCache`, `f38053e4`,
  garde la dernière cible de couleur et de profondeur et réutilise chaque image d'un dessin à l'autre) ;
- **fusionnés à la main** : 0021 (1 000 morceaux sans métadonnées PlayGo, son test réécrit), 0024, 0026
  (`ReadGuestMemory` de l'éditeur après nos écritures GPU attendues), 0037 (son `AppendCommandRecord`), 0045, 0066,
  0068, 0071, 0086, 0087, 0088, 0092, 0095, 0100, 0103, et 0104 (le cas PRT de l'éditeur, les pages données mappées
  sans remplacer sa réservation ; et un refus qui manquait : une projection automatique sur de la mémoire de pool
  échoue toute, comme avant) ;
- **0085 gardé tel quel** : l'éditeur a refait `V_MOVRELS` en recherche binaire sur M0, qui sélectionne toujours parmi
  tous les registres ; notre tableau local reste (*Astro Bot* 12 → 16 images/s) ;
- **0097 sur la règle de l'éditeur** (`cc817b66`) : un point de suspension se libère dès que le processeur de commandes
  l'a exécuté ; `KYTY_SUSPEND_POINTS_AHEAD` compte maintenant les points d'avance sur lui, plus sur la fin du GPU.

Tests sans GPU : tous passent, sauf `VectorAddcWritesPerLaneCarryOut` du recompilateur (déjà en échec, chantier 78),
`kernel_file_system_tests` (il lui faut une sortie Vulkan) et `vdecsw_tests` (`!output.valid`, qu'aucun de nos patchs ne
touche). Banc de démarrage (200 s, `p2run.sh`) : *FF7 Remake* identique à chaque capture, *KH3*, *Tekken 8*,
*Clair Obscur*, *Neptunia* tiennent comme l'ancienne version. **Livré sur la dev le 2026-11-28** sous
`kyty_emulator-gameflex-KytyPS5-2026-11-26-b3d8c04`, à côté de l'archive officielle ; celui du 22 reste. Pas encore vus :
*Astro Bot* avec ses correctifs, *FF VII Rebirth* (le jeu de 0007).

**0106 — une écriture de tampon formaté dont une image se recharge reçoit d'abord l'image** (2026-11-29, journal 883,
`#523` ; commit `gameflex 0106` : `cache/bufferCache.cpp`, `cache/textureCache.cpp/.h`). *FF XVI* écrit des texels
isolés dans une image de son éclairage, produite par le GPU, par un `BUFFER_STORE_FORMAT_XY` dont il calcule lui-même
l'adresse tuilée (un texel par case, là où un classement lit 32 ; shader `0x67d6ccecf9d80328`). Kyty ne recopiait une
image dans la mémoire que sous un tampon formaté **lu** : sous cette écriture, la mémoire gardait son ancien contenu, puis
`InvalidateMemoryFromGPU` prenait le tampon pour le contenu de l'image et la rechargeait. Toute la scène passait au noir
sous une trame de points éclairés, un par carré de 16x16 pixels de la sortie en 1080 (son canyon ensoleillé avait l'air
d'une grotte sombre). Une écriture de tampon formaté recopie maintenant l'image dans la mémoire d'abord, quand l'image
va s'en recharger (même début, pas une écriture parasite au sens d'`IsAliasedBufferWrite`) : `ReloadsFromBufferWrite`,
dans les trois chemins d'`ObtainBuffer` (mémoire unifiée, tampon externe, cache). Trouvé en sautant des shaders en
pleine partie, par moitiés, jusqu'au seul fautif ([rapport](../../docs/reports/2026-11-28-ff16-nouvelle-partie/README.md#la-trame-de-points--une-image-rechargée-sans-son-contenu)).
La « grotte à 21/255 » qui a fondé le blanc de 0105 était ce défaut ; 100 nits donnent une image naturelle dans le canyon.

Tests GPU de l'éditeur : son banc Vulkan exige `robustStorageBufferAccessSizeAlignment` ≤ 1 ; le pilote AMD (RADV, RX 6700
XT) annonce 4, ils avortent tous ici avec ou sans 0106.

**Les régressions du rebasage, vues en partie par le porteur le 2026-11-29** (journal 885) : *Spider-Man 2*,
*Wolverine* et *FF VII Rebirth* s'arrêtaient à leur premier shader de lecture D16 choisie par le GPU, *Astro Bot*
perdait le GPU pendant son intro, *FF XVI* s'arrêtait sur `S_GETPC_B64`. Mon retrait de 0007 était une erreur :
l'éditeur lit les formatées 32 bits de toute largeur, pas les D16.

**0107 — les lectures formatées D16 d'un tampon choisi par le GPU** (2026-11-29, journal 885 ; commit `gameflex 0107` :
`ir/ShaderIR.h`, `backend/spirv/spirvEmitterMemory.cpp`). La part de 0007 que l'éditeur n'a pas reprise : une lecture
`BUFFER_LOAD_FORMAT_D16_*` convertit autant de composantes que son opcode en nomme et en range deux par mot, comme
`LoadFormattedPrepared` ; que le format soit entier se décide à l'exécution (le descripteur vient du GPU). *FF VII
Rebirth* va de nouveau jusqu'à son écran titre (30 images/s).

**0108 — `S_GETPC_B64` dans l'étage arrière d'un programme fusionné** (2026-11-29, journal 885 ; commit `gameflex 0108` :
`ShaderRecompiler.cpp`, `decode/ShaderDecoder.h`, `translate/Control.cpp`, `Translate.cpp`, `Translator.h`, `shader.cpp`).
Un programme avant/arrière (`kGsFront`) s'arrêtait sur `S_GETPC_B64` dans son étage arrière (*FF XVI*, après ses
premières scènes) : ses données relatives au PC sont à l'adresse du shader arrière, pas à la suite de l'avant. Le décodage
garde où commence l'arrière et l'écart entre les deux codes ; la traduction décale `S_GETPC_B64` de cet écart, et l'écart
entre dans le hachage du programme.

**0109 — les attentes de confiance (0072) seulement avec `KYTY_TRUSTED_WAITS=1`** (2026-11-29, journal 885 ; commit
`gameflex 0109` : `guest_gpu/graphicsRun.cpp`). Sur la base du 26 novembre, *Astro Bot* perdait le GPU pendant l'intro
« PlayStation Studios » (une file de calcul en délai dépassé, `ErrorDeviceLost` à 84 s) dès que les attentes de confiance
mettaient leur barrière et leur copie de drapeau dans le flux — avec ou sans pari raté, et avec les retraits AMM immédiats
(ce n'est pas 0104). Sans elles, l'intro et l'écran titre à 30 images/s. Elles restent là pour mesurer ; à reprendre sur
la nouvelle base (son ordonnancement, les soumissions en gang de RADV).

**0110 — le blanc SDR d'une sortie HDR vaut 203 nits par défaut** (2026-11-29, journal 885 ; commit `gameflex 0110` :
`window/swapchain.cpp`). 0105 avait choisi 100 nits sur la « grotte » sombre de *FF XVI* — c'était le défaut que 0106 a
corrigé —, et 100 nits délavent son plein jour (vu par le porteur). 203 nits est le blanc de référence de l'UIT-R
BT.2408 pour une image SDR dans un signal HDR. La fiche le règle : « Luminosité des jeux HDR » (`hdrSdrWhite`, de 100 à
300 nits, livrée dans `emuparams/shipped/ps5/kyty.json`).

**Le son de *FF XVI* n'était pas corrigé** (journal 885). La mesure « après » du rebasage (0,002) avait été prise ailleurs
dans le jeu : au même endroit, la base du 22 et celle du 26 grésillent pareil (0,31 à 187,5 Hz). Le signal le montre :
chaque bloc de 256 échantillons est lisse, mais commence par un saut (56 fois la variation moyenne). Le jeu mixe avec son
moteur à lui (SEAD, fils `SeadUpdate`) et sort par `sceAudioOut`, que Kyty passe à SDL bloc après bloc sans en perdre :
les blocs que le jeu produit ne se suivent pas, comme s'il se croyait en retard sur l'horloge audio. À instruire.

**0107 à 0110 livrés sur la dev le 2026-11-29** (journal 885), sous le même nom (`…-KytyPS5-2026-11-26-b3d8c04`).
Au banc, réglages des parties du porteur : *FF VII Rebirth* à son écran titre, *Astro Bot* 150 s sans perte du GPU, *FF XVI*
600 s sans arrêt ; *Spider-Man 2* et *Wolverine* s'arrêtent encore (une autre écriture, voir le reste-à-faire).

**Retour à la base du 22 novembre (2026-11-29, journal 886).** Le porteur, en partie : *Astro Bot* « plus lente et
même que l'intro est toute cassée ». Au banc, l'ancienne base (notre branche `gameflex-2026-11-22`, reconstruite) joue
l'intro en continu à 57 images/s ; la nouvelle la fait clignoter d'images noires à 43-46 images/s — avec ou sans 0106,
avec ou sans le cache de résolutions de l'éditeur (`f38053e4`). Le rebasage n'avait apporté rien de vérifié (le son
de *FF XVI* grésille pareil) : le porteur, « s'arrêter de rebaser et ne prendre que le code intéressant ». La branche
`gameflex` est de nouveau l'ancienne base, plus **0106, 0108, 0110 et 0111** reportés (0107 et 0109 n'y servent pas :
0007 y est, et les attentes de confiance y marchent). La nouvelle reste dans le clone, `gameflex-2026-11-26`.
`build.sh` : `BASE` revient à `a0b083c`. Au banc, réglages et sauvegardes du porteur : intro d'*Astro Bot* continue à
57 images/s, *FF VII Rebirth* jusqu'au choix de la difficulté (60), *Wukong* 200 s (33), *FF XVI* 260 s sans trame ;
*Spider-Man 2* et *Wolverine* s'arrêtent toujours sur leur écriture. Livré sur la dev : l'archive officielle
`KytyPS5-2026-11-22-dfe0f3b` (SHA-256 `59a466ac…`, retéléchargée) et notre `kyty_emulator-gameflex-KytyPS5-2026-11-22-dfe0f3b` ;
celles du 26 sont retirées.

**0111 — une page compte jusqu'à 65 535 surveillants** (2026-11-29, journal 886 ; commit `gameflex 0111` :
`host_gpu/pageManager.cpp`). *FF VII Rebirth* s'arrêtait en entrant dans sa vidéo d'introduction sur « PageManager fatal:
write-watcher overflow » : plus de 255 images du cache surveillent une même page. Les compteurs par page passent à 16 bits.

**0112 — la roue de compilation quitte l'image** (2026-11-30, journal 913, chantier 50 P3 ; commit `gameflex 0112` :
`presentation/systemOverlay.cpp/.h`, `window/swapchain.cpp`). Le porteur : « il faillait le mettre aussi sur kytyPS5 ».
La page de GameFlex dessine une seule roue pour toutes les consoles ; Kyty ne fait plus que le dire :
`NotifyShaderCompiled()` écrit, pour chaque shader ou pipeline compilé, `[GameFlex] shaders: N` sur sa sortie standard
(N compilés dans la rafale en cours, que 1,5 s de silence ferme), vidée aussitôt — streamex la lit (`shaderprogress`,
règle `kyty`). La roue de 0058 part (`DrawCompileSpinner`, `CompileToastActive`, son bit de révision), avec
`KYTY_SHADER_TOAST`, et la reprise de l'image quatre fois par seconde pendant un blocage, qui ne servait qu'à la faire
tourner ; l'avis des mesh shaders (0046) reste passif. Au banc, *KH3* cache vide : 141 lignes, horodatées au fil des
compilations (de 10,0 à 34,0 s), plus rien dans le coin de l'image où l'ancien binaire montrait « 141 », 60 images/s
comme avant. L'ancien binaire (0111) est sur Gamebox, `…-dfe0f3b-p92`.

**0113 — un jeu qui avance d'un pas fixe par image garde sa vitesse** (2026-12-01, journal 925 ; commit `gameflex 0113` :
`presentation/videoOut.cpp`, `loader/runtimeLinker.cpp`, `common/gameflexStatus.h`). Le porteur, en comparant le port
d'*Astro Bot* à son premier essai : « là maintenant ça saccade ». *Astro Bot* avance d'un pas fixe par image, lu dans un
bloc à lui (`0x8ff0040` de son image : la cadence, son inverse, les microsecondes d'une image) : sous 60 images/s, il
passe au ralenti, au tiers de sa vitesse à 20 images/s au Jardin céleste. Avec `KYTY_GAME_STEP` (le décalage du bloc,
que donne la fiche du jeu : le réglage « Durée d'une image du jeu »), chaque image présentée y écrit la cadence mesurée,
lissée, bornée à 20..120, et celle du jeu quand la cadence la tient, comme le faisait `ASTROHYBRID_GAME_SPEED` sur la
fourche U59 d'AstroHybrid. Le bloc est vérifié avant (une cadence entre 10 et 240, son inverse à côté), dix secondes
d'images au plus. Le décalage compte depuis l'image du jeu, comme un correctif de code : le chargeur la note pour le
programme principal (`g_game_image_base`) ; dans un port, où AnyPS5 charge le jeu, c'est l'exécutable du processus (son
premier segment, `0x400000`). Au banc, *Astro Bot* : « Game step: frame-rate block at +0x8ff0040 (game rate 60),
real-time step on » à 21 s.

**0114 — la mémoire unifiée sur une carte à mémoire propre : ce que le GPU écrit travaille dans la carte** (2026-12-01,
journal 928, chantier 79 P7 ; commit `gameflex 0114` : `renderer/cache/bufferCache.{h,cpp}`, `kernel/memory.cpp`). Le
porteur garde la mémoire unifiée. Sur la RX 6700 XT, le GPU lit la mémoire du jeu à travers le bus PCIe, et un accès
dispersé y paie le bus à chaque fois : au titre d'*Astro Bot*, un calcul qui relit et réécrit 10 Mio de structures de
80 octets prend 12,9 ms dans la mémoire du jeu, 0,26 dans la carte. Une plage de 1 à 64 Mio que le GPU écrit (un tampon
lié en écriture) dans deux images passe dans une réserve de la carte (1 Gio, `KYTY_UNIFIED_VIDEO_MIB`) : ses pages
entières de 64 Kio y sont copiées par le GPU, puis toutes les fenêtres sur elle y sont rebranchées (descripteurs et
pointeurs suivent ensemble). Ses pages du jeu sont fermées au processeur (`PageManager`, lecture et écriture) : une faute
du jeu, ou un accès de Kyty par la mémoire de secours (`TryReadBacking`, `TryWriteBacking`, `CopySparseMemory`), la
ramène d'abord — copie de retour par le GPU, attente, fenêtres rebranchées sur la mémoire du jeu, pages rouvertes ; une
plage passée ensemble revient ensemble, et une page revenue deux fois reste dans la mémoire du jeu. Seulement sur une
carte « discrète » (`eDiscreteGpu`) avec la mémoire unifiée : sur une puce qui partage la mémoire (780M, X1-LITE,
téléphone), rien ne change ; `KYTY_UNIFIED_VIDEO_PAGES=0` l'éteint (banc). Au banc, 2160p : *Astro Bot*, l'écran-titre
de 35 à **60 images/s** (16,5 ms de GPU par image au lieu de 28,5), la carte du monde de 24-25 à **39-40**,
l'introduction de 21 à 18 s (le lecteur vidéo de Kyty décode sur un seul fil) ; aucune perte du GPU.

**0115 — une console 1440p** (2026-12-01, journal 930, chantier 95 ; commit `gameflex 0115` : `common/gameflexStatus.h`,
`presentation/videoOut.cpp`, `kernel/fileSystem.cpp`). `KYTY_OUTPUT_RESOLUTION=1440`, l'option « 1440p » de la
résolution de la console. Une PS5 réglée en 1440p ne l'annonce qu'au jeu qui a dit le gérer
(`sceVideoOutAllowOutputResolutionWqhdDetection`, état de sortie 4 = 2560×1440) ; Kyty fait pareil, et dit 1080p aux
autres, la plus légère des deux réponses (une PS5 leur dirait 4K et réduirait l'image). Un jeu Unreal ne demande rien :
la taille de ses tampons passe à 2560×1440 dans son `engine.ini`, comme elle passe à 1920×1080 en 1080p.
`KYTY_DIAG_WQHD_ALWAYS=1` annonce le 1440p à tout jeu (banc). Parmi nos jeux, seuls *Spider-Man 2* et *Wolverine* gèrent
le 1440p (l'import dans leur `eboot.bin`) ; *FF XVI* et *Astro Bot* ne lisent pas la résolution (journal 467) : leur
taille de sortie passe par leur correctif de code. Ne touche ni aux shaders ni aux pipelines : les caches restent.

**0116 — les pages vidéo pour les images lues comme tampons, et le retour d'une page n'est plus définitif**
(2026-12-01, journal 931, chantier 95 P7 ; commit `gameflex 0116` : `renderer/cache/bufferCache.{h,cpp}`,
`textureCache.cpp`). Une image que le jeu lit comme tampon typé est réécrite dans la mémoire du jeu avant la lecture, et
rechargée après ses écritures ; avec la mémoire unifiée dans la RAM du PC, les deux passages du tuileur traversent le
bus. Cette réécriture compte maintenant comme une écriture du GPU (`SynchronizeFromImageNoted`), et la plage passe aux
pages vidéo comme les autres. Une page revenue de la carte (un chargement de niveau la touche une fois) peut y repartir
300 images plus tard, jusqu'à trois retours ; une plage dont des pages attendent est réexaminée plus tard au lieu d'être
classée. *FF XVI* à Rosaria en 1440p : envois et retours d'images du tuileur de 12,3 à 7,0 ms par image (la scène reste
limitée ailleurs, 5,8 images/s). Ne touche ni aux shaders ni aux pipelines.

**0117 à 0124 — *GTA VI*, les écritures choisies par le GPU, la table de couleurs d'Unreal** (2026-12-02, journaux 935
à 937, chantier 95 ; patchs `0098`-`0140`, détail dans
[le rapport](../../docs/reports/2026-12-02-fonctions-manquantes/kyty-0117-0119/README.md)) :

- **0117** (`0098`-`0124`) : seize reprises de l'amont du 25-26 novembre (le traqueur de ressources des shaders, les
  tailles des paquets Agc, le matériel PS5 Pro, `CLZERO` émulé, `AcquireMemSetEngine`), et notre
  `AmmCommandBufferAllocatePaForPrt` sur notre gestion de l'AMM (le `c9122a1c` de l'amont se mêle à nos changements pour
  *FF XVI*).
- **0118-0119** (`0125`-`0131`) : les lectures typées et les écritures (brutes, formatées en 32 bits) à travers un
  descripteur choisi par le GPU, par la table des adresses du GPU ; `V_CMP_NLE_F16`, `V_CMPX_NGE_F16`.
- **0120** (`0132`-`0133`) : les atomiques 64 bits sur des images 32_32 flottantes ou signées et les six comparaisons
  F16 restantes, d'après `middletooth-glitch/KytyPS5`.
- **0121** (`0134`) : la table de couleurs d'Unreal (un quad par tranche d'une cible 32×32×32) par le vertex shader
  intégré de 0047 sur tous les GPU : RADV sur RDNA2 la remplissait de travers depuis l'étage *mesh* (*KH3* presque noir
  sur la RX 6700 XT). `KYTY_LAYERED_QUAD=0` garde l'étage *mesh*.
- **0122** (`0135`) : un dessin ou un calcul dont les ressources ne se spécialisent pas est sauté au lieu d'arrêter Kyty.
- **0123** (`0136`-`0139`) : la borne de boucles de la fourche (`KYTY_LOOP_GUARD=N`, `KYTY_LOOP_GUARD_HASHES`, éteinte par
  défaut), et le cache de shaders invalidé quand elle change.
- **0124** (`0140`) : un échantillonneur qui n'est pas une valeur connue prend un échantillonneur de secours, bilinéaire
  bordé (`KYTY_SAMPLER_FALLBACK=0` pour s'arrêter).

Vérifié au banc avant livraison (2026-12-02, réglages de la dev) : *FF XVI*, *Astro Bot*, *Clair Obscur*, *FF VII Remake*
aux mêmes images et cadences que 0116 ; *KH3* éclairé. Les caches de shaders sont refaits (le traducteur change).

**0125** (`0141`, 2026-12-02, chantier 96 P0) : `KYTY_COMPILE_THREADS` (1 à 16 ; par défaut un quart des fils, 4 au
plus) règle les fils de compilation des pipelines, à priorité basse ; `KYTY_COMPILE_ASIDE_ALL=1` compile à côté tous les
dessins, pas seulement ceux avec test de profondeur, sauf les quads en couches (la table de couleurs d'Unreal, dessinée
une fois : sautée, *KH3* restait vert). Réglages « Fils de compilation des shaders » et « Compiler tous les shaders en
arrière-plan ». *KH3*, cache vide, 8 fils et tout à côté : le creux de compilation de 3-5 à 14 images/s, l'image juste.
Livré sur la dev le 2026-12-02 à 15:23, la bibliothèque de la dev réglée à 8 fils et tout à côté pour l'essai du porteur.

**0126-0142** (`0142`-`0159`, 2026-12-02/03) : les lectures scalaires `glc` cohérentes (0126, *GTA VI*), `KYTY_WQM_ACTIVE`
(0127, de `middletooth-glitch`, éteint par défaut), `KYTY_WATCHDOG_SECONDS` (0128), le journal de banc (0129, 0133,
0140), les lectures APR directes (0130), les fils nommés et le chien de garde qui les échantillonne (0131-0132), puis le
chantier 96 : la lecture d'avance des tampons de commandes soumis (0134-0139 ; `KYTY_PREFETCH=0` l'éteint), le programme
traduit d'avance repris par le fil GPU (0141), la traduction confiée aux fils de compilation (0142). *Wukong*, cache vide :
le gel au premier passage de 8 à 5 s, dont 2 s de chargement du jeu. Livré sur la dev le 2026-12-03 à 05:51, la
bibliothèque de la dev à 6 fils de compilation ([chantier 96](../../docs/roadmap/chantier-96-shaders-prepares-d-avance.md)).

**0143-0156** (`0160`-`0173`, 2026-12-03, chantier 96, [rapport](../../docs/reports/2026-12-03-cause-des-gels-de-shaders/README.md)) :
les pipelines graphiques liés depuis des **bibliothèques de pipelines** (`VK_EXT_graphics_pipeline_library`, assemblage
rapide ; `KYTY_PIPELINE_LIBRARY=0` garde les monolithiques), les descripteurs d'un shader de pixels dans leur propre jeu
(2), les dispositions partagées (0143) ; le fil GPU prend ce qu'aucun fil de compilation n'a pris (0144) ; toutes les
listes déjà soumises lues d'avance ensemble (0145, état enchaîné d'une liste à l'autre en 0147) ; les modules mis de
côté puis compilés ensemble sur plusieurs fils, avec la retraduction d'un programme connu (0146, 0148, 0149) ; les
programmes déjà connus visibles de la lecture d'avance (0150) ; les listes de rectangles liées depuis des bibliothèques
(0152) ; compteurs (0151, 0153). **0154** annule 0130 (lectures APR directes), **0155** lit d'avance les fichiers du jeu,
plusieurs à la fois, dans des tampons de Kyty (`KYTY_APR_IO_THREADS`, 8 ; 0 : une lecture à la fois), **0156** relève la
limite de descripteurs du processus et garde 4096 fichiers ouverts au plus : gardés ouverts, les 166 724 fichiers d'*Astro
Bot* et les 242 438 de *FF XVI* épuisaient les 1 024 descripteurs, et l'acquisition d'image échouait
(`vkAcquireNextImageKHR: ErrorOutOfDeviceMemory`) — la cause des arrêts de 0130. *Wukong*, cache vide : depuis le SSD,
5 s sans image au premier passage (6 s sous 0142), dont 2 s de chargement du jeu ; depuis Gamebox (disque dur), 16 s
au lieu de 21.

**0157-0159** (`0174`-`0176`, 2026-12-03, chantier 96, [rapport](../../docs/reports/2026-12-03-cause-des-gels-de-shaders/README.md), §6) :
la lecture d'avance lit les paquets que le GPU peut sauter (prédiqués, après un `COND_EXEC`) comme s'ils s'exécutaient, et
suit les deux branches d'un saut (`INDIRECT_BUFFER` de 14 mots) (0157) : les shaders de calcul qu'elle ne voyait pas
(*Wukong* : 6, compilés sur le fil de rendu, 70 à 105 ms chacun) sont préparés d'avance. **0158** écrit ce qui distingue
la nouvelle variante d'un shader connu (`[gameflex] variant …` : un autre programme, ou le pas, le format, l'ordre des
composantes d'un tampon, les mips ou la classe d'une image). **0159** ne lit ce vers quoi pointe un paquet que le GPU peut
sauter (tampon, table de registres, indices d'un dessin) que dans la mémoire mappée du GPU ; un paquet qu'il exécute se
suit comme avant (tout vérifier coûtait 0,5 ms par image). **Livrés sur la dev le 2026-12-03 à 13:21** après *Wukong*,
*Astro Bot*, *FF XVI*, *Clair Obscur*, *FF VII Remake* et *KH3* (aucun arrêt, mêmes images et cadences) ; 0158 touche
`renderer/` : l'empreinte du cache change, chaque jeu refait ses shaders à sa première partie.

**0160** (`0177`, 2026-12-03, chantier 96, P5, [rapport](../../docs/reports/2026-12-03-cause-des-gels-de-shaders/README.md), §6) :
un tampon formaté que le jeu laisse absent (descripteur nul : il se lit zéro, quel que soit le code) prend la
spécialisation qu'aurait un vrai tampon de ce shader (composantes 32 bits, autant que le shader en lit, sans trou, dans
l'ordre), et les formats entiers et flottants 32 bits ne font plus qu'une spécialisation, sauf conversion de données
16 bits (`formatted_d16`). *Wukong*, cache vide : 64 → 37 variantes. Validé au banc avec cinq autres jeux ; **livré sur la dev le
2026-12-03 à 17:29** ; touche `shader/` : l'empreinte du cache change.

**0161-0164** (`0178`-`0181`, 2026-12-03, [rapport](../../docs/reports/2026-12-03-trois-jeux-ps5/README.md)) :
**0161** écrit dans le journal de mesure (`--perf-log`) les images rechargées depuis la mémoire du jeu ou réécrites,
avec leur cause, leur taille et leur format. **0162** lit la branche « sinon » d'un saut depuis l'état d'avant le saut ;
**0163** laisse au fil GPU un dessin en mélange à deux sources ; **0164** ne lit les paquets que le GPU peut sauter que
pour leurs calculs (leurs dessins restent au fil GPU, l'état qu'ils posent est rétabli après eux) : *FF XVI* en 1440p
tombait à 102 s sous 0156 à 0163, il passe 480 s. Aucun ne touche l'empreinte du cache. **Sur la dev le 2026-12-03 à 19:21.**

**0165-0169** (`0182`-`0186`, 2026-12-03, [rapport](../../docs/reports/2026-12-03-trois-jeux-ps5/README.md)) :
**0165** écrit dans le journal de mesure les grandes images créées et libérées ; **0166** et **0169** : les textures
allégées (`KYTY_TEXTURE_SKIP_TOP_MIP=1`, réglage par jeu « Textures allégées » ; remplacées par la taille maximale
des textures de 0193) ; **0167** lit les tables de sommets par
la mémoire du jeu (touche `shader/` : l'empreinte change) ; **0168** saute un calcul dont toutes les écritures tombent
dans le vide. **Sur la dev le 2026-12-03 à 21:25.**

**0170** (`0187`, 2026-12-03, [rapport](../../docs/reports/2026-12-03-trois-jeux-ps5/README.md)) : la règle des vues de
la table d'images d'une autre taille (résolution dynamique) ne vaut plus que sur une cible de rendu ou de stockage,
jamais pour une texture compressée : une texture dont la mémoire avait contenu une autre texture restait sans image.
**Sur la dev le 2026-12-03 à 22:55.**

**0171-0175** (`0188`-`0192`, 2026-12-04, [rapport](../../docs/reports/2026-12-04-ombres-ff16-et-demarrages/README.md)) :
**0171** garde l'image qu'une mémoire quitte en passant de la profondeur à sa forme couleur (ou l'inverse), avec ses
vues, et la reprend au retour ; une cible de profondeur sur les premières couches d'un tableau reprend le tableau
entier (*FF XVI* : son tableau d'ombres n'est plus recréé ni rechargé à chaque image) ; **0172** accepte le réglage
d'une voix d'un étage de mixage personnalisé (*Stranger of Paradise*, `ngs2.cpp:2937`) ; **0173** :
`KYTY_WATCHDOG_EVERY` (5 à 600 s), le relevé du chien de garde aussi pendant que les images arrivent ; **0174** :
avec cette option, chaque fil compte tous ses appels de la fenêtre (128 couples fonction + endroit du jeu par fil), et
le relevé liste tous les fils qui ont appelé, pas seulement les douze plus actifs ; **0175** : une table de sommets nulle
laisse les entrées vides au lieu d'arrêter l'émulateur (*FF XVI* vers 100 s ; au banc, cinq cas rattrapés en 260 s).
0175 change l'empreinte : chaque jeu PS5 recompile ses shaders une fois. **Sur la dev le 2026-12-04 à 05:11** (décision
du porteur ; 0170 gardé au banc).

**0176-0179** (`0193`-`0196`, 2026-12-04, [rapport](../../docs/reports/2026-12-04-ombres-ff16-et-demarrages/README.md)) :
**0176** : avec `KYTY_WATCHDOG_EVERY`, le rapport 0 du recensement couvre le démarrage, fils terminés compris, et chaque
appel se compte aussi par sa fonction (un appel fait une seule fois ne se perd plus) ; **0177** : la lecture d'avance
laisse au fil GPU un dessin dont l'état donne moins d'interpolants que son shader de pixels n'en attend (*FF XVI* vers
100 s, « pixel input reference is out of range »), et un arrêt fatal nomme son fil ; **0178** : des métadonnées de
couleur que seul le processeur écrit ne se relisent plus à chaque liaison tant qu'elles n'ont pas pu changer (*FF XVI*
en 1440p, au banc : textures 57 → 33 ms par image, 5,5 → 6,65 images/s) ; **0179** : le garde-fou de 0177 compare l'état
au `NUM_INTERP` pour lequel le shader a été compilé, et non plus au nombre de ses sémantiques d'entrée, qui le
déclenchait à tort (au banc, il signale les trois mêmes shaders : leur en-tête dit 1 interpolant et le jeu leur en donne
0 ; sans dégât, le dessin est compilé par le fil GPU au lieu de l'être d'avance). Aucun ne change l'empreinte
(`f55b44a6…`, celle de 0175). **0178 sur la dev le 2026-12-04 à 09:45** (décision du porteur ; 0175 et 0170 gardés au
banc) ; 0179 reste au banc, ses captures étant figées par l'outil de capture.

**0180-0181** (`0197`-`0198`, 2026-12-04, [rapport](../../docs/reports/2026-12-04-temps-gpu-par-passe/README.md)) :
**0180** : une texture compressée que le jeu réécrit pendant qu'il dessine avec n'est plus rechargée entière après
chaque écriture (`KYTY_TEXTURE_RELOAD_BUDGET`, en Mio par image ; sans lui, comme avant) : rechargée depuis une image
ou moins, elle garde ce qu'elle montre et attend une image sans écriture, ou 30 images au plus, la plus ancienne
d'abord et dans le budget de l'image ; et les textures allégées en niveaux (`KYTY_TEXTURE_SKIP_TOP_MIP` de 1 à 4, tant
que la texture fait `KYTY_TEXTURE_SKIP_MIN` de côté ; remplacées par `KYTY_TEXTURE_MAX_SIZE` de 0193). Au banc, *FF VII Rebirth* : 6 045 → 275 textures rechargées par
seconde, 6,1 → 8,3 images/s dans ses scènes de Midgar ; deux niveaux en moins, 11,9 → 8,6 Go de mémoire vidéo et la
même cadence. **0181**, des outils de mesure, sans effet tant qu'on ne les demande pas : `KYTY_GPU_SEGMENTS=1` (avec
`--perf-log`) écrit le temps de la carte par type de travail et par passe (les dessins par cible, vue, format et nombre
de cibles ; les calculs du jeu par shader et taille de lancement ; la conversion des images, les chargements, les
copies, les passes propres à Kyty), le journal de performance compte les alertes d'écriture par fil du jeu, et
`KYTY_SKIP_DISPATCH_HASHES=<hash>,…` laisse de côté les lancements de calcul de ces shaders pour mesurer ce qu'une passe
coûte (l'image s'en ressent : pas un réglage de jeu). Aucun ne change l'empreinte (`f55b44a6…`). **Au banc seulement** :
ni l'un ni l'autre n'est sur la dev.

**0182** (`0199`, 2026-12-04, même rapport) : le journal dit chaque fichier de réglages qu'un jeu demande, une fois par
chemin, et s'il existe (`[gameflex] config asked: <chemin> (there|absent)` : un nom en `.ini`, ou tout ce qui est sous
un dossier `saved` ; les 128 premiers) ; et le fichier de réglages que Kyty écrit pour un jeu Unreal
(`/download0/<projet>/saved/ps5/engine.ini`) est aussi servi là où Unreal 4 le range
(`/download0/<projet>/saved/config/ps5/engine.ini`), comme il l'était déjà à côté des fichiers du jeu (*KH3*). Au
banc : *FF VII Rebirth* et *FF VII Remake* (projet `end`) ne demandent `engine.ini` à aucun emplacement, seulement
`gameusersettings.ini` dans toute la hiérarchie du moteur ; *Rebirth* garde sa sortie en 3840×2160. Même empreinte.
**Au banc seulement.**

**0183** (`0200`, 2026-12-04, même rapport) : le format d'un tampon dont la carte choisit le descripteur en cours de
route se lit dans une table de constantes, un mot de 32 bits par format et par composante (78 × 4 : taille, nombre de
composantes, pas, alignement, type, position et largeur des bits). Jusque-là, chaque lecture recopiait un décodeur de
1 800 lignes (un aiguillage à 78 cas pour la géométrie, 27 aiguillages dans la conversion, une division pour la
composante) que le pilote déroule en tests à la suite : dans les quatre calculs d'éclairage de *FF VII Rebirth*, qui
font 11 à 20 de ces lectures, tous les registres vectoriels pris et 1 000 à 3 100 valeurs débordées en mémoire. La
conversion n'aiguille plus que sur le type (8 cas), la composante se choisit dans une constante ; la table est
vérifiée à la construction contre la description des formats. Vérifié sans la carte : mêmes résultats que l'ancien
décodeur sur 16 777 216 cas (pilote logiciel), et les shaders de *Rebirth* greffés compilés par le pilote de la carte
(boucle interne de 20 000 à 3 000-3 700 instructions, plus aucune valeur vectorielle débordée). *GTA VI* (47 calculs)
et *FF XVI* (1 calcul) portent le même décodeur. Les tests de Kyty écrivent le module qu'un cas produit
(`KYTY_TEST_SPIRV_DIR=<dossier>`). **L'empreinte change** (`09493ac7…`) : à sa première partie, chaque jeu PS5
recompile ses shaders. **Au banc le 2026-12-04** : *FF VII Rebirth* en jeu passe de 2,2 à 17,6 images/s (la carte
occupée 56 ms par image au lieu de 442 ; les quatre calculs 31 ms au lieu de 417), même image, cache froid puis chaud ;
*FF XVI*, 83 ms de carte par image au lieu de 92, cadence inchangée ; seuls les shaders qui portaient le décodeur
changent (les magasins comparés octet pour octet). **Sur la dev le 2026-12-04 à 15:46** (décision du porteur ; 0178
gardé au banc).

**0184** (`0201`, 2026-12-04, [rapport](../../docs/reports/2026-12-04-horloge-de-la-carte/README.md)) : quand une
image lit l'horloge de référence de la carte, dans le journal de performance (`--perf-log`). Par période : combien
d'horloges une image demande et par quel paquet (`RELEASE_MEM` avec l'horloge pour donnée, `COPY_DATA` depuis
l'horloge), le temps de la première à la dernière à côté de celui de l'image, et la dernière image marque par marque
(horloges, étiquettes, point de suspension, avec le tampon de commandes de chacune) — lignes `reference clock per
frame` et `reference clock, the last frame` (`src/common/clockMarks.h`). Et un essai, `KYTY_CLOCK_AFTER_GPU=1` : le
fil de commandes attend la carte avant chaque lecture d'horloge. *FF VII Rebirth* demande 34 horloges par image ;
avec l'essai il descend seul de 2720×1530 à 1920×1080. L'empreinte ne change pas.

**0185** (`0202`, 2026-12-04, même rapport) : **la carte écrit elle-même l'horloge de référence**. La console
l'écrit en fin de pipeline, quand la carte a fini tout ce qui précède le paquet ; Kyty l'écrivait quand son fil de
commandes lisait le paquet, la carte une image de travail en retard. Un jeu qui règle sa taille de rendu sur le temps
de la carte (la résolution dynamique d'Unreal) la voyait donc très en avance et restait à sa taille maximale. Avec la
mémoire unifiée et l'horloge de la carte dans les shaders (`VK_KHR_shader_clock`), une passe de calcul d'une
invocation écrit l'horloge à l'adresse demandée, derrière une barrière qui laisse finir ce qui précède
(`BufferCache::WriteGuestClock`, `shaders/clock_label.comp`) : c'est l'horloge que lisent les shaders du jeu
(`S_MEMREALTIME`), ramenée à 100 MHz de la même façon ; RADV la compile en `s_memrealtime`. Sans l'une ou l'autre,
l'horloge reste celle que lit le fil de commandes. L'essai de 0184 est retiré. Le journal relit les valeurs écrites
(ligne `reference clock written by the GPU` : la vitesse de l'horloge, et ce qu'une image y couvre). **Au banc le
2026-12-04** : *FF VII Rebirth* en jeu à 24,6 images/s au lieu de 17,5, rendu en 1920×1080, la carte 40 ms par image
au lieu de 56, même éclairage ; *FF XVI* (4 horloges par image) garde sa taille de rendu, 6,1 images/s contre 6,5
dans une partie jouée pendant que le porteur utilisait le PC — à remesurer. **L'empreinte ne change pas**
(`09493ac7…` : le cache de tampons et les shaders propres à Kyty n'en font pas partie). **Sur la dev le 2026-12-04 à
19:49** (décision du porteur ; 0183 gardé au banc).

**0186** (`0203`, 2026-12-04, journal 956) : **une composante réservée d'un tampon se lit comme zéro**. *FF XVI* passe
à un shader de sommets (`b2e99421f7f95446`), vers 99 s et une partie sur cinq, un descripteur dont la composante W porte
le sélecteur réservé 3 ; l'émetteur SPIR-V arrêtait Kyty (« buffer descriptor has reserved dst_sel »). La composante
vaut maintenant zéro et le journal le dit (`[gameflex] reserved dst_sel … read as zero`). La variante est indexée sur
le descripteur : le dessin suivant, au descripteur valide, a la sienne. **Remesuré** : *FF XVI* 6,48 images/s
(0183 : 6,50 et 6,82 ; 0185 : 6,11), l'écart de 0185 n'est pas tranché mais ne justifie pas de retour.

**0187** (`0204`, 2026-12-04, journal 956) : **les caches libèrent de nouveau sur une carte à mémoire propre, et une
réserve reste libre sur la carte**. `GetDeviceMemoryUsage` retirait la mémoire importée de la console (12,4 Go) de
l'occupation de la carte ; sur la RX 6700 XT elle est dans le tas de la mémoire système (type 5, tas 0) : le compte
restait à zéro, ni le cache de textures ni celui de tampons ne libéraient rien, et *FF VII Rebirth* s'arrêtait carte
pleine dans une nouvelle scène (« Not enough memory for command submission »), le pilote ne pouvant rien déplacer
dans une GTT tenue à 13,4 Go sur 15,1 par la console. La mémoire importée ne se retire plus que du tas où elle est
(`unified_memory_heap`). `KYTY_VIDEO_MEMORY_RESERVE_MIB` (2048 par défaut, 0 pour aucune) : sous cette marge du budget
que le pilote donne pour la carte (`GetDeviceMemoryBudget`), les images que les 8 dernières images n'ont pas
utilisées partent, les plus anciennes d'abord, autant qu'il faut. Ligne `video memory` au journal de performance.
**Au banc** : *Rebirth* la carte à 9,4 Go au plus au lieu de 11,6, 24,7 images/s (24,6 sous 0185), aucune erreur ; la
réserve n'a pas servi dans cette partie, le ménage ordinaire a suffi. **L'empreinte des shaders change depuis 0186** (`c659d77f…`, l'émetteur est dans `shader/`) : chaque jeu PS5 recompile ses shaders à sa première partie. **Sur la dev le 2026-12-04 à 21:48** (décision du porteur), la réserve à 4 Go par le réglage « Mémoire vidéo gardée libre » de KytyPS5.

**0188** (`0205`, 2026-12-04, journal 957) : **ce qui tient la carte, dans le journal de la partie, et la réserve ne
recopie plus d'image**. Toutes les 10 s, carte à moitié pleine ou plus, une ligne `[gameflex] video memory` : images
par sorte et par leur allocation (en tables, cibles, stockage, textures, non enregistrées), le reste, ce que le ménage
a libéré et gardé. La réserve ne libère plus que les images qu'elle n'a pas à recopier dans la mémoire du jeu
(`KYTY_RESERVE_COPY_BACK=1` pour l'ancien comportement) : une recopie par-dessus une mémoire réemployée est le suspect
d'une faute de *Rebirth* sous 0187.

**0189** (`0206`, 2026-12-04, journal 957) : **blocs de 32 Mo**. Les blocs de 256 Mo de VMA ne revenaient à la carte
que vides : 4 à 6 Go de textures libérées restaient tenus et la réserve tournait à vide. `KYTY_VMA_BLOCK_MIB` (32 par
défaut) ; une image de plus de la moitié d'un bloc a sa propre allocation. La réserve ne prend plus que les images
inutilisées depuis 30 images (8 avant).

**0190** (`0207`, 2026-12-04, journal 958) : **les tables de textures chargent par images**. `KYTY_HEAP_LOAD_MIB` (0
sans limite ; 256 dans GameFlex, réglage « Textures chargées par image ») : au-delà, l'élément reste nul et se charge
à une image suivante. L'empreinte des shaders change (`2ab4abf4…`). Sur la dev à 22:58:34 ; *Rebirth* y remplit encore
la carte à Kalm.

**0191** (`0208`, 2026-12-04, journal 958) : **un plafond pour les tables de textures, et ce qu'une scène laisse part
aussitôt**. Les tables ne chargent plus aucune image quand il reste moins de la moitié de la réserve
(`KYTY_VIDEO_MEMORY_RESERVE_MIB` ; pas de plafond sans réserve) ; carte au-dessus de sa ligne de réserve, une grande
table part après 4 images sans usage au lieu de 32, et une seconde passe de la réserve prend les images inutilisées
depuis 4 images quand la première ne suffit pas. La sonde dit ce que le plafond a retenu et les images en tables par
taille. L'empreinte des shaders change (`0ebc4fc1…`). **Sur la dev le 2026-12-04 à 23:30:07**, à éprouver ; avec le
nouveau réglage « Textures allégées à partir de » (`KYTY_TEXTURE_SKIP_MIN`, déjà lu par Kyty), 1024 pour *Rebirth*.
*Rebirth* sous 0191 sur la dev : 14 min sans erreur, la carte à 9,7 Go au plus.

**0192** (`0209`, 2026-12-04, journal 958) : **la seconde passe de la réserve seulement au-delà du plafond**. Sous 0191
la carte de *Rebirth* restait à 8,0 Go pour une ligne de réserve à 7,9 : la seconde passe (images inutilisées depuis 4
images) tournait à presque chaque image et libérait 0,5 à 3 Go par 10 s que les tables redemandaient (3 à 8 images/s,
20 à 25 la réserve au repos). Elle ne part plus qu'au-delà du plafond des tables, et ne libère que jusqu'à lui.
Empreinte des shaders inchangée (`0ebc4fc1…`). **Sur la dev le 2026-12-04 à 23:54:59.**

**0193** (`0210`, 2026-12-05, journal 960) : **une taille maximale des textures**, à la place des textures allégées.
`KYTY_TEXTURE_MAX_SIZE` (0 ou absent : sans limite ; 64 au moins) : une texture compressée dont le plus grand côté
dépasse la limite est chargée à partir de son premier niveau qui tient dedans, comme la qualité des textures d'un jeu
sur ordinateur — une 4096 perd trois niveaux sous une limite de 512, une 1024 un seul. Les textures du jeu sont déjà
compressées (BC1, BC4, BC5) : il n'y a rien à recompresser, seulement moins à charger. `KYTY_TEXTURE_SKIP_TOP_MIP` et
`KYTY_TEXTURE_SKIP_MIN` sont retirés (un nombre de niveaux à retirer, quelle que soit la taille). Dans GameFlex : le
réglage KytyPS5 « Taille maximale des textures » (`textureMaxSize` : sans limite, 2048, 1024, 512). *Rebirth* au banc à
Kalm sous une limite de 512 : la carte à 7,0 Go au lieu de 10,0, plus aucune texture retenue par le plafond ni de
passe de la réserve, même cadence (16,6 images/s) et même image. Empreinte des shaders inchangée (`0ebc4fc1…`).
**Sur la dev le 2026-12-05 à 02:31:53**, 512 pour *Rebirth* et *FF XVI*. **Publié sous un nouveau nom,
`kyty_emulator-gameflex-KytyPS5-2026-11-22-dfe0f3b-p193`** (paquet `streamex-ps5-2026-11-22-gameflex-b4d64bb`) : le
kernel ne remplace jamais un fichier présent, et le nom sans suffixe était déjà celui de la 0.22. L'image prend la plus
haute construction de la version de l'archive, `<nom>` ou `<nom>-p<n>` (`sort -V`, `consoles/unpack-emulator.sh`) :
une ancienne gardée sur Gamebox garde son numéro, plus petit, et ne passe jamais devant.

**0194** (`0211`, 2026-12-05, journal 962) : **les dessins de profondeur dans une image d'une taille donnée laissés de
côté**, pour un rendu dégradé (P29). `KYTY_SKIP_DEPTH_TARGETS` (des tailles comme `4096x2048` séparées par des
virgules ; absent : aucune) : un dessin sans cible de couleur, dans une image de profondeur de l'une de ces tailles, et
qui n'est pas une liste de rectangles (un jeu efface sa profondeur avec), n'est pas fait — en général les ombres, dont
l'image garde sa valeur d'effacement. *Rebirth* à Kalm dessine ses ombres dans une vue de 2040×2040 d'une image de
profondeur de 4096×2048 : 5,6 ms des 43 de la carte par image une fois ses quatre calculs laissés de côté. Empreinte
des shaders inchangée (`0ebc4fc1…`). **Construit, pas encore éprouvé** ; pas sur la dev.

**Livrée sur la dev le 2026-11-09** (journal 489, décision du porteur) : la fourche à `3230d774` (0007 à 0069) est le Kyty du serveur de dev, sous le nom attendu (`cores/ps5/kyty_emulator-gameflex-KytyPS5-2026-11-04-91c5820`) ; l'ancienne construction de ce nom (patchs jusqu'à 0058) est gardée sur Gamebox en `…-91c5820-p58`. La release ne change pas. La première partie de chaque compte recompile ses shaders : l'en-tête du cache porte la révision de Kyty ([rapport](../../docs/reports/2026-11-09-astro-bot-la-qualite-d-image/README.md), §8). **Plus vrai depuis 0091** (2026-11-10) : seule une version qui change les shaders ou les pipelines recompile.

0026 à 0045 sont éprouvés sur le serveur, et au banc par le chemin du téléphone : le téléphone n'a pas le tas dma-buf (0001 coupe la mémoire unique).

**Le passage à `597137e`** (2026-10-26, `#487`) : 57 commits de l'éditeur. 0002 est rebasé
(le constructeur de `PipelineCache` préchauffe désormais le cache de shaders : le drapeau
barycentrique arrive avant), 0006 aussi (`ProtectTransient` prend un verrou partagé), et 0012
suit son code, passé de `renderDraw.cpp` à `PipelineCache::GetGraphicsPrograms`. Les autres
s'appliquent tels quels. *FF7 Remake* jusqu'à son écran-titre sur la dev ; au banc, par le chemin du
téléphone, *Neptunia ReVerse* jusqu'à son menu.

**Le passage à `91c5820`** (2026-11-04, journal 438) : 117 commits de l'éditeur. Un vrai `git rebase` de la pile, sept étapes à résoudre à la main sur 36 correctifs.

- **0020 tombe** : l'éditeur fait la même chose (« read back GPU-modified buffer memory in 512 KiB windows »).
- **0022 tombe** : `s_endpgm_ordered_ps_done` est chez lui.
- **Notre conversion indirecte des dessins mesh tombe** (`gpu_mesh_indirect.comp`, dans 0026) : son task shader (`gpu_mesh_indirect.task`) la remplace. 0018 y ajoute le groupe de départ du lancement (`MeshFirstGroupDword`), la charge utile passe à 7 mots. Une différence : un dessin mesh indirect dont le nombre est écrit par le GPU repasse par le processeur (`ResolveDrawEmit` rend `nullopt`).
- **0013** garde la taille exacte de l'éditeur pour l'AVC 8 bits (`MaxFrameBufferSize`), et la nôtre pour le 10 bits.
- **`ImageUsage::storage`**, retiré par l'éditeur, revient : `IsAliasedBufferWrite` s'en sert.
- **Le téléphone est porté le 2026-11-05** (journal 440) : `build.sh` sans option applique les patchs du serveur, puis 0001 à 0006, rebasés par-dessus. Paquet `kyty-2026-11-04+box64-d653d0ebe-forky-r1`.

Au banc sur la nouvelle base, sans plantage : *FF7 Remake* 60 images/s, *KH3* 30 à Thèbes (27-28 avant), *Tekken 8* Arena 14-15 (14), *Wukong* 22, *Clair Obscur* 7-8. Les caches de shaders repartent à zéro une fois.

**Le passage à `5eab0ec`** (2026-10-30) : 100 commits de l'éditeur. Il a mis en commun ses lectures
par un tampon choisi par le GPU : une fonction SPIR-V par sorte de lecture (bits, composantes,
cohérence, formatée), appelée par chaque instruction (« share formatted indirect buffer load
emission »), et sa lecture formatée n'y lit toujours qu'une composante. **0007 est rebasé** : la
conversion de chaque composante choisie et l'empaquetage D16 passent dans cette fonction, et le
nombre de composantes D16 entre dans sa clé (`IndirectBufferLoadKey`) — `D16_X` et `D16_XY`
remplissent le même DWORD. Les seize autres s'appliquent tels quels. *FF7 Remake* jusqu'à son
écran-titre sur la dev ; au banc, par le chemin du téléphone, *Neptunia ReVerse* et son intro.

**Le téléphone, à `6aaa533`** (2026-10-24) : `build.sh` sans option — les quinze patchs et
l'espace compact, appliqués tels quels. Au banc, par le chemin du téléphone
(`FORCE_NO_BARYCENTRIC=1`), *Neptunia ReVerse* arrive à son premier écran. Le bundle est
`kyty-2026-10-23+box64-d653d0ebe-forky-r1` : la même construction de Box64 qu'avant, seul
`kyty_emulator` change. `tools/box64/bundle.sh` copie quelques bibliothèques x86_64 d'un trixie
(`SHADPS4_BUILD_CONTAINER`) : le conteneur de construction de Kyty en est un.

| Où | Quoi |
|---|---|
| `patches/` (la branche `gameflex` du clone) | le serveur : l'éditeur à `91c5820` + les commits 0007 à 0060 (un par ancien patch, même contenu) + les refontes 0061 et suivants |
| `patches-phone/gameflex-phone.patch` (la branche `gameflex-phone-2` du clone) | le téléphone : `gameflex` + 0001 à 0006 (les fichiers de 0001 à 0020 décrits plus haut vivent là, par commit), rebasée sur 0069 le 2026-11-09 (`2ce5b55b`), puis reçoit `gameflex` par fusion, sans réécriture (0070, 0071, puis 0072 à 0077 en `064fd03a`, 0079 à 0084 en `4ee1e0eb`, 0085 en `02b1969e`, 0086 en `caad338e`, 0087 en `ef2322a4`, 0088 à 0092 en `030daf7b`). L'ancienne branche `gameflex-phone` (avant les refontes) est supprimée du dépôt distant depuis le 2026-11-09 |
| `build.sh` | clone le dépôt officiel à `BASE`, applique les patchs et construit `kyty_emulator` sans lanceur Qt, dans un conteneur trixie gardé ; `--server` : la branche `gameflex`, sans l'espace compact |
| `bench.sh`, `bench/` | l'essai sur x86_64 dans l'image PS5 du serveur : notre construction contre le Kyty officiel. Le banc a le RADV de `streamex-ps5:latest`, corrigé (`consoles/ps5/mesa/`, journal 505) : sa construction s'arrête si la base ne le porte pas, ou si son apt remet celui du paquet. `bench.sh` le reconstruit à chaque appel |

**Le lot 1 de l'amont** (2026-11-18, `#771`, [rapport](../../docs/reports/2026-11-17-correctifs-amont/README.md)) : 51
commits de compatibilité de `KytyPS5/KytyPS5` repris par `cherry-pick -x` au-dessus de 0099 (instructions de shaders,
textures 1D, cubes et cibles Standard256B/64KB, `rmdir`, `fsync`, `stat`, sémaphores, Opus et MP3, sauvegardes
agrandies, `/app0` en lecture seule, *GT7*, *NHL 27*, la barre lumineuse d'*Astro Bot*, le verrou TTAS de
*Cyberpunk*), six écartés (le détail dans le rapport), et quatre commits `gameflex` de raccord : le code PM4 `0x3A`
renommé dans le compteur de 0056, la liste `--compile-only` des réductions de vague, l'hôte des cibles de rendu dans les
tests, un cas de l'amont qui contredit 0031. La redirection de l'`engine.ini` des jeux Unreal vers `/download0` est
gardée sous le montage en lecture seule. **L'empreinte du magasin de shaders change** : le premier lancement de chaque
jeu recompile. Au banc contre 0099 : jardin d'*Astro Bot* 23,2 contre 22,9 images/s (caches chauds), *FF7 Remake* et
*KH3* à 30 avec la même charge GPU, images identiques, sans perte du GPU. `gameflex` avancé à `4e516772` (une avance
simple) ; livré sur la dev le 2026-11-18 (0099 reste sur Gamebox sous le nom de base) ; téléphone pas encore fusionné.

## Mettre à jour quand l'éditeur publie une version

1. **La version** : `ARG KYTY_RELEASE=…` dans
   `src/microservices/runtimes/streamex/consoles/ps5/Dockerfile` (le script la lit là).
2. **Rebaser les branches du clone de travail** (`~/Github/KytyPS5`, l'éditeur en `upstream`) : `git fetch upstream`
   puis `git rebase <étiquette> gameflex` et `git rebase gameflex gameflex-phone-2` : les conflits se règlent commit par commit, avec `git log` pour dire ce que
   chacun fait ; ce qui s'en rapproche chez l'éditeur se lit d'abord dans son journal (le 2026-11-08, `ReleaseMem`
   gagne un paramètre `gl2_writeback` que 0059 touche ; `CpOpAcquireMem` lit `GCR_CNTL`, que 0061 pourrait décoder).
   Les règles de 0001 et 0002 valent toujours : les quatre constantes de 0001 (`kExtendedMemoryBase`/`Size`,
   `HOST_USER_MAX`, `TRACKER_ADDRESS_SIZE`, `LOWER_ADDRESS_SIZE`) gardent **base étendue = point de pliage**, tout sous
   2³⁹ ; le drapeau de 0002 (`graphics.fragment_shader_barycentric_enabled`) arrive au recompilateur avant le premier
   shader. Avancer `BASE` dans `build.sh` (le commit de l'étiquette), réexporter les patchs
   (`tools/emulator-patches.sh export kyty`), construire : `tools/kyty/build.sh <sortie>`.
3. **Essayer** — avec un GROS jeu (*FF7 Remake*, *KH3*, *Wukong* : un petit jeu comme *Richman 11* passe toujours et
   ne démontre rien) : `tools/kyty/bench.sh <sortie>/kyty_emulator "<bibliothèque>/roms/ps5/Black Myth Wukong"`
   — même écran que le Kyty officiel. Puis `FORCE_NO_BARYCENTRIC=1 tools/kyty/bench.sh …` : le
   même écran encore, par le chemin du téléphone (le parcours `compact` seul). Pour lire les lignes
   LOGF de Kyty (« Select device », « Vulkan fragment shader barycentric: … »), muettes par défaut :
   `KYTY_ARGS="--printf-direction Console"` (le nom de l'énumération, majuscule comprise).
4. **Livrer au serveur** : `tools/kyty/build.sh --server <sortie>`, copier `<sortie>/kyty_emulator`
   dans `<bibliothèque>/cores/ps5/` sous le nom `kyty_emulator-gameflex-<KYTY_RELEASE>`, puis
   relancer une partie : l'image le pose au lancement par-dessus celui de l'éditeur s'il est là
   (`consoles/unpack-emulator.sh`), et le journal de la partie le dit. Aucune reconstruction.
5. **Sa source** : une ligne dans `tools/gpl-sources/manifest.tsv` (le commit amont, celui de ce
   dépôt qui l'a construit). Le registre et ces correctifs partent dans le dépôt public `gameflex`,
   le seul endroit de leur code : pas de `src/` dans les bibliothèques (chantier 34, `#640`).
