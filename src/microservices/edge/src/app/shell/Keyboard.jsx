import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { glyphsOf, useInputKind } from "../libs/glyphs.js";
import { focusElement, KEYBOARD_EVENT, navigable, useScreenInput } from "../libs/input.js";
import { ButtonPlace, ICON_BUTTON, useButton } from "../libs/ui.js";

// LE CLAVIER À L'ÉCRAN (chantier 93 ; le porteur, 2026-11-30 : « Clavier à l'écran ») : écrire à la manette, sans
// clavier — GameFlex OS, un téléviseur. A sur un champ de texte l'ouvre (libs/input.js, `activate`) ; la croix circule
// entre ses touches (son calque, `data-nav-layer`), A tape la touche en lumière, X efface, Y met une espace, Start
// valide, B le referme (son fond aussi). Le champ s'écrit à chaque touche, comme au doigt (l'événement `input`). Le
// doigt, la souris et un vrai clavier écrivent dans le champ comme avant : ce clavier ne s'ouvre qu'à la manette.
//
// SA FORME : le panneau de Bootstrap posé en bas (`offcanvas-bottom`, la famille de SidePanel, son glissement et son
// fond), rendu au bout du document pour rester le calque du dessus ; ses touches sont des boutons de la sorte « other »
// du lieu du champ (libs/ui.js ; `data-button-place`, que les Réglages posent), OK de la sorte « main ». La disposition
// suit la langue : AZERTY en français, QWERTY sinon ; « #+= » passe aux signes. LES CHIFFRES TOUJOURS EN HAUT (`#943` ; le
// porteur, 2026-12-10 : « Rajouter la barre numérique en premiere ligne en permanence »), au-dessus des lettres comme
// des signes.
//
// LES GÂCHETTES (`#943` : « L2 pour shift et R2 pour chiffre et caractère spécial ») : L2 passe en majuscule, R2 aux
// signes et retour ; leur bouton se montre sur leur touche, comme les autres gestes.
//
// LA TOUCHE DE MANETTE DE CHAQUE GESTE (`#859` ; le porteur, 2026-12-07 : « pour backspace c'est Y ou Carré ») : Effacer,
// Espace et OK portent, après leur libellé, le bouton qui fait la même chose — le bouton ouest, le nord, Start —, aux
// étiquettes de la manette tenue (libs/glyphs.js : □ ou Y Nintendo pour effacer). Rien au clavier ni au doigt. Celui
// d'OK ne se montre qu'à partir de la largeur d'une tablette : « Options » ne tient pas dans la touche d'un téléphone.
const SLIDE_MS = 300;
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

    if (!field) {
        return null;
    }

    return createPortal(
        <ButtonPlace.Provider value={field.closest("[data-button-place]")?.dataset.buttonPlace || "screens"}>
            <KeyboardPanel field={field} onClose={() => setField(null)} />
        </ButtonPlace.Provider>,
        document.body,
    );
}

function KeyboardPanel({ field, onClose }) {
    const { t, i18n } = useTranslation();
    const button = useButton();
    const [value, setValue] = useState(field.value || "");
    const [symbols, setSymbols] = useState(field.type === "tel" || field.type === "number" || field.inputMode === "numeric");
    const [shift, setShift] = useState(false);
    const [revealed, setRevealed] = useState(false);
    const [shown, setShown] = useState(false);
    const closing = useRef(false);
    const panel = useRef(null);
    const secret = field.type === "password";
    const rows = symbols ? SYMBOLS : LETTERS[i18n.language?.startsWith("fr") ? "fr" : "en"];
    const kind = useInputKind();
    // Le bouton de manette d'un geste, dans le coin de sa touche : `null` sans manette.
    const glyph = (gesture, className = "") => (kind && kind !== "keyboard"
        ? <span className={`gf-key-glyph ${className}`} aria-hidden="true">{glyphsOf(kind)[gesture]}</span> : null);

    useEffect(() => {
        // Deux images : la première peint le panneau hors de l'écran, la seconde le fait glisser (SidePanel).
        let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => setShown(true));
        });

        return () => cancelAnimationFrame(frame);
    }, []);

    // La lumière sur la première lettre à l'ouverture (le premier chiffre pour un champ de chiffres) ; changer de touches
    // (« #+= ») la laisse où elle est.
    useEffect(() => {
        const first = `kb-char-${symbols ? NUMBERS[0] : rows[0][0]}`;

        focusElement(navigable().find((element) => panel.current?.contains(element) && element.dataset.key === first), true);
    }, []);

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
    const close = () => {
        if (closing.current) {
            return;
        }
        closing.current = true;
        setShown(false);
        setTimeout(() => {
            onClose();
            focusElement(field);
        }, SLIDE_MS);
    };

    // L2 (-1) : la majuscule, sur les lettres ; R2 (+1) : les signes, et retour aux lettres.
    const trigger = (delta) => (delta < 0 ? !symbols && setShift(!shift) : setSymbols(!symbols));

    useScreenInput({ back: close, x: erase, y: () => type(" "), start: close, switchTab: trigger, select: () => {} });

    const key = (char) => {
        const shownChar = shift ? char.toUpperCase() : char;

        return (
            <button key={char} type="button" className={`${button("other")} gf-key`} data-nav data-key={`kb-char-${char}`} onClick={() => type(shownChar)}>
                {shownChar}
            </button>
        );
    };
    const display = secret && !revealed ? "•".repeat(value.length) : value;

    return (
        <>
            <div className={`offcanvas-backdrop fade ${shown ? "show" : ""}`} onClick={close}></div>
            <aside ref={panel} className={`offcanvas offcanvas-bottom gf-keyboard ${shown ? "show" : ""}`} role="dialog" aria-modal="true"
                aria-label={t("keyboard.title")} data-nav-layer>
                <div className="offcanvas-body gf-keys mx-auto w-100 d-flex flex-column gap-2">
                    <div className="d-flex align-items-center gap-2">
                        <div className="flex-grow-1 min-w-0">
                            <div className="small text-body-secondary text-truncate">{labelOf(field)}</div>
                            <div className="form-control text-truncate gf-key-display">{display || <span className="text-body-secondary">{field.placeholder}</span>}</div>
                        </div>
                        {secret && (
                            <button type="button" className={`${ICON_BUTTON} ${button("round")}`} data-nav data-key="kb-reveal" aria-pressed={revealed}
                                aria-label={t(revealed ? "keyboard.hide" : "keyboard.show")} title={t(revealed ? "keyboard.hide" : "keyboard.show")}
                                onClick={() => setRevealed(!revealed)}>
                                <i className={`bi ${revealed ? "bi-eye-slash" : "bi-eye"}`}></i>
                            </button>
                        )}
                    </div>
                    <div className="gf-key-row">{[...NUMBERS].map(key)}</div>
                    <div className="gf-key-row">{[...rows[0]].map(key)}</div>
                    <div className="gf-key-row">{[...rows[1]].map(key)}</div>
                    <div className="gf-key-row">
                        {!symbols && (
                            <button type="button" className={`${button("other")} gf-key gf-key-wide`} data-nav data-key="kb-shift" aria-pressed={shift}
                                aria-label={t("keyboard.shift")} title={t("keyboard.shift")} onClick={() => setShift(!shift)}>
                                <i className={`bi ${shift ? "bi-shift-fill" : "bi-shift"}`}></i>
                                {glyph("l2")}
                            </button>
                        )}
                        {[...rows[2]].map(key)}
                        <button type="button" className={`${button("other")} gf-key gf-key-wide`} data-nav data-key="kb-erase"
                            aria-label={t("keyboard.erase")} title={t("keyboard.erase")} onClick={erase}>
                            <i className="bi bi-backspace"></i>
                            {glyph("x")}
                        </button>
                    </div>
                    <div className="gf-key-row">
                        <button type="button" className={`${button("other")} gf-key gf-key-wide`} data-nav data-key="kb-layer" onClick={() => setSymbols(!symbols)}>
                            {t(symbols ? "keyboard.letters" : "keyboard.symbols")}
                            {glyph("r2")}
                        </button>
                        {key(symbols ? "," : "@")}
                        <button type="button" className={`${button("other")} gf-key gf-key-space`} data-nav data-key="kb-space" onClick={() => type(" ")}>
                            {t("keyboard.space")}
                            {glyph("y")}
                        </button>
                        {key(".")}
                        <button type="button" className={`${button("main")} gf-key gf-key-wide`} data-nav data-key="kb-done" onClick={close}>
                            {t("keyboard.done")}
                            {glyph("start", "d-none d-sm-inline")}
                        </button>
                    </div>
                </div>
            </aside>
        </>
    );
}
