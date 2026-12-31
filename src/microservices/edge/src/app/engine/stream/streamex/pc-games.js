import { parseFederatedId } from "../../../libs/federated-host.js";

// LES JEUX PC ET STEAM (chantiers 97 et 98), et ce que la page fait d'eux seuls.
//
// Ils entendent toujours une manette Xbox 360, celle que leur image présente en XInput (la seule que Wine leur passe bien : une
// DualSense faite par Wine depuis un nœud `event` ne les atteint pas, journal 965), et aussi le clavier et la souris du serveur X
// de la partie : le mode souris du menu en découle (le porteur, 2026-12-06 : « Pour les jeux Steam il faut aussi le mode souris
// et texte »), et ce qui s'écrit dans leurs champs (screens/play/Typing.jsx).
export const KEYBOARD_MOUSE_CONSOLES = new Set(["pc", "steam"]);

// LA MANETTE VIRTUELLE EST AU JOUEUR (le porteur, 2026-12-30 : « choisir quelle Manette virtuelle qu'on veut entre Xbox, Nintendo
// Switch et Playstation 5 (par défaut) ») : le préréglage du jeu la propose (GameSettings.jsx), CE navigateur la retient, et
// chacun voit la sienne dans la même partie (withDrawnPad, screens/play/Play.jsx) : le jeu et le serveur n'en savent rien. Ce que
// fait une manette branchée se règle pour cette manette virtuelle-là, dans Mon compte › Préférences › Manettes, comme pour toutes
// les consoles ; le mappage de chaque jeu, qui était ici, est parti le même jour.
export const DRAWN_PADS = { xbox360: "Xbox", switch2: "Nintendo Switch", ps5: "PlayStation 5" };
const DEFAULT_PAD = "ps5";

// Un jeu d'un serveur fédéré porte le préfixe de son serveur dans la bibliothèque, et pas dans sa partie.
const PAD_KEY = (consoleId, reference) => `gameflex-edge-pad:${consoleId}:${parseFederatedId(reference)?.id || reference}`;

export function drawnPadOf(consoleId, reference) {
    try {
        const chosen = localStorage.getItem(PAD_KEY(consoleId, reference));

        return chosen in DRAWN_PADS ? chosen : DEFAULT_PAD;
    } catch {
        return DEFAULT_PAD;
    }
}

export function keepDrawnPad(consoleId, reference, pad) {
    try {
        localStorage.setItem(PAD_KEY(consoleId, reference), pad);
    } catch {
        // Sans stockage, rien n'est retenu : le jeu garde la manette d'office.
    }
}

export const withDrawnPad = (session) => (KEYBOARD_MOUSE_CONSOLES.has(session?.consoleId)
    ? { ...session, pad: drawnPadOf(session.consoleId, session.reference) } : session);

// POUR INSTALLER, PAS POUR JOUER : une partie ouverte depuis les Réglages (`private`, manager.Session.Private), l'installateur d'un jeu PC ou le client de
// Steam. La souris y est allumée d'office (`#1100` ; le porteur, 2026-12-31 : « lors des installations des jeux, on doit avoir la version mouse par défaut »).
export const installsGames = (session) => Boolean(session?.private) && KEYBOARD_MOUSE_CONSOLES.has(session?.consoleId);

// LE MODE SOURIS, allumé depuis le menu de la partie, ou d'office pour installer. CE QU'UNE MANETTE Y FAIT (le porteur, 2026-12-31 : « pour bouger la souris avec
// une manette c'est le stick gauche et pour right clic c'est Triangle/Y ou X et left clic c'est CROIX/A ou B. On garde le bouton de validation comme les autres : le
// bouton bas et le bouton à droite pour cancel. On peut aussi rajouter des shortcuts comme Select = Esc et Start/Options = Enter ») : son stick gauche mène le
// pointeur, plus vite plus il est poussé ; cinq boutons cliquent ou appuient sur une touche ; la croix fait les flèches, et le stick droit la molette (sa réponse du
// même jour). Le reste va toujours au jeu.
//
// PAR LEUR PLACE, comme dans toute l'interface (libs/input.js) : le bouton du bas valide, qu'il s'appelle ✕, A ou B. Ils se lisent donc sur la manette
// elle-même (use-streamex-physical-input.js), avant sa correspondance de touches.
const PAD_BUTTONS = {
    0: ["md,1", "mu,1"], // en bas : le clic gauche
    1: ["kd,Escape", "ku,Escape"], // à droite : annuler
    3: ["md,3", "mu,3"], // en haut : le clic droit
    8: ["kd,Escape", "ku,Escape"], // Select
    9: ["kd,Enter", "ku,Enter"], // Start
    12: ["kd,ArrowUp", "ku,ArrowUp"],
    13: ["kd,ArrowDown", "ku,ArrowDown"],
    14: ["kd,ArrowLeft", "ku,ArrowLeft"],
    15: ["kd,ArrowRight", "ku,ArrowRight"],
};
const POINTER_SPEED = 1000; // points par seconde, le stick poussé à fond
const WHEEL_SPEED = 20; // crans par seconde, de même
const DEADZONE = 0.15;
const STEP_MS = 16;
// Ce que fait un stick poussé de `length` : rien au repos, doucement près du centre, tout à fond.
const paceOf = (length) => Math.min(1, Math.max(0, length - DEADZONE) / (1 - DEADZONE)) ** 2;

export function createMouseMode(send) {
    const taken = new Set(); // `numéro:rang` : les boutons que la souris tient
    const before = new Map(); // par manette, ceux qu'elle tenait à la lecture précédente
    const pointing = new Map(); // par stick qui mène le pointeur, où il est poussé
    const rolling = new Map(); // par stick qui tourne la molette, de combien, vers le bas
    let on = false;
    let timer = null;
    let last = 0;
    let rest = [0, 0, 0]; // ce qui manque pour faire un point, ou un cran

    const step = () => {
        const at = performance.now();
        const seconds = Math.min(0.1, (at - last) / 1000);
        last = at;
        for (const [x, y] of pointing.values()) {
            const length = Math.hypot(x, y);
            const pace = paceOf(length) * POINTER_SPEED * seconds / length;
            rest = [rest[0] + x * pace, rest[1] + y * pace, rest[2]];
        }
        for (const y of rolling.values()) {
            rest[2] += Math.sign(y) * paceOf(Math.abs(y)) * WHEEL_SPEED * seconds;
        }
        const [x, y, notches] = rest.map(Math.trunc);
        rest = [rest[0] - x, rest[1] - y, rest[2] - notches];
        if (x || y) {
            send(`mr,${x},${y}`);
        }
        for (let left = Math.abs(notches); left > 0; left -= 1) {
            send(`ms,${notches > 0 ? -1 : 1}`, { ordered: true });
        }
    };
    const stop = () => {
        pointing.clear();
        rolling.clear();
        clearInterval(timer);
        timer = null;
        rest = [0, 0, 0];
    };
    const push = (sticks, stick, place, length) => {
        if (length > DEADZONE) {
            sticks.set(stick, place);
        } else {
            sticks.delete(stick);
        }
        if (!pointing.size && !rolling.size) {
            stop();
        } else if (!timer) {
            last = performance.now();
            timer = setInterval(step, STEP_MS);
        }
    };
    const point = (stick, x, y) => push(pointing, stick, [x, y], Math.hypot(x, y));
    // Le premier cran part dès que le stick quitte son centre : une pichenette en fait un.
    const roll = (stick, y) => {
        if (Math.abs(y) > DEADZONE && !rolling.has(stick)) {
            rest[2] = Math.sign(y);
        }
        push(rolling, stick, y, Math.abs(y));
    };
    const press = (key, down) => {
        taken[down ? "add" : "delete"](key);
        send(PAD_BUTTONS[key.split(":")[1]][down ? 0 : 1], { ordered: true });
    };

    return {
        set(next) {
            stop();
            on = next;
        },
        // SES BOUTONS, retirés de ceux que la manette tient (`held`) avant que le jeu ne les lise. Ce qui a été appuyé se lâche comme il l'a été, même si le mode
        // change entre les deux : un clic se relâche en clic, un bouton que le jeu tenait lui reste. Rend vrai quand un appui vient d'être pris.
        take(number, held) {
            const former = before.get(number) || new Set();
            let fresh = false;
            before.set(number, new Set(held));
            for (const index of Object.keys(PAD_BUTTONS)) {
                const key = `${number}:${index}`;
                if (!held.has(index)) {
                    taken.has(key) && press(key, false);
                } else if (taken.has(key)) {
                    held.delete(index);
                } else if (on && !former.has(index)) {
                    held.delete(index);
                    press(key, true);
                    fresh = true;
                }
            }

            return fresh;
        },
        // SON STICK GAUCHE : il mène le pointeur, et le jeu le lit au centre.
        steer(number, stick) {
            if (!on) {
                return stick;
            }
            point(number, ...stick);

            return [0, 0];
        },
        // SON STICK DROIT : la molette, vers le haut et vers le bas ; le jeu le lit au centre.
        scroll(number, stick) {
            if (!on) {
                return stick;
            }
            roll(number, stick[1]);

            return [0, 0];
        },
        // LES MANETTES QU'ON LIT ENCORE : une manette débranchée ne tient plus ni clic, ni pointeur, ni molette.
        keep(numbers) {
            [...taken].filter((key) => !numbers.has(Number(key.split(":")[0]))).forEach((key) => press(key, false));
            [...pointing.keys()].filter((stick) => stick !== "drawn" && !numbers.has(stick)).forEach((stick) => point(stick, 0, 0));
            [...rolling.keys()].filter((stick) => !numbers.has(stick)).forEach((stick) => roll(stick, 0));
        },
        // Le stick de la souris à l'écran (controllers/Mouse.jsx), de -1 à 1.
        point: (x, y) => point("drawn", x, y),
        reset() {
            stop();
            [...taken].forEach((key) => press(key, false));
        },
    };
}
