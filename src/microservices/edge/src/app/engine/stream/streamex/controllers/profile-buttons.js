import { MENU_BUTTON } from "../../../controllers/default-mapping.js";

// Le pont entre le vocabulaire du DESSIN (`CROSS`, `DPAD_UP`) et les
// identifiants du PROFIL de la console (`cross`, `dup`, servis par
// /profile.json).
//
// Ce fichier existe parce que la même fonction était recopiée dans les QUATRE
// pads streamex — à l'octet près, vérifié par empreinte. Une correction sur
// l'une des copies (il y en a eu : les deux replis ci-dessous datent du
// 2026-09-07) ne se propageait pas aux trois autres.

// resolveProfileButton — trouve l'entrée de profil qui correspond à un nom du
// gabarit.
//
// La table de traduction reste utile : elle relie un vocabulaire d'affichage
// (`DPAD_UP`) à un identifiant qu'aucune règle simple ne dérive (`dup`). Mais
// on ne s'y arrête plus : à défaut, le nom est essayé tel quel, puis en
// minuscules. Trois chances de trouver au lieu d'une, sur des vocabulaires qui
// ont divergé trois fois dans la même journée.
export function resolveProfileButton(profileButtons, mapping, name) {
	const candidates = [mapping[name], name, String(name).toLowerCase()];

	for (const candidate of candidates) {
		if (!candidate) {
			continue;
		}

		const found = profileButtons.find((entry) => entry.id === candidate);
		if (found) {
			return found;
		}
	}

	return null;
}

// LES BOUTONS DU PROFIL QUE TIENT UNE MANETTE PHYSIQUE (`#922`) : ses touches tenues (les rangs de l'API Gamepad, en
// chaînes), lues par ce qu'elle fait sur la manette virtuelle de la partie (`mapping`, effectiveMapping), puis par la table du
// dessin de la console vers le profil (`names`). Les règles du rétro (heldBits) : un accord (« 12+15 ») vaut quand toutes ses
// touches sont tenues, et elles ne valent plus seules. Une diagonale que le profil n'a pas (la PS3, la Xbox) part en ses
// deux directions. HOME ouvre le menu de la partie et n'atteint jamais le jeu (engine/libs/key-mapping.js, MENU_BUTTON) — pas
// même le « home » d'un profil (la Xbox).
const DIAGONALS = {
	DPAD_UP_LEFT: ["DPAD_UP", "DPAD_LEFT"],
	DPAD_UP_RIGHT: ["DPAD_UP", "DPAD_RIGHT"],
	DPAD_DOWN_LEFT: ["DPAD_DOWN", "DPAD_LEFT"],
	DPAD_DOWN_RIGHT: ["DPAD_DOWN", "DPAD_RIGHT"],
};

export function heldProfileIds(held, mapping, names, profileButtons) {
	const idsOf = (name) => {
		if (name === MENU_BUTTON) {
			return [];
		}
		const found = resolveProfileButton(profileButtons, names, name);
		if (found) {
			return [found.id];
		}

		return (DIAGONALS[name] || []).map((part) => resolveProfileButton(profileButtons, names, part)?.id).filter(Boolean);
	};
	const ids = new Set();
	const covered = new Set();

	for (const [input, name] of Object.entries(mapping)) {
		const codes = input.split("+");
		if (codes.length < 2 || !codes.every((code) => held.has(code))) {
			continue;
		}
		idsOf(name).forEach((id) => ids.add(id));
		codes.forEach((code) => covered.add(code));
	}
	for (const code of held) {
		if (!covered.has(code) && mapping[code]) {
			idsOf(mapping[code]).forEach((id) => ids.add(id));
		}
	}

	return ids;
}

// makeCanDrawButton — le prédicat que ControllerLayout attend.
//
// Un bouton du gabarit qui ne correspond à AUCUNE entrée du profil n'a pas de
// destination : le dessiner donne un bouton qui s'allume sous le doigt et
// n'envoie rien (le TOUCHPAD du gabarit `dualsense`, que ni ps4.json ni
// ps5.json ne déclarent). Mieux vaut ne pas le dessiner.
//
// Les sticks font exception : ils ne passent pas par les boutons du profil
// mais par `onAnalogMove`/`st,…`, donc leur nom est absent du profil sans que
// ça veuille dire quoi que ce soit. Ils sont nommés par l'appelant, qui est le
// seul à savoir lesquels il gère.
export function makeCanDrawButton(profileButtons, mapping, analogNames = []) {
	// PROFIL PAS ENCORE LÀ = ON DESSINE TOUT.
	//
	// /profile.json arrive après le premier rendu. Sans ce garde-fou, le pad
	// apparaîtrait VIDE le temps de l'aller-retour — et resterait vide si la
	// requête échouait. Un bouton muet est un défaut ; un pad absent en est un
	// pire.
	if (!profileButtons || profileButtons.length === 0) {
		return () => true;
	}

	const analog = new Set(analogNames);

	return (name) =>
		analog.has(name) || resolveProfileButton(profileButtons, mapping, name) !== null;
}

// LA DÉVIATION D'UN STICK À L'ÉCRAN, en millièmes bornés (-1000…1000) : ce que les quatre manettes streamex envoient (`st,`).
export const stickAxis = (value) => Math.max(-1000, Math.min(1000, Math.round(value * 1000)));

// LE PROFIL D'UN JEU PC OU STEAM, que la page connaît sans le demander : il suit la manette virtuelle que le joueur a choisie
// (pc-games.js), et chaque bouton y envoie toujours un bouton de la Xbox, celui de la même place sur la PlayStation, celui de la même
// lettre sur la Xbox et la Switch (son A, à droite, est le A de la Xbox). Les identifiants sont ceux des profils du kernel
// (docker/profiles ; tools/audit/controllers.mjs les compare), sans Guide, Home ni PS : ils ouvrent le menu de la partie (#879).
const LETTERS = { a: "A", b: "B", x: "X", y: "Y", l: "L1", r: "R1", zl: "L2", zr: "R2", minus: "Select", plus: "Start", lstick: "L3", rstick: "R3" };
const SHAPES = { cross: "A", circle: "B", square: "X", triangle: "Y", l1: "L1", r1: "R1", l2: "L2", r2: "R2", select: "Select", start: "Start", l3: "L3", r3: "R3" };
const DPAD = { dup: "Up", ddown: "Down", dleft: "Left", dright: "Right", upleft: "UpLeft", upright: "UpRight", downleft: "DownLeft", downright: "DownRight" };

export const drawnButtons = (pad) => Object.entries({ ...(pad === "ps5" ? SHAPES : LETTERS), ...DPAD }).map(([id, name]) => ({ id, key: `gp:${name}` }));
