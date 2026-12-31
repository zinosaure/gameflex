// UN TEXTE EN TOUCHES (#420) : ce que l'entrée « Clavier » du menu tape dans
// l'émulateur, et ce qui s'écrit dans un champ d'un jeu PC (`#1101`).
//
// streamex reçoit des touches (`kd,<code>` / `ku,<code>`, le
// KeyboardEvent.code d'un clavier branché), qu'il injecte par XTest dans le
// serveur X de la partie — un clavier QWERTY américain. Une lettre s'y écrit
// donc comme on la taperait là : sa touche, avec Maj pour une majuscule ou un
// signe du haut d'une touche.

// Les signes, par touche : le premier sans Maj, le second avec.
const SIGNS = {
    Backquote: "`~",
    Digit1: "1!",
    Digit2: "2@",
    Digit3: "3#",
    Digit4: "4$",
    Digit5: "5%",
    Digit6: "6^",
    Digit7: "7&",
    Digit8: "8*",
    Digit9: "9(",
    Digit0: "0)",
    Minus: "-_",
    Equal: "=+",
    BracketLeft: "[{",
    BracketRight: "]}",
    Backslash: "\\|",
    Semicolon: ";:",
    Quote: "'\"",
    Comma: ",<",
    Period: ".>",
    Slash: "/?",
};

const KEYS = new Map([[" ", { code: "Space", shift: false }]]);
for (const [code, [plain, shifted]] of Object.entries(SIGNS)) {
    KEYS.set(plain, { code, shift: false });
    KEYS.set(shifted, { code, shift: true });
}
for (let letter = 65; letter <= 90; letter += 1) {
    const upper = String.fromCharCode(letter);
    KEYS.set(upper.toLowerCase(), { code: `Key${upper}`, shift: false });
    KEYS.set(upper, { code: `Key${upper}`, shift: true });
}

// CE QUI PART POUR UN CARACTÈRE, d'un trait (`#1101`) : l'appui et le relâchement de sa touche, Maj autour d'elle s'il le faut ; pour celui qu'un clavier américain
// n'a pas (un accent, « € »), son numéro (`tx`), que streamex tape sur une touche qui ne sert à rien d'autre (internal/input, Text).
export function strokeOf(character) {
    const key = KEYS.get(character);

    if (!key) {
        return [`tx,${character.codePointAt(0)}`];
    }

    return key.shift ? ["kd,ShiftLeft", `kd,${key.code}`, `ku,${key.code}`, "ku,ShiftLeft"] : [`kd,${key.code}`, `ku,${key.code}`];
}

// CE QUI A CHANGÉ DANS UN CHAMP OÙ L'ON ÉCRIT (screens/play/Typing.jsx), depuis le premier caractère qui n'est plus le même : combien s'efface dans le jeu, puis
// ce qui s'y écrit. Un clavier de téléphone ne dit pas ses touches, et remplace un mot entier quand on en choisit un autre. FILLER remplit le champ avant qu'on
// y écrive : effacé, il vaut un caractère que le jeu avait déjà.
export const FILLER = "\u200b";

export function changeOf(before, after) {
    const old = [...before];
    const next = [...after];
    const other = old.findIndex((character, index) => character !== next[index]);
    const kept = other < 0 ? old.length : other;

    return { erased: old.length - kept, written: next.slice(kept).filter((character) => character !== FILLER).join("") };
}
