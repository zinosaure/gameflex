import NintendoSwitchPad, { BUTTON_TO_PROFILE_ID as SWITCH_NAMES } from "./NintendoSwitch.jsx";
import PlayStation3Pad, { BUTTON_TO_PROFILE_ID as PS3_NAMES } from "./PlayStation3.jsx";
import PlayStation4Pad, { BUTTON_TO_PROFILE_ID as PS4_NAMES } from "./PlayStation4.jsx";
import XboxPad, { BUTTON_TO_PROFILE_ID as XBOX_NAMES } from "./Xbox.jsx";

// The console → on-screen-pad lookup streamex's own Player.jsx used to
// declare locally — moved here so stream/shared/controller-layout.js (the
// single resolver every platform's Player.jsx now goes through) can import
// it without reaching into Player.jsx itself.
export const CONSOLE_PADS = {
	switch: NintendoSwitchPad,
	// La Switch 2 (#644) : les mêmes boutons que la Switch, et le même profil
	// (profiles.go range toute console inconnue sous celui de la Switch).
	switch2: NintendoSwitchPad,
	ps3: PlayStation3Pad,
	// La PS4 a SA manette depuis le 2026-09-08 : elle empruntait celle de la
	// PS3, qui n'a ni SHARE ni OPTIONS — le joueur voyait donc SELECT et
	// START, des boutons qui ne sont pas sur sa manette. Voir
	// PlayStation4.jsx, y compris pour pourquoi le pavé tactile n'y est
	// toujours pas dessiné.
	ps4: PlayStation4Pad,
	// La PS5 reprend le pad de la PS4, et ce n'est pas un pis-aller : le
	// gabarit qu'il dessine s'appelle `dualsense` et se présente lui-même
	// comme « PS4 (DualShock 4) / PS5 (DualSense) » (presets.js) — c'est le
	// MÊME dessin pour les deux, boutons Create/Options compris, qui sont des
	// icônes (`•••`, `≡`) et non des mots, donc justes de part et d'autre.
	// Et PlayStation4.jsx mappe déjà SHARE/OPTIONS sur `select`/`start`,
	// exactement les identifiants que `ps5.json` déclare (il hérite du profil
	// PS3, comme celui de la PS4). Tout ce qui s'affiche envoie quelque chose.
	//
	// Sans cette ligne, `CONSOLE_PADS[...]` rendait null : le jeu tournait, la
	// manette 1/4 était bien prise, et l'écran n'avait aucun pad — le
	// commutateur du menu disait « Visible » et ne montrait rien (2026-09-10,
	// même famille que la Wii U juste en dessous).
	ps5: PlayStation4Pad,
	xbox: XboxPad,
	// La Xbox 360 a le même profil que la Xbox (xbox360.json déclare les
	// mêmes identifiants, profiles.go les range sous la même manette) — et
	// le dessin est déjà celui d'une manette de 360.
	xbox360: XboxPad,
	// Les ports PC (chantier 40) : tous lisent une manette SDL moderne, que
	// leur image mappe comme celle de la Xbox 360 (profiles.go les range
	// sous la même manette).
	ports: XboxPad,
	// LES JEUX PC ET STEAM (chantiers 97 et 98) n'ont pas de ligne ici : leur partie porte dans `pad` la manette que le joueur
	// choisit (xbox360, switch2, ps5 : leurs dessins ci-dessus), et le jeu entend toujours une Xbox 360 (pc-games.js).
	// La Wii U emprunte la manette de la Switch, et ce n'est pas un
	// à-peu-près : son GamePad porte les MÊMES boutons (A/B/X/Y aux mêmes
	// positions, L/R, ZL/ZR, +/-, deux sticks cliquables), et surtout
	// wiiu.json déclare exactement les mêmes identifiants que switch.json
	// (vérifié fichier contre fichier). Sans cette ligne, `CONSOLE_PADS[...]`
	// rendait null et la console n'avait AUCUNE manette à l'écran — signalé
	// dès la première partie Wii U (2026-09-08).
	wiiu: NintendoSwitchPad,
};

// What to CALL the pad in the settings panel ("Show the … controller on
// screen"). Keyed by console — except when the caller supplies its own pad
// (PerformStream previewing one specific layout), in which case it names it
// via controllerLabel/resolveControllerLayout's own overrideLabel instead.
export const CONSOLE_PAD_LABELS = {
	switch: "Nintendo Switch",
	switch2: "Nintendo Switch 2",
	ps3: "PS3 (DualShock 3)",
	ps4: "PS4 (DualShock 4)",
	ps5: "PS5 (DualSense)",
	xbox: "Xbox (360)",
	xbox360: "Xbox 360",
	ports: "Xbox",
	wiiu: "Wii U (GamePad)",
};

// LES NOMS DU DESSIN VERS LE PROFIL, par console (`#922`) : la table de chaque manette dessinée, celle par laquelle ce que
// fait une manette physique (des noms de la manette virtuelle : CROSS, LB, DPAD_UP ; engine/controllers/default-mapping.js)
// trouve les boutons du profil (use-streamex-physical-input.js). Les mêmes consoles que CONSOLE_PADS, avec le même dessin.
export const CONSOLE_PROFILE_NAMES = {
	switch: SWITCH_NAMES,
	switch2: SWITCH_NAMES,
	ps3: PS3_NAMES,
	ps4: PS4_NAMES,
	ps5: PS4_NAMES,
	xbox: XBOX_NAMES,
	xbox360: XBOX_NAMES,
	ports: XBOX_NAMES,
	wiiu: SWITCH_NAMES,
};
