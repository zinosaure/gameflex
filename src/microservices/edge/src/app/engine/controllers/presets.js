// Un groupe de boutons sous d'autres noms, d'autres icônes : `replacements`, par le nom que chacun porte dans le groupe.
const replace_nameicontexts = (buttons, replacements) => buttons.map((button) => ({ ...button, ...replacements[button.name] }));

// Virtual-controller layouts — pure data, no React: which buttons a given
// preset shows, where each one sits (portrait `x`/`y`, landscape `xl`), how
// big it is, and what it displays. Consumed by ControllerLayout.jsx, which
// owns the rendering and the input plumbing.
//
// A layout a user has repositioned themselves is persisted as a FULL
// snapshot of one of these arrays (see libs/api.js's
// saveButtonPositioning, and ControllerLayout's own loading effect) and is
// never re-merged with the preset. Editing a preset therefore only affects
// players who have no saved layout for it — and renaming a button silently
// breaks the saved ones, since callbacks are keyed by `name`.
const DEFAULT_BUTTON_SIZE = 50; // pixels
const SMALL_BUTTON_SIZE = 0.85; // multiplier for small buttons
const XSMALL_BUTTON_SIZE = 0.7; // multiplier for small buttons
const LARGE_BUTTON_SIZE = 1.2; // multiplier for large buttons
const XLARGE_BUTTON_SIZE = 1.35; // multiplier for extra large buttons
const XXLARGE_BUTTON_SIZE = 1.5; // multiplier for extra large buttons
const TOUCHPAD_LANDSCAPE_SIZE = 180; // pixels : le pavé tactile de la manette PS4/PS5, en paysage (sa hauteur)
// Sa largeur en paysage : 345 et non 2 × 180 (le porteur, 2026-11-18 : « tu peux diminuer de 15px la largeur du touchpad
// en mode landscape? Ça touche presque les boutons »). Gardée en PROPORTION de sa hauteur (`ratio`, touchpadWidth de
// TouchpadSurface.jsx) : une taille choisie dans l'éditeur de disposition change les deux.
const TOUCHPAD_LANDSCAPE_RATIO = 345 / TOUCHPAD_LANDSCAPE_SIZE;
const STICK_ANALOG_SIZE = 85; // pixels
const N64_C_LIFT_LANDSCAPE = 0.11; // fraction de la colonne : les quatre C de la N64, remontés en paysage

// LES TOUCHES REMONTENT, LES STICKS RESTENT EN BAS (#758 ; le porteur, 2026-11-17 : « remonter les touches un peu plus
// haut et donner plus d'espace aux stick. Tu laisses les sticks vers le bas et les touches tu remontes »). La croix et
// les faces étaient centrées à 0,6 de la colonne en portrait, 0,5 en paysage : leur bas touchait presque le haut des
// sticks (8 px en portrait, 10 en paysage, mesurés sur une partie N64). Elles montent à 0,48 et 0,44 ; Select / Start
// remontent aussi ; en paysage, les gâchettes montent avec elles (L2 / R2 un peu plus : elles sont au-dessus de la croix
// et des faces), sans sortir du haut de la colonne ; en portrait, elles sont déjà en haut. Toutes les manettes partagent
// ces constantes et ces groupes : elles changent ensemble. Une disposition enregistrée par le joueur est une copie
// complète (voir plus haut) : elle ne bouge pas.
const BUTTON_MIDDLE_POSITION_X = 0.5; // middle position for buttons (both x and y)
const BUTTON_MIDDLE_POSITION_Y = 0.48; // middle position for buttons (both x and y)
const BUTTON_MIDDLE_POSITION_X_LANDSCAPE = 0.5; // middle position for buttons in landscape mode (both x and y)
const BUTTON_MIDDLE_POSITION_Y_LANDSCAPE = 0.44; // middle position for buttons in landscape mode (both x and y)
const DPAD_POSITIONS = [
    {
        name: "DPAD_UP",
        column: "left",
        x: BUTTON_MIDDLE_POSITION_X + 0.05,
        y: BUTTON_MIDDLE_POSITION_Y - 0.2,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE + 0.225,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + -0.175,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE,
        },
        icon: "fa-solid fa-arrow-up fs-5",
        group: "dpad",
    },
    {
        name: "DPAD_LEFT",
        column: "left",
        x: BUTTON_MIDDLE_POSITION_X - 0.2,
        y: BUTTON_MIDDLE_POSITION_Y + -0.075,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE - 0.05,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + -0.025,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        icon: "fa-solid fa-arrow-left fs-5",
        group: "dpad",
    },
    {
        name: "DPAD_RIGHT",
        column: "left",
        x: BUTTON_MIDDLE_POSITION_X + 0.3,
        y: BUTTON_MIDDLE_POSITION_Y + -0.075,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE + 0.5,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + -0.025,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        icon: "fa-solid fa-arrow-right fs-5",
        group: "dpad",
    },
    {
        name: "DPAD_DOWN",
        column: "left",
        x: BUTTON_MIDDLE_POSITION_X + 0.05,
        y: BUTTON_MIDDLE_POSITION_Y + 0.05,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE + 0.225,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + 0.125,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        icon: "fa-solid fa-arrow-down fs-5",
        group: "dpad",
    },
    {
        name: "DPAD_UP_LEFT",
        column: "left",
        x: BUTTON_MIDDLE_POSITION_X - 0.17,
        y: BUTTON_MIDDLE_POSITION_Y - 0.19,
        size: DEFAULT_BUTTON_SIZE * XSMALL_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE - 0.03,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + -0.155,
            size: DEFAULT_BUTTON_SIZE * XSMALL_BUTTON_SIZE
        },
        icon: "bi bi-arrow-up-left fs-6",
        diagonal: true,
        group: "dpad",
    },
    {
        name: "DPAD_UP_RIGHT",
        column: "left",
        x: BUTTON_MIDDLE_POSITION_X + 0.27,
        y: BUTTON_MIDDLE_POSITION_Y - 0.19,
        size: DEFAULT_BUTTON_SIZE * XSMALL_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE + 0.48,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + -0.155,
            size: DEFAULT_BUTTON_SIZE * XSMALL_BUTTON_SIZE
        },
        icon: "bi bi-arrow-up-right fs-6",
        diagonal: true,
        group: "dpad",
    },
    {
        name: "DPAD_DOWN_LEFT",
        column: "left",
        x: BUTTON_MIDDLE_POSITION_X - 0.17,
        y: BUTTON_MIDDLE_POSITION_Y + 0.04,
        size: DEFAULT_BUTTON_SIZE * XSMALL_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE - 0.03,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + 0.125,
            size: DEFAULT_BUTTON_SIZE * XSMALL_BUTTON_SIZE
        },
        icon: "bi bi-arrow-down-left fs-6",
        diagonal: true,
        group: "dpad",
    },
    {
        name: "DPAD_DOWN_RIGHT",
        column: "left",
        x: BUTTON_MIDDLE_POSITION_X + 0.27,
        y: BUTTON_MIDDLE_POSITION_Y + 0.04,
        size: DEFAULT_BUTTON_SIZE * XSMALL_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE + 0.48,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + 0.125,
            size: DEFAULT_BUTTON_SIZE * XSMALL_BUTTON_SIZE
        },
        icon: "bi bi-arrow-down-right fs-6",
        diagonal: true,
        group: "dpad",
    },
];

// Presets for different controller types, defining button positions and sizes
// These presets are used to render the virtual controller overlay for different gamepad layouts

// Groupes de boutons partagés — mêmes définitions, réutilisées telles
// quelles par plusieurs manettes. Ils prolongent DPAD_POSITIONS ci-dessus :
// une constante par groupe, assemblée dans l'ordre de la manette.
//
// Les épaules et les sticks sont séparés gauche/droite parce que les
// manettes les déclarent entrelacés (L2, L1, … R2, R1) — garder les deux
// côtés distincts est ce qui permet de substituer sans changer l'ordre
// du tableau, dont dépend l'ordre de rendu (voir ColumnZone).

const PS_FACE_BUTTONS = [
    {
        name: "TRIANGLE",
        column: "right",
        x: BUTTON_MIDDLE_POSITION_X + -0.05,
        y: BUTTON_MIDDLE_POSITION_Y + -0.2,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE + -0.225,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + -0.175,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        icon: "bi bi-triangle fs-5",
        group: "buttons",
    },
    {
        name: "SQUARE",
        column: "right",
        x: BUTTON_MIDDLE_POSITION_X + -0.3,
        y: BUTTON_MIDDLE_POSITION_Y + -0.075,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE - 0.5,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + -0.025,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        icon: "fa-regular fa-square fs-5",
        group: "buttons",
    },
    {
        name: "CIRCLE",
        column: "right",
        x: BUTTON_MIDDLE_POSITION_X + 0.2,
        y: BUTTON_MIDDLE_POSITION_Y + -0.075,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE + 0.05,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + -0.025,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        icon: "fa-regular fa-circle fs-5",
        group: "buttons",
    },
    {
        name: "CROSS",
        column: "right",
        x: BUTTON_MIDDLE_POSITION_X + -0.05,
        y: BUTTON_MIDDLE_POSITION_Y + 0.05,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE + -0.225,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + 0.125,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        icon: "fa-solid fa-xmark fs-3",
        group: "buttons",
    },
];

const DIAMOND_FACE_BUTTONS = replace_nameicontexts(PS_FACE_BUTTONS, {
    "TRIANGLE": {
        name: "X",
        icon: "fa-solid fa-x fs-5"
    },
    "SQUARE": {
        name: "Y",
        icon: "fa-solid fa-y fs-5"
    },
    "CIRCLE": {
        name: "A",
        icon: "fa-solid fa-a fs-5"
    },
    "CROSS": {
        name: "B",
        icon: "fa-solid fa-b fs-5"
    }
});

// LES FACES DE CHAQUE CONSOLE (chantier 112, `#1033`) : ses lettres, à leurs places. Le NOM d'un bouton est la lettre que la
// console lui donne ; sous quel nom le cœur l'entend est dans Controllers.jsx (RETRO_WIRES), jamais ici.
//
// Xbox et Dreamcast : A en bas, B à droite, X à gauche, Y en haut. La Xbox posait ses lettres aux places de la Switch.
const XBOX_FACE_BUTTONS = replace_nameicontexts(PS_FACE_BUTTONS, {
    "TRIANGLE": { name: "Y", icon: "fa-solid fa-y fs-5" },
    "SQUARE": { name: "X", icon: "fa-solid fa-x fs-5" },
    "CIRCLE": { name: "B", icon: "fa-solid fa-b fs-5" },
    "CROSS": { name: "A", icon: "fa-solid fa-a fs-5" },
});
// GameCube : A en bas, plus gros, B à sa gauche, X à sa droite, Y au-dessus.
const GAMECUBE_FACE_BUTTONS = replace_nameicontexts(PS_FACE_BUTTONS, {
    "TRIANGLE": { name: "Y", icon: "fa-solid fa-y fs-5" },
    "SQUARE": { name: "B", icon: "fa-solid fa-b fs-5" },
    "CIRCLE": { name: "X", icon: "fa-solid fa-x fs-5" },
    "CROSS": { name: "A", icon: "fa-solid fa-a fs-5", size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE },
});
// Mega Drive et Saturn : deux rangées de trois, A B C et X Y Z au-dessus, qui montent vers la droite sous le pouce.
const SIX_BUTTON_SIZE = 46; // pixels, en portrait : trois de front dans la colonne
const SIX_BUTTON_SIZE_LANDSCAPE = 56;
const SIX_FACE_BUTTONS = [["A", "B", "C"], ["X", "Y", "Z"]].flatMap((names, row) => names.map((name, column) => ({
    name,
    column: "right",
    x: 0.17 + column * 0.315,
    y: 0.5 - row * 0.19 - column * 0.04,
    size: SIX_BUTTON_SIZE,
    xl: { x: -0.2 + column * 0.37, y: 0.55 - row * 0.2 - column * 0.04, size: SIX_BUTTON_SIZE_LANDSCAPE },
    icon: `fa-solid fa-${name.toLowerCase()} fs-5`,
    group: "buttons",
})));
const SELECT_START_BUTTONS = [
    {
        name: "SELECT",
        column: "left",
        x: 0.9,
        y: 0.15,
        size: DEFAULT_BUTTON_SIZE * SMALL_BUTTON_SIZE,
        xl: {
            x: 1,
            y: 0.06,
            size: DEFAULT_BUTTON_SIZE * SMALL_BUTTON_SIZE
        },
        icon: "fa-solid fa-stop fs-6",
        group: "controls",
    },
    {
        name: "START",
        column: "right",
        x: 0.1,
        y: 0.15,
        size: DEFAULT_BUTTON_SIZE * SMALL_BUTTON_SIZE,
        xl: {
            x: 0,
            y: 0.06,
            size: DEFAULT_BUTTON_SIZE * SMALL_BUTTON_SIZE
        },
        icon: "fa-solid fa-play fs-6",
        group: "controls",
    },
];

// Start seul, au milieu : les consoles sans Select.
const START_BUTTON = [
    {
        name: "START",
        column: "center",
        x: 0.5,
        y: 0.65,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: 0.5,
            y: 0.65,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        icon: "fa-solid fa-play fs-6",
    },
];

const PS_LEFT_SHOULDER_BUTTONS = [
    {
        name: "L2",
        column: "left",
        x: 0.55,
        y: 0,
        size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE,
        xl: {
            x: 0.6,
            y: 0.04,
            size: DEFAULT_BUTTON_SIZE * XLARGE_BUTTON_SIZE
        },
        text: "L2",
        group: "left_shoulders",
    },
    {
        name: "L1",
        column: "left",
        x: 0.2,
        y: 0.1,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: 0.225,
            y: 0.16,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        text: "L1",
        group: "left_shoulders",
    },
];

const PS_RIGHT_SHOULDER_BUTTONS = [
    {
        name: "R2",
        column: "right",
        x: 0.45,
        y: 0,
        size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE,
        xl: {
            x: 0.4,
            y: 0.04,
            size: DEFAULT_BUTTON_SIZE * XLARGE_BUTTON_SIZE
        },
        text: "R2",
        group: "right_shoulders",
    },
    {
        name: "R1",
        column: "right",
        x: 0.8,
        y: 0.1,
        size: DEFAULT_BUTTON_SIZE,
        xl: {
            x: 0.775,
            y: 0.16,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        text: "R1",
        group: "right_shoulders",
    },
];

const AB_FACE_BUTTONS = [
    {
        name: "A",
        column: "right",
        x: BUTTON_MIDDLE_POSITION_X + 0.20,
        y: BUTTON_MIDDLE_POSITION_Y + -0.05,
        size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE + 0.20,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + -0.05,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        icon: "fa-solid fa-a fs-5",
        group: "buttons",
    },
    {
        name: "B",
        column: "right",
        x: BUTTON_MIDDLE_POSITION_X + -0.3,
        y: BUTTON_MIDDLE_POSITION_Y + -0.05,
        size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE,
        xl: {
            x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE + -0.3,
            y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE + -0.05,
            size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
        },
        icon: "fa-solid fa-b fs-5",
        group: "buttons",
    },
];

// Deux boutons côte à côte, sous d'autres noms que A et B.
const twoFaces = (left, right) => replace_nameicontexts(AB_FACE_BUTTONS, { "B": left, "A": right });

// EN PAYSAGE, LES STICKS MONTENT ET RENTRENT VERS LE MILIEU (`#841` ; le porteur, 2026-12-07 : « c'est le stick qui est mal
// placé. Il devrait être plus haut et un peu plus à droite comme les autres manettes », puis « Toutes, mais aussi faut
// bouger le stick droit de la meme facon, effet mirroir ») : en bas de leur colonne, ils étaient sous la rangée ronde du
// bas à gauche (retour, avance rapides, micro, raccourcis du doigt) et sous le bouton du menu. Le gauche passe sous la croix,
// à sa droite (x 1,28 : il déborde de sa colonne vers le milieu), juste au-dessus de la rangée ; le droit en miroir
// (x −0,28). Sur 915 × 412, entre les cercles : 8 px de la croix et des faces, 11 px au-dessus de la rangée. Le portrait
// ne change pas.
const LEFT_STICK_POSITION = [
    {
        name: "LEFT_STICK",
        column: "left",
        x: 0.7,
        y: 0.9,
        size: STICK_ANALOG_SIZE,
        xl: {
            x: 1.28,
            y: 0.64,
            size: STICK_ANALOG_SIZE
        },
        analog: true,
    },
];

const RIGHT_STICK_POSITION = [
    {
        name: "RIGHT_STICK",
        column: "right",
        x: 0.3,
        y: 0.9,
        size: STICK_ANALOG_SIZE,
        xl: {
            x: -0.28,
            y: 0.64,
            size: STICK_ANALOG_SIZE
        },
        analog: true,
    },
];

const LEFT_STICK_CLICK = [
    {
        name: "L3",
        column: "left",
        x: 0.2,
        y: 0.75,
        size: DEFAULT_BUTTON_SIZE * XSMALL_BUTTON_SIZE,
        xl: {
            x: 0.225,
            y: 0.675,
            size: DEFAULT_BUTTON_SIZE * SMALL_BUTTON_SIZE
        },
        text: "L3",
    },
];

const RIGHT_STICK_CLICK = [
    {
        name: "R3",
        column: "right",
        x: 0.8,
        y: 0.75,
        size: DEFAULT_BUTTON_SIZE * XSMALL_BUTTON_SIZE,
        xl: {
            x: 0.775,
            y: 0.675,
            size: DEFAULT_BUTTON_SIZE * SMALL_BUTTON_SIZE
        },
        text: "R3",
    },
];

const LEFT_SHOULDER_BUTTON = [
    {
        name: "L",
        column: "left",
        x: 0.3,
        y: 0,
        size: DEFAULT_BUTTON_SIZE * XLARGE_BUTTON_SIZE,
        xl: {
            x: 0.325,
            y: 0.06,
            size: DEFAULT_BUTTON_SIZE * XLARGE_BUTTON_SIZE
        },
        icon: "fa-solid fa-l fs-5",
    },
];

const RIGHT_SHOULDER_BUTTON = [
    {
        name: "R",
        column: "right",
        x: 0.7,
        y: 0,
        size: DEFAULT_BUTTON_SIZE * XLARGE_BUTTON_SIZE,
        xl: {
            x: 0.675,
            y: 0.06,
            size: DEFAULT_BUTTON_SIZE * XLARGE_BUTTON_SIZE
        },
        icon: "fa-solid fa-r fs-5",
    },
];

// ORDER MATTERS. The settings page builds its picker with
// Object.entries(...), so the FIRST entry is what a fresh picker shows — and
// what the TEST button then streams. It began with the digital ps1 pad, whose
// label is literally "PS1 (v1)", which is why the DualShock never appeared by
// default however often the console→preset map was corrected (reported three
// times: 2026-08-24, 2026-08-25). The map said dualshock; the list said v1;
// the list is what the eye sees.
export const CONTROLLER_PRESETS = {
    ps1: {
        label: "PS1 (v1)",
        rumble: false,
        buttons: [
            ...PS_LEFT_SHOULDER_BUTTONS,
            ...SELECT_START_BUTTONS,
            ...PS_RIGHT_SHOULDER_BUTTONS,
            ...PS_FACE_BUTTONS,
            ...DPAD_POSITIONS,
            ...LEFT_STICK_POSITION,
        ],
    },
    dualshock: {
        label: "PS1/2 (DualShock)",
        rumble: true,
        buttons: [
            ...LEFT_STICK_CLICK,
            ...PS_LEFT_SHOULDER_BUTTONS,
            ...LEFT_STICK_POSITION,
            ...SELECT_START_BUTTONS,
            ...RIGHT_STICK_CLICK,
            ...PS_RIGHT_SHOULDER_BUTTONS,
            ...PS_FACE_BUTTONS,
            ...RIGHT_STICK_POSITION,
            ...DPAD_POSITIONS,
        ],
    },
    // PAS DE BOUTON PS SUR LA PS3 (le porteur, 2026-12-07, `#880` : « pour la PS3 ça devrait même être interdit »).
    dualshock3: {
        label: "PS3 (DualShock 3)",
        rumble: true,
        buttons: [
            ...LEFT_STICK_CLICK,
            ...PS_LEFT_SHOULDER_BUTTONS,
            ...LEFT_STICK_POSITION,
            ...SELECT_START_BUTTONS,
            ...RIGHT_STICK_CLICK,
            ...PS_RIGHT_SHOULDER_BUTTONS,
            ...PS_FACE_BUTTONS,
            ...RIGHT_STICK_POSITION,
            ...DPAD_POSITIONS,
        ],
    },
    dualsense: {
        label: "PS4 (DualShock 4) / PS5 (DualSense)",
        rumble: true,
        buttons: [
            {
                // EN PAYSAGE, PRESQUE TOUT LE MILIEU DE L'ÉCRAN (#758 ; le porteur, 2026-11-17, deux dessins : « Il faut
                // que ça soit à la taille comme j'ai dessiné. En mode landscape seulement », puis « Encore plus gros […]
                // ça doit prendre presque toute l'écran du milieu ») : 400 × 200, puis « réduire la taille du touchpad de
                // 10% » : 360 × 180 (la surface fait deux fois sa taille en largeur, TouchpadSurface.jsx), entre la
                // croix et les faces d'un S25 tenu à l'horizontale ; centré à 0,27 de la colonne du milieu, au-dessus du
                // bouton PS et de la zone du stick flottant.
                //
                // EN PORTRAIT, SA TAILLE, PLUS HAUT (le porteur : « La taille était bonne c'était le positionnement de
                // l'axe Y qui n'était pas bon ») : 100 × 50, centré à −0,06 de la colonne au lieu de 0 — son bas passe
                // au-dessus de « ••• » et « ≡ ».
                name: "TOUCHPAD",
                column: "center",
                x: 0.5,
                y: -0.06,
                size: DEFAULT_BUTTON_SIZE,
                xl: {
                    x: 0.5,
                    y: 0.27,
                    size: TOUCHPAD_LANDSCAPE_SIZE,
                    ratio: TOUCHPAD_LANDSCAPE_RATIO,
                },
                icon: "bi bi-square fs-1",
            },
            {
                name: "PS",
                column: "center",
                x: 0.5,
                y: 0.7,
                size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE,
                xl: {
                    x: 0.5,
                    y: 0.9,
                    size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
                },
                icon: "bi bi-playstation fs-4",
            },
            ...LEFT_STICK_CLICK,
            ...PS_LEFT_SHOULDER_BUTTONS,
            ...LEFT_STICK_POSITION,
            ...replace_nameicontexts(SELECT_START_BUTTONS, {
                "SELECT": {
                    name: "SHARE",
                    icon: "bi bi-three-dots fs-5",
                },
                "START": {
                    name: "OPTIONS",
                    icon: "fa-solid fa-bars fs-5",
                }
            }),
            ...RIGHT_STICK_CLICK,
            ...PS_RIGHT_SHOULDER_BUTTONS,
            ...PS_FACE_BUTTONS,
            ...RIGHT_STICK_POSITION,
            ...DPAD_POSITIONS,
        ],
    },
    psp: {
        label: "PSP/PSVita",
        rumble: false,
        buttons: [
            ...LEFT_SHOULDER_BUTTON,
            ...LEFT_STICK_POSITION,
            ...SELECT_START_BUTTONS,
            ...RIGHT_SHOULDER_BUTTON,
            ...PS_FACE_BUTTONS,
            ...RIGHT_STICK_POSITION,
            ...DPAD_POSITIONS,
        ],
    },
    nes: {
        label: "Nintendo Entertainment System (NES)",
        rumble: false,
        buttons: [
            ...LEFT_STICK_POSITION,
            ...SELECT_START_BUTTONS,
            ...AB_FACE_BUTTONS,
            ...DPAD_POSITIONS,
        ],
    },
    snes: {
        label: "Super Nintendo Entertainment System (SNES)",
        rumble: false,
        buttons: [
            ...LEFT_SHOULDER_BUTTON,
            ...LEFT_STICK_POSITION,
            ...SELECT_START_BUTTONS,
            ...RIGHT_SHOULDER_BUTTON,
            ...DIAMOND_FACE_BUTTONS,
            ...DPAD_POSITIONS,
        ],
    },
    gba: {
        label: "Game Boy Advance",
        rumble: false,
        buttons: [
            ...LEFT_SHOULDER_BUTTON,
            ...LEFT_STICK_POSITION,
            ...SELECT_START_BUTTONS,
            ...RIGHT_SHOULDER_BUTTON,
            ...AB_FACE_BUTTONS,
            ...DPAD_POSITIONS,
        ],
    },
    // LA SOURIS À L'ÉCRAN (`#1100` ; le porteur, 2026-12-31 : « la version mouse […] un stick gauche pour bouger et 2 boutons à droite pour faire clique
    // droit/gauche ») : ce que devient la manette dessinée d'un jeu PC ou Steam, le mode souris allumé (pc-games.js). `pointer` : ce n'est la manette
    // d'aucune console, elle n'a pas de touches à régler. Son stick ne prend que ses abords (`zone`) : ailleurs sur l'image, le doigt clique là où il touche.
    mouse: {
        labelKey: "play.mouseMode.drawn",
        pointer: true,
        rumble: false,
        buttons: [
            {
                name: "LEFT_STICK",
                column: "left",
                x: BUTTON_MIDDLE_POSITION_X,
                y: BUTTON_MIDDLE_POSITION_Y,
                size: STICK_ANALOG_SIZE * LARGE_BUTTON_SIZE,
                xl: { x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE, y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE, size: STICK_ANALOG_SIZE * LARGE_BUTTON_SIZE },
                analog: true,
                zone: "near",
            },
            ...twoFaces({ name: "CLICK_LEFT", icon: "mouse-left" }, { name: "CLICK_RIGHT", icon: "mouse-right" }),
            {
                name: "KEYBOARD",
                column: "right",
                x: BUTTON_MIDDLE_POSITION_X - 0.05,
                y: BUTTON_MIDDLE_POSITION_Y - 0.3,
                size: DEFAULT_BUTTON_SIZE,
                xl: { x: BUTTON_MIDDLE_POSITION_X_LANDSCAPE - 0.05, y: BUTTON_MIDDLE_POSITION_Y_LANDSCAPE - 0.3, size: DEFAULT_BUTTON_SIZE },
                icon: "bi-keyboard",
            },
        ],
    },
    xbox: {
        label: "Xbox/Xbox 360",
        rumble: true,
        buttons: [
            // LES GÂCHETTES EN HAUT, comme L2 et ZL des autres manettes (#1079 ; elles étaient sous LB et RB jusqu'au 2026-12-30, l'inverse d'une vraie).
            ...replace_nameicontexts(PS_LEFT_SHOULDER_BUTTONS, {
                "L2": {
                    name: "LT",
                    text: "LT",
                },
                "L1": {
                    name: "LB",
                    text: "LB",
                }
            }),
            ...replace_nameicontexts(PS_RIGHT_SHOULDER_BUTTONS, {
                "R2": {
                    name: "RT",
                    text: "RT",
                },
                "R1": {
                    name: "RB",
                    text: "RB",
                }
            }),
            ...replace_nameicontexts(LEFT_STICK_CLICK, {
                "L3": {
                    name: "LS",
                    text: "LS",
                }
            }),
            ...LEFT_STICK_POSITION,
            ...SELECT_START_BUTTONS,
            ...replace_nameicontexts(RIGHT_STICK_CLICK, {
                "R3": {
                    name: "RS",
                    text: "RS",
                }
            }),
            ...XBOX_FACE_BUTTONS,
            ...RIGHT_STICK_POSITION,
            ...DPAD_POSITIONS,
        ],
    },
    joycon: {
        label: "Nintendo Switch",
        rumble: true,
        buttons: [
            ...replace_nameicontexts(PS_LEFT_SHOULDER_BUTTONS, {
                "L2": {
                    name: "ZL",
                    text: "ZL",
                },
                "L1": {
                    name: "L",
                    text: "L",
                }
            }),
            ...replace_nameicontexts(PS_RIGHT_SHOULDER_BUTTONS, {
                "R2": {
                    name: "ZR",
                    text: "ZR",
                },
                "R1": {
                    name: "R",
                    text: "R",
                }
            }),
            ...replace_nameicontexts(SELECT_START_BUTTONS, {
                "SELECT": {
                    name: "MINUS",
                    icon: "fa-solid fa-minus fs-6",
                },
                "START": {
                    name: "PLUS",
                    icon: "fa-solid fa-plus fs-6",
                }
            }),
            // L'APPUI SUR LES STICKS (#758 ; le porteur, 2026-11-17 : « sur Nintendo Switch et Switch 2, apparemment il
            // manque les boutons (équivalent) L3 et R3 ») : les petits ronds des manettes PlayStation, aux mêmes places
            // — la croix et les faces sont les mêmes. Toute la chaîne existait déjà, seul le dessin manquait : L3 / R3 →
            // `lstick` / `rstick` (streamex/controllers/NintendoSwitch.jsx) → gp:L3 / gp:R3 (profiles/switch.json,
            // switch2.json) → les bits L3 / R3 du serveur cemuhook (shared/cemuhook), liés à button_lstick /
            // button_rstick dans l'adapter.json d'Eden, de Citron et de Lichii ; au téléphone, les bits libretro 14 / 15.
            ...LEFT_STICK_CLICK,
            ...LEFT_STICK_POSITION,
            ...DIAMOND_FACE_BUTTONS,
            ...RIGHT_STICK_CLICK,
            ...RIGHT_STICK_POSITION,
            ...DPAD_POSITIONS,
        ],
    },
    n64: {
        label: "Nintendo 64",
        rumble: true,
        buttons: [
            {
                // LE NOM EST LA CLÉ LIBRETRO, PAS L'ÉTIQUETTE.
                //
                // `name` est ce que le hook traduit en indice RetroPad
                // (RETRO_BUTTON_INDEX, Controllers.jsx) ; le joueur, lui, ne
                // voit que `text`/`icon`. Écrit « Z », ce bouton ne
                // correspondait à aucune clé : RETRO_BUTTON_INDEX["Z"] vaut
                // undefined, et l'appui partait dans le vide — la visée
                // d'Ocarina, entre autres (2026-09-08).
                //
                // mupen64plus_next place le Z de la N64 sur L2. L'étiquette
                // reste « Z », qui est ce que le joueur cherche.
                name: "L2",
                column: "center",
                x: 0.5,
                y: 0,
                size: DEFAULT_BUTTON_SIZE * XXLARGE_BUTTON_SIZE,
                xl: {
                    x: 0.5,
                    y: 0.45,
                    size: DEFAULT_BUTTON_SIZE * XXLARGE_BUTTON_SIZE
                },
                text: "Z",
            },
            {
                name: "START",
                column: "center",
                x: 0.5,
                y: 0.7,
                size: DEFAULT_BUTTON_SIZE * XLARGE_BUTTON_SIZE,
                xl: {
                    x: 0.5,
                    y: 0.7,
                    size: DEFAULT_BUTTON_SIZE * XXLARGE_BUTTON_SIZE
                },
                icon: "fa-solid fa-play fs-6",
            },
            ...LEFT_STICK_POSITION,
            ...LEFT_SHOULDER_BUTTON,
            ...RIGHT_SHOULDER_BUTTON,
            // EN PAYSAGE, LES QUATRE C REMONTENT (le porteur, 2026-11-17 : « Remonte les 4 C pour N64 ») de 0,11 de la
            // colonne : A et B se rangent alors côte à côte au-dessus du bouton du menu, le bas du C du bas 10 px
            // au-dessus d'eux (892 × 412). Le C du haut reste à 6 px de R. Le portrait ne change pas.
            ...replace_nameicontexts(PS_FACE_BUTTONS, {
                "TRIANGLE": {
                    name: "C_UP",
                    icon: "fa-solid fa-arrow-up fs-6",
                },
                "SQUARE": {
                    name: "C_LEFT",
                    icon: "fa-solid fa-arrow-left fs-6",
                },
                "CIRCLE": {
                    name: "C_RIGHT",
                    icon: "fa-solid fa-arrow-right fs-6",
                },
                "CROSS": {
                    name: "C_DOWN",
                    icon: "fa-solid fa-arrow-down fs-6",
                }
            }).map((button) => ({ ...button, xl: { ...button.xl, y: button.xl.y - N64_C_LIFT_LANDSCAPE } })),
            // EN PAYSAGE, A ET B REMONTENT (#758 ; le porteur, 2026-11-17 : « il faut remonter les touches A et B de
            // N64 en landscape ») : le bouton du menu, dans le coin en bas à droite (24 px du bas, 12 de la droite),
            // couvrait le A. A et B montent côte à côte juste au-dessus de lui, 8 px d'écart (892 × 412 : leur bas à
            // 329, le haut du menu à 337) ; les quatre C ont remonté pour leur faire place. Le portrait ne change pas.
            {
                name: "B",
                column: "right",
                x: 0.25,
                y: 0.9,
                size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE,
                xl: {
                    x: 0.25,
                    y: 0.69,
                    size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
                },
                icon: "fa-solid fa-b fs-5",
            },
            {
                name: "A",
                column: "right",
                x: 0.7,
                y: 0.9,
                size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE,
                xl: {
                    x: 0.7,
                    y: 0.69,
                    size: DEFAULT_BUTTON_SIZE * LARGE_BUTTON_SIZE
                },
                icon: "fa-solid fa-a fs-5",
            },
            ...DPAD_POSITIONS,
        ],
    },
    // GameCube : L et R, ses deux gâchettes, le petit Z au-dessus de R ; le stick droit est le stick C.
    gamecube: {
        label: "GameCube",
        rumble: true,
        buttons: [
            ...LEFT_SHOULDER_BUTTON,
            ...LEFT_STICK_POSITION,
            ...START_BUTTON,
            ...replace_nameicontexts(PS_RIGHT_SHOULDER_BUTTONS, {
                "R2": { name: "R", text: "R" },
                "R1": { name: "Z", text: "Z" },
            }),
            ...GAMECUBE_FACE_BUTTONS,
            ...RIGHT_STICK_POSITION,
            ...DPAD_POSITIONS,
        ],
    },
    // La Wiimote : A, B, 1, 2, − et +, et la secouer, que Dolphin entend comme un bouton.
    wii: {
        label: "Wii (Wiimote)",
        rumble: false,
        buttons: [
            ...LEFT_STICK_POSITION,
            ...replace_nameicontexts(SELECT_START_BUTTONS, {
                "SELECT": { name: "MINUS", icon: "fa-solid fa-minus fs-6" },
                "START": { name: "PLUS", icon: "fa-solid fa-plus fs-6" },
            }),
            ...replace_nameicontexts(RIGHT_SHOULDER_BUTTON, { "R": { name: "SHAKE", icon: "bi bi-phone-vibrate fs-4" } }),
            ...replace_nameicontexts(DIAMOND_FACE_BUTTONS, {
                "X": { name: "1", icon: "fa-solid fa-1 fs-5" },
                "Y": { name: "2", icon: "fa-solid fa-2 fs-5" },
            }),
            ...RIGHT_STICK_POSITION,
            ...DPAD_POSITIONS,
        ],
    },
    dreamcast: {
        label: "Dreamcast",
        rumble: true,
        buttons: [
            ...LEFT_SHOULDER_BUTTON,
            ...LEFT_STICK_POSITION,
            ...START_BUTTON,
            ...RIGHT_SHOULDER_BUTTON,
            ...XBOX_FACE_BUTTONS,
            ...DPAD_POSITIONS,
        ],
    },
    saturn: {
        label: "Saturn",
        rumble: false,
        buttons: [
            ...LEFT_SHOULDER_BUTTON,
            ...LEFT_STICK_POSITION,
            ...START_BUTTON,
            ...RIGHT_SHOULDER_BUTTON,
            ...SIX_FACE_BUTTONS,
            ...DPAD_POSITIONS,
        ],
    },
    // La manette à six boutons de la Mega Drive. Avant le chantier 112 : une croix de faces A, B, X, Y et deux gâchettes X et
    // Z — deux boutons X, et un A qui faisait C.
    genesis: {
        label: "Mega Drive / Genesis",
        rumble: false,
        buttons: [
            ...LEFT_STICK_POSITION,
            ...START_BUTTON,
            ...SIX_FACE_BUTTONS,
            ...DPAD_POSITIONS,
        ],
    },
    // La Master System et la Game Gear : 1 et 2, et Pause, que le jeu entend comme Start.
    sms: {
        label: "Master System / Game Gear",
        rumble: false,
        buttons: [
            ...LEFT_STICK_POSITION,
            ...START_BUTTON,
            ...twoFaces({ name: "1", icon: "fa-solid fa-1 fs-5" }, { name: "2", icon: "fa-solid fa-2 fs-5" }),
            ...DPAD_POSITIONS,
        ],
    },
    // La Neo Geo Pocket : A à gauche, B à droite, et Option.
    ngp: {
        label: "Neo Geo Pocket",
        rumble: false,
        buttons: [
            ...LEFT_STICK_POSITION,
            ...replace_nameicontexts(START_BUTTON, { "START": { name: "OPTION" } }),
            ...twoFaces({ name: "A", icon: "fa-solid fa-a fs-5" }, { name: "B", icon: "fa-solid fa-b fs-5" }),
            ...DPAD_POSITIONS,
        ],
    },
    // La Neo Geo : A en bas, B à droite, C à gauche, D en haut, comme sur la manette de la Neo Geo CD ; Select y met une pièce.
    neogeo: {
        label: "Neo Geo",
        rumble: false,
        buttons: [
            ...LEFT_STICK_POSITION,
            ...SELECT_START_BUTTONS,
            ...replace_nameicontexts(XBOX_FACE_BUTTONS, {
                "X": { name: "C", icon: "fa-solid fa-c fs-5" },
                "Y": { name: "D", icon: "fa-solid fa-d fs-5" },
            }),
            ...DPAD_POSITIONS,
        ],
    },
    // La PC Engine : II à gauche, I à droite, Select et Run. Les quatre autres boutons des rares jeux à six : sur une vraie manette.
    pce: {
        label: "PC Engine / TurboGrafx-16",
        rumble: false,
        buttons: [
            ...LEFT_STICK_POSITION,
            ...replace_nameicontexts(SELECT_START_BUTTONS, { "START": { name: "RUN" } }),
            ...twoFaces({ name: "II", icon: null, text: "II" }, { name: "I", icon: null, text: "I" }),
            ...DPAD_POSITIONS,
        ],
    },
    default: {
        label: "GameFlex's Gamepad",
        rumble: false,
        buttons: [
            ...LEFT_SHOULDER_BUTTON,
            ...LEFT_STICK_POSITION,
            ...SELECT_START_BUTTONS,
            ...RIGHT_SHOULDER_BUTTON,
            ...DIAMOND_FACE_BUTTONS,
            ...RIGHT_STICK_POSITION,
            ...DPAD_POSITIONS,
        ],
    },
};
