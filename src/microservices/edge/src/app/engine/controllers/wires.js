// LA MANETTE DE CHAQUE CONSOLE, ET SOUS QUELS NOMS SON ÉMULATEUR ENTEND SES BOUTONS — des données et une fonction pure, sans
// aucun import (tools/audit/controllers.mjs les vérifie contre ce que chaque cœur déclare). Le dessin est dans presets.js, ce
// que fait une manette physique dans default-mapping.js.

// Retro-gaming — libretro RETRO_DEVICE_ID_JOYPAD_* bit index per name (see
// the deleted gameflex/shared/gamepadOverlay.js's own RETRO_BUTTON_INDEX for
// the original 14, uppercased/DPAD_-prefixed to match this file's button
// naming). This is what actually has to be sent over the WebRTC DataChannel
// (stream/retrogaming/hooks/use-retro-streaming-connection.js's sendButton -> Go backend's
// s.inputStates[player][ButtonID], read by the libretro core itself) — NOT
// a Gamepad API button position, which is a completely different index space
// (12 is DPAD_UP there, RETRO_DEVICE_ID_JOYPAD_L2 here).
// PS-style face/shoulder button names (dualshock/dualshock3/psp presets —
// ControllerLayout.jsx) alias the SAME libretro bit as their SNES-
// style equivalent, matched by PHYSICAL POSITION on the pad (the standard
// RetroArch/libretro convention for every PSX/PSP core): Cross (bottom) =
// B, Circle (right) = A, Square (left) = Y, Triangle (top) = X, L1 = L,
// R1 = R. Missing before — those 4 face buttons and L1/R1 always looked up
// as undefined, so the outgoing message had no `button` field at all
// (JSON.stringify drops it) and the Go backend silently no-opped it
// (`if in.ButtonID != nil && ...`) — confirmed via a real report: Triangle/
// Circle/Square/Cross dead on PSX/PSP (and, before this fix, L1/R1 too).
export const RETRO_BUTTON_INDEX = {
    B: 0,
    Y: 1,
    SELECT: 2,
    START: 3,
    DPAD_UP: 4,
    DPAD_DOWN: 5,
    DPAD_LEFT: 6,
    DPAD_RIGHT: 7,
    A: 8,
    X: 9,
    L: 10,
    R: 11,
    L2: 12,
    R2: 13,
    // L3/R3 (stick-click) — real libretro bits, per spec (RETRO_DEVICE_ID_
    // JOYPAD_L3/R3 = 14/15), just never wired before since the old retro-
    // gaming UI had no stick-click button at all. Go's inputStates is
    // [32]int16 per player (stream_session.go), plenty of room.
    L3: 14,
    R3: 15,
    CROSS: 0,
    SQUARE: 1,
    CIRCLE: 8,
    TRIANGLE: 9,
    L1: 10,
    R1: 11,
    // LA MANETTE PS4/PS5 DESSINÉE (dualsense) nomme Start et Select OPTIONS
    // et SHARE, et son pavé tactile TOUCHPAD : absents de cette table, ils
    // envoyaient un index vide, et Options ne faisait rien sur la PS4 et la
    // PS5 du téléphone (le porteur, 2026-10-27, FF7 Remake). Share et le
    // pavé pressent tous deux SELECT, la touche du pavé tactile des tables
    // de GlibcGuest — comme au serveur, où Share devient « select », que
    // shadPS4 lit comme le pavé (`touchpad_center = back`).
    OPTIONS: 3,
    SHARE: 2,
    TOUCHPAD: 2,
    // LE BOUTON PS DESSINÉ (la DualSense de la PS4/PS5 ; la PS3 n'en a plus,
    // `#880`) — pas un bit libretro (ils s'arrêtent à 15) : l'index du bouton
    // « guide » de la Gamepad API. Un cœur libretro ne le demande jamais ; le
    // pont X du téléphone en fait la touche de son profil. Le guide d'une
    // manette physique, lui, n'arrive plus jusqu'ici : il ouvre le menu.
    PS: 16,
};

// SOUS QUEL NOM CHAQUE CONSOLE REÇOIT SES BOUTONS (chantier 112, `#1033`). Un cœur libretro n'entend pas les lettres de sa
// console : il entend celles d'une Super Nintendo (RETRO_BUTTON_INDEX), et décide où elles vont. Le A de la N64 est leur B, celui
// de la Dreamcast aussi, celui de la Mega Drive leur Y. Cette table le dit, manette par manette, pour chaque bouton dont le
// nom n'est pas déjà le bon. ELLE VIENT DES CŒURS EUX-MÊMES, qui déclarent leurs boutons (SET_INPUT_DESCRIPTORS), interrogés
// un à un le 2026-12-28 (docs/reports/2026-12-28-la-manette-de-chaque-console/) ; `xbox` et `joycon` servent au
// téléphone, dont les émulateurs de bureau reçoivent les mêmes numéros (GlibcGuest.java, cemuhook_pads.go).
//
// Sans elle, la manette dessinée mentait : sur N64, A ne faisait rien et B faisait A.
const RETRO_WIRES = {
    n64: { A: "B", B: "Y" },
    gamecube: { L: "L2", R: "R2", Z: "R" },
    wii: { 1: "X", 2: "Y", PLUS: "START", MINUS: "SELECT", SHAKE: "R2" },
    dreamcast: { A: "B", B: "A", X: "Y", Y: "X", L: "L2", R: "R2" },
    saturn: { A: "B", B: "A", C: "R", X: "Y", Y: "X", Z: "L", L: "L2", R: "R2" },
    genesis: { A: "Y", C: "A", X: "L", Y: "X", Z: "R", MODE: "SELECT" },
    sms: { 1: "B", 2: "A" },
    ngp: { A: "B", B: "A", OPTION: "START" },
    neogeo: { A: "B", B: "A", C: "Y", D: "X" },
    pce: { I: "A", II: "B", III: "Y", IV: "X", V: "L", VI: "R", RUN: "START" },
    xbox: { A: "B", B: "A", X: "Y", Y: "X", LB: "L", RB: "R", LT: "L2", RT: "R2", LS: "L3", RS: "R3" },
    joycon: { ZL: "L2", ZR: "R2", MINUS: "SELECT", PLUS: "START" },
};

// 8-way d-pad corners: libretro cores combine two held directions natively,
// so a corner sends BOTH direction bits — the same trick streamex's server
// does in its padHatDirs. Shared by Streaming.jsx's on-screen
// pad and by keyboard chords (ArrowDown+ArrowRight → DPAD_DOWN_RIGHT).
const RETRO_DIAGONAL_BUTTONS = {
    DPAD_UP_LEFT: ["DPAD_UP", "DPAD_LEFT"],
    DPAD_UP_RIGHT: ["DPAD_UP", "DPAD_RIGHT"],
    DPAD_DOWN_LEFT: ["DPAD_DOWN", "DPAD_LEFT"],
    DPAD_DOWN_RIGHT: ["DPAD_DOWN", "DPAD_RIGHT"],
};

// Les bits libretro d'un bouton d'une manette virtuelle, par son nom ; une diagonale en a deux, un nom inconnu aucun.
export const retroBits = (controllerName, name) => (RETRO_DIAGONAL_BUTTONS[name] || [RETRO_WIRES[controllerName]?.[name] || name])
    .map((wire) => RETRO_BUTTON_INDEX[wire]).filter((bit) => bit !== undefined);

// LA MANETTE VIRTUELLE DE CHAQUE CONSOLE (son nom dans CONTROLLER_PRESETS) : celle qu'on dessine, et celle dont une manette
// physique ou le clavier tiennent les boutons. Une console absente a `default`.
export const RETRO_CONTROLLER_PRESET_MAP = {
    nes: "nes",
    snes: "snes",
    gb: "nes",
    gbc: "nes",
    gba: "gba",
    megadrive: "genesis",
    genesis: "genesis",
    // Une manette à deux boutons, 1 et 2 (chantier 112).
    sms: "sms",
    // PS1 defaults to the DUALSHOCK (2026-08-25). It is what the child
    // switches port 0 to on every ps1 session, so it is also what the
    // keyboard/physical-gamepad mapping and the rumble flag must assume —
    // this map feeds all three, plus the settings page's preset list.
    // Leaving it on the digital pad made the on-screen controller and the
    // mapping profile disagree about the same session, which is exactly the
    // failure resolveControllerLayout was written to prevent. The digital
    // pad is still one click away in the session's own PS1 picker.
    ps1: "dualshock",
    psx: "dualshock",
    // PS2 renders through the same DualShock preset as psx — both cores
    // (pcsx2/play) read the same libretro button bits.
    ps2: "dualshock",
    psp: "psp",
    n64: "n64",
    // La GameCube empruntait la manette de la N64 : sans X, sans Y, sans gâchette R, et son Z faisait L (chantier 112).
    gc: "gamecube",
    wii: "wii",
    dreamcast: "dreamcast",
    saturn: "saturn",
    ngp: "ngp",
    neogeo: "neogeo",
    pce: "pce",
    // A, B, et leurs deux boutons du dessus (Option 1 et 2 de la Lynx) : la manette de la Game Boy Advance.
    lynx: "gba",
    wswan: "gba",
    nds: "snes",
    switch: "joycon",
    // La Switch 2 (#644) : les mêmes boutons que la Switch.
    switch2: "joycon",
    // LES CONSOLES DE BUREAU DU TÉLÉPHONE (2026-10-11). Sur le serveur, ce
    // sont des sessions streamex, et leur manette vient de
    // streamex/controllers (CONSOLE_PADS) ; sur le téléphone, une PS3 tourne
    // dans l'application et sa session est « device » — elle passe donc par
    // CETTE table, qui ne la connaissait pas : le porteur avait le pad
    // générique (X/Y/A/B, L/R seuls) au lieu d'une DualShock 3. Les mêmes
    // dessins que le serveur, à la Wii U près, qui y emprunte déjà celui de
    // la Switch.
    ps3: "dualshock3",
    ps4: "dualsense",
    ps5: "dualsense",
    xbox: "xbox",
    xbox360: "xbox",
    wiiu: "joycon",
    // Les ports PC (chantier 40) lisent une manette SDL moderne : celle de
    // la Xbox.
    ports: "xbox",
};
