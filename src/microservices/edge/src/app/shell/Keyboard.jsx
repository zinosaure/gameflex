import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Glyphs } from "../bricks/Glyphs.jsx";
import { FILLER } from "../engine/stream/streamex/keyboard-text.js";
import { glyphsOf, useInputKind } from "../libs/glyphs.js";
import { focusElement, KEYBOARD_EVENT, useGone } from "../libs/input.js";
import { ICON_BUTTON, useButton } from "../libs/ui.js";
import { Sheet } from "./Sheet.jsx";

// LE CLAVIER À L'ÉCRAN (chantier 93 ; le porteur, 2026-11-30 : « Clavier à l'écran ») : écrire à la manette, sans
// clavier — GameFlex OS, un téléviseur. A sur un champ de texte l'ouvre (libs/input.js, `activate`) ; la croix circule
// entre ses touches (son calque, `data-nav-layer`), A tape la touche en lumière, X efface, Y met une espace, Start
// valide, B le referme (son fond aussi). Le champ s'écrit à chaque touche, comme au doigt (l'événement `input`). Le
// doigt, la souris et un vrai clavier écrivent dans le champ comme avant : ce clavier ne s'ouvre qu'à la manette.
//
// SA FORME : la feuille du bas (shell/Sheet.jsx), rendue dans la partie en plein écran s'il y en a une ; OK de la couleur d'un
// choix. La disposition suit la langue : AZERTY en français, QWERTY sinon ; « #+= » passe aux signes. LES CHIFFRES TOUJOURS EN
// HAUT (`#943` ; le porteur, 2026-12-10 : « Rajouter la barre numérique en premiere ligne en permanence »), au-dessus des
// lettres comme des signes.
//
// LES GÂCHETTES (`#943` : « L2 pour shift et R2 pour chiffre et caractère spécial ») : L2 passe en majuscule, R2 aux
// signes et retour ; leur bouton se montre sur leur touche, comme les autres gestes.
//
// LA TOUCHE DE MANETTE DE CHAQUE GESTE (`#859` ; le porteur, 2026-12-07 : « pour backspace c'est Y ou Carré ») : Effacer,
// Espace et OK portent, après leur libellé, le bouton qui fait la même chose — le bouton ouest, le nord, Start —, aux
// étiquettes de la manette tenue (libs/glyphs.js : □ ou Y Nintendo pour effacer). Rien au clavier ni au doigt. Celui
// d'OK ne se montre qu'à partir de la largeur d'une tablette : « Options » ne tient pas dans la touche d'un téléphone.
const LETTERS = {
    fr: ["azertyuiop", "qsdfghjklm", "wxcvbn"],
    en: ["qwertyuiop", "asdfghjkl", "zxcvbnm"],
};
const NUMBERS = "1234567890";
const SYMBOLS = ["@#$%&*-+=/", "_:;!?'\"()", "[]{}<>|~"];

// Écrire dans le champ comme le doigt : le setter natif, puis `input` (le `onChange` de React part).
const write = (field, value) => {
    const prototype = field.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;

    Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
};

const labelOf = (field) => field.getAttribute("aria-label") || field.labels?.[0]?.textContent || field.placeholder || "";

export function Keyboard() {
    const [field, setField] = useState(null);

    useEffect(() => {
        const open = (event) => setField(event.detail);
        window.addEventListener(KEYBOARD_EVENT, open);

        return () => window.removeEventListener(KEYBOARD_EVENT, open);
    }, []);

    return field && <KeyboardSheet field={field} onClose={() => setField(null)} />;
}

function KeyboardSheet({ field, onClose }) {
    const { t, i18n } = useTranslation();
    const button = useButton();
    const [value, setValue] = useState(field.value || "");
    const [symbols, setSymbols] = useState(field.type === "tel" || field.type === "number" || field.inputMode === "numeric");
    const [shift, setShift] = useState(false);
    const [revealed, setRevealed] = useState(false);
    // La feuille redescend, puis s'en va : ce qu'elle rend pour cela.
    const leave = useRef(() => {});
    const secret = field.type === "password";
    const rows = symbols ? SYMBOLS : LETTERS[i18n.language?.startsWith("fr") ? "fr" : "en"];
    const kind = useInputKind();
    useGone(field, onClose);
    // Le bouton de manette d'un geste, dans le coin de sa touche : `null` sans manette.
    const glyph = (gesture, className = "") => (kind && kind !== "keyboard"
        ? <span className={`gf-key-glyph ${className}`} aria-hidden="true"><Glyphs text={glyphsOf(kind)[gesture]} /></span> : null);

    const update = (next) => {
        write(field, next);
        setValue(next);
        // Le champ peut refuser ou transformer (une limite, des chiffres seuls) : ce qu'il garde, après son rendu.
        requestAnimationFrame(() => setValue(field.value));
    };
    const type = (text) => {
        const limit = field.maxLength > 0 ? field.maxLength : Infinity;

        update((value + text).slice(0, limit));
        setShift(false);
    };
    const erase = () => update(value.slice(0, -1));
    const done = () => leave.current();

    // L2 (-1) : la majuscule, sur les lettres ; R2 (+1) : les signes, et retour aux lettres.
    const trigger = (delta) => (delta < 0 ? !symbols && setShift(!shift) : setSymbols(!symbols));

    const key = (char) => {
        const shownChar = shift ? char.toUpperCase() : char;

        return (
            <button key={char} type="button" className="gf-key" data-nav data-key={`kb-char-${char}`} onClick={() => type(shownChar)}>
                {shownChar}
            </button>
        );
    };
    // Sans les caractères sans largeur d'un champ du jeu (screens/play/Typing.jsx) : une page n'en a pas d'autre.
    const written = value.replaceAll(FILLER, "");
    const display = secret && !revealed ? "•".repeat(written.length) : written;

    // La lumière sur la première lettre à l'ouverture (le premier chiffre pour un champ de chiffres) ; changer de touches
    // (« #+= ») la laisse où elle est.
    return (
        <Sheet label={t("keyboard.title")} className="gf-keyboard" focusKey={`kb-char-${symbols ? NUMBERS[0] : rows[0][0]}`} input={{ x: erase, y: () => type(" "), start: done, switchTab: trigger }}
            onClose={() => {
                onClose();
                focusElement(field);
            }}>
            {(close) => {
                leave.current = close;

                return (
                    <div className="gf-keys">
                        <div className="d-flex align-items-end gap-2">
                            <div className="flex-grow-1 min-w-0">
                                <div className="gf-row-help">{labelOf(field)}</div>
                                <div className="gf-key-display">{display || <span className="gf-state-secondary">{field.placeholder}</span>}</div>
                            </div>
                            {secret && (
                                <button type="button" className={`${ICON_BUTTON} ${button("other")} mb-2`} data-nav data-key="kb-reveal" aria-pressed={revealed}
                                    aria-label={t(revealed ? "keyboard.hide" : "keyboard.show")} title={t(revealed ? "keyboard.hide" : "keyboard.show")} onClick={() => setRevealed(!revealed)}>
                                    <i className={`bi ${revealed ? "bi-eye-slash" : "bi-eye"}`}></i>
                                </button>
                            )}
                        </div>
                        <div className="gf-key-row">{[...NUMBERS].map(key)}</div>
                        <div className="gf-key-row">{[...rows[0]].map(key)}</div>
                        <div className="gf-key-row">{[...rows[1]].map(key)}</div>
                        <div className="gf-key-row">
                            {!symbols && (
                                <button type="button" className="gf-key gf-key-wide" data-nav data-key="kb-shift" aria-pressed={shift} aria-label={t("keyboard.shift")} title={t("keyboard.shift")}
                                    onClick={() => setShift(!shift)}>
                                    <i className={`bi ${shift ? "bi-shift-fill" : "bi-shift"}`}></i>
                                    {glyph("l2")}
                                </button>
                            )}
                            {[...rows[2]].map(key)}
                            <button type="button" className="gf-key gf-key-wide" data-nav data-key="kb-erase" aria-label={t("keyboard.erase")} title={t("keyboard.erase")} onClick={erase}>
                                <i className="bi bi-backspace"></i>
                                {glyph("x")}
                            </button>
                        </div>
                        <div className="gf-key-row">
                            <button type="button" className="gf-key gf-key-wide" data-nav data-key="kb-layer" onClick={() => setSymbols(!symbols)}>
                                {t(symbols ? "keyboard.letters" : "keyboard.symbols")}
                                {glyph("r2")}
                            </button>
                            {key(symbols ? "," : "@")}
                            <button type="button" className="gf-key gf-key-space" data-nav data-key="kb-space" onClick={() => type(" ")}>
                                {t("keyboard.space")}
                                {glyph("y")}
                            </button>
                            {key(".")}
                            <button type="button" className="gf-key gf-key-wide gf-key-ok" data-nav data-key="kb-done" onClick={close}>
                                {t("keyboard.done")}
                                {glyph("start", "d-none d-sm-inline")}
                            </button>
                        </div>
                    </div>
                );
            }}
        </Sheet>
    );
}
