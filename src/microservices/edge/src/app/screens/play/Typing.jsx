import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { changeOf, FILLER } from "../../engine/stream/streamex/keyboard-text.js";
import { KEYBOARD_EVENT } from "../../libs/input.js";

// ÉCRIRE DANS UN CHAMP DU JEU (`#1101` ; le porteur, 2026-12-31 : « il faut aussi qu'on ait le keyboard virtual activé quand on est dans des champs ou sur
// téléphone/ordinateur le clavier s'active »). La partie dit quand un champ de sa fenêtre a le curseur, et quand on vient d'y cliquer (cmd/textfield de
// streamex) :
//   - AU DOIGT, toucher le champ ouvre le clavier du téléphone. L'image remonte pour laisser voir ce qu'on écrit ; toucher ailleurs le referme ;
//   - À LA MANETTE, un clic dans le champ ouvre le clavier à l'écran (shell/Keyboard.jsx) ;
//   - SUR UN ORDINATEUR, le clavier y écrit de lui-même, chaque lettre telle qu'elle est gravée. Hors d'un champ, une touche part à sa place sur un clavier
//     américain : le « a » d'un clavier français y serait un « q ».
// UNE PAGE D'INSTALLATEUR DONNE D'ELLE-MÊME LE CURSEUR À SON CHAMP : rien ne s'ouvre pour cela, « Suivant » resterait dessous. Un lanceur qui dessine ses
// champs (Steam) n'en dit rien : le bouton « Clavier » de la souris à l'écran l'ouvre (`open`).
//
// UN CHAMP INVISIBLE DE LA PAGE REÇOIT CE QUI S'ÉCRIT : un navigateur n'ouvre un clavier que pour un champ à lui. Ce qui y change part au jeu aussitôt
// (changeOf). Il est rempli de caractères sans largeur, que la touche Effacer prend avant qu'on ait écrit quoi que ce soit.
const BLANK = FILLER.repeat(32);
const LONGEST = 400;
const MODIFIERS = { ctrlKey: "ControlLeft", altKey: "AltLeft", shiftKey: "ShiftLeft" };
// Un clic que la partie raconte est le nôtre s'il est de moins de tant ; l'image touchée sans qu'un champ se dise touché, on a quitté le champ.
const OURS_MS = 2500;
const ELSEWHERE_MS = 700;
// En dessous, ce n'est pas un clavier : une barre d'adresse qui revient.
const KEYBOARD_MIN = 100;

// DE COMBIEN MONTER L'IMAGE : le champ au milieu de ce que le clavier laisse voir, sans découvrir de vide sous elle.
function liftOf(video, place, visible) {
    if (!video?.videoWidth) {
        return 0;
    }
    const height = video.videoHeight * Math.min(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight);
    const top = video.offsetTop + (video.clientHeight - height) / 2;

    return Math.round(Math.max(0, Math.min(top + place * height - visible / 2, top + height - visible)));
}

// `keyboard` : comment la partie écrit (use-streamex-input.js) ; `textField` : le dernier mot de la partie sur son champ ; `active` : on joue, rien n'est ouvert
// par-dessus ; `press` : le dernier appui, `{ at, by }` (« touch », « mouse », ou « pad », que la page y écrit). `field` est à rendre dans la partie, `picture` le
// style de son image ; `covered` : un clavier couvre le bas de l'écran. `turned` : l'image tournée par la page (use-screen-rotation.js), le clavier la couvre par
// le côté, elle ne monte pas.
export function useTyping({ keyboard, textField, active, press, screenRef, handheld, turned }) {
    const { t } = useTranslation();
    const input = useRef(null);
    const written = useRef(BLANK);
    const composing = useRef(false);
    const target = useRef(keyboard);
    target.current = keyboard;
    // Le clavier ouvert : `{ by: "field" | "button", with: "touch" | "screen", full, width }`, la taille de la page avant lui.
    const [opened, setOpened] = useState(null);
    const openedRef = useRef(null);
    openedRef.current = opened;
    const [visible, setVisible] = useState(null);
    const leaving = useRef(0);

    const blank = useCallback(() => {
        written.current = BLANK;

        if (input.current) {
            input.current.value = BLANK;
            input.current.setSelectionRange(BLANK.length, BLANK.length);
        }
    }, []);
    const close = useCallback(() => {
        clearTimeout(leaving.current);
        input.current?.blur();
        setOpened(null);
    }, []);
    // `by` : ce qui l'ouvre. AU DOIGT, le clavier du téléphone : un champ qui a déjà le focus ne le rappelle pas, d'où l'aller-retour. SINON, celui de GameFlex,
    // sans que le champ, qui reprend le focus après lui, n'appelle celui d'un téléphone (`inputMode`).
    const open = useCallback((by) => {
        const field = input.current;
        const touch = press.current.by === "touch";

        if (!field) {
            return;
        }
        clearTimeout(leaving.current);
        blank();
        field.inputMode = touch ? "text" : "none";
        setOpened((now) => ({ by, with: touch ? "touch" : "screen", full: now?.full || innerHeight, width: innerWidth }));

        if (touch) {
            field.blur();
            field.focus({ preventScroll: true });
        } else {
            window.dispatchEvent(new CustomEvent(KEYBOARD_EVENT, { detail: field }));
        }
    }, [blank, press]);

    // UN CLAVIER BRANCHÉ écrit dans le champ de la page dès que celui du jeu a le curseur, et le reprend à chaque clic. Pas sur un téléphone ni une télé, où le
    // focus ouvrirait le leur.
    const byKeys = Boolean(active && textField?.on && !opened) && !handheld && matchMedia("(pointer: fine)").matches;
    useEffect(() => {
        if (byKeys) {
            blank();
            input.current?.focus({ preventScroll: true });
        }

        return () => {
            byKeys && input.current?.blur();
        };
    }, [byKeys, textField, blank]);

    // CE QUE LA PARTIE DIT DE SON CHAMP : ce qui est écrit dans le nôtre ne lui répond plus, on repart de rien.
    useEffect(() => {
        if (!textField) {
            return;
        }
        blank();

        if (input.current) {
            input.current.type = textField.secret ? "password" : "text";
        }
        if (textField.clicked && performance.now() - press.current.at < OURS_MS && press.current.by !== "mouse") {
            open("field");
        } else if (!textField.on && openedRef.current?.by === "field") {
            close();
        }
    }, [textField, blank, open, close, press]);

    // TOUCHER L'IMAGE AILLEURS QUE DANS UN CHAMP REFERME LE CLAVIER, comme partout sur un téléphone. Ouvert par son bouton, il reste : rien ne dit alors où l'on touche.
    useEffect(() => {
        const onPointerDown = (event) => {
            press.current = { at: performance.now(), by: event.pointerType === "touch" ? "touch" : "mouse" };

            if (openedRef.current?.by === "field" && openedRef.current.with === "touch" && event.target === screenRef.current?.videoElement) {
                clearTimeout(leaving.current);
                leaving.current = setTimeout(close, ELSEWHERE_MS);
            }
        };
        window.addEventListener("pointerdown", onPointerDown, true);

        return () => {
            clearTimeout(leaving.current);
            window.removeEventListener("pointerdown", onPointerDown, true);
        };
    }, [close, press, screenRef]);

    // CE QUE LE CLAVIER LAISSE VOIR : dans un navigateur il se pose sur la page, dans nos applications il la raccourcit (PageWindow.java) ; celui de GameFlex est une
    // feuille au bas de l'écran. Le téléphone tourné, ou le menu ouvert, le referme.
    useEffect(() => {
        if (!opened) {
            setVisible(null);

            return undefined;
        }
        const measure = () => {
            if (innerWidth !== opened.width) {
                close();

                return;
            }
            const sheet = opened.with === "screen" ? document.querySelector(".gf-keyboard")?.offsetHeight || 0 : 0;
            const left = Math.min(innerHeight, visualViewport?.height ?? innerHeight) - sheet;
            setVisible(opened.full - left > KEYBOARD_MIN ? left : null);
        };
        const frame = requestAnimationFrame(measure);
        visualViewport?.addEventListener("resize", measure);
        window.addEventListener("resize", measure);

        return () => {
            cancelAnimationFrame(frame);
            visualViewport?.removeEventListener("resize", measure);
            window.removeEventListener("resize", measure);
        };
    }, [opened, close]);
    // Mesurée une fois l'image à sa taille d'avant le clavier (`picture`).
    const place = textField?.on ? textField.y : 0.5;
    const [lift, setLift] = useState(0);
    useLayoutEffect(() => {
        setLift(visible === null ? 0 : liftOf(screenRef.current?.videoElement, place, visible));
    }, [visible, place, screenRef]);

    const wasActive = useRef(active);
    useEffect(() => {
        const back = active && !wasActive.current;
        wasActive.current = active;

        // Celui de GameFlex vient de se refermer : la partie reprend. Le menu s'ouvre : celui du téléphone n'a plus rien à faire là.
        if ((back && openedRef.current?.with === "screen") || (!active && openedRef.current?.with === "touch")) {
            close();
        }
    }, [active, close]);

    const onInput = () => {
        const { value } = input.current;
        const { erased, written: text } = changeOf(written.current, value);
        written.current = value;

        for (let index = 0; index < erased; index += 1) {
            target.current?.stroke("Backspace");
        }
        target.current?.write(text);

        if (!composing.current && (value.length < BLANK.length / 2 || value.length > LONGEST)) {
            blank();
        }
    };
    // CE QU'UN CLAVIER BRANCHÉ N'ÉCRIT PAS (les flèches, Effacer, Tab, Ctrl + A) part tel quel, avec ce qu'on tient en même temps : le jeu, lui, sait où est son
    // curseur. Rien ne remonte à la page (use-streamex-physical-input.js), qui l'enverrait une seconde fois.
    const onKeyDown = (event) => {
        const { key, code } = event;
        const letter = key.length === 1 && (event.getModifierState("AltGraph") || !(event.ctrlKey || event.altKey || event.metaKey));
        const pasted = (event.ctrlKey || event.metaKey) && key.toLowerCase() === "v";
        event.stopPropagation();

        if (key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            target.current?.stroke("Enter");
            blank();
        } else if (code && !letter && !pasted && !event.metaKey && !event.nativeEvent.isComposing && !["Dead", "Process", "Unidentified"].includes(key)) {
            event.preventDefault();

            if (!/^(Shift|Control|Alt|Meta|AltGraph|CapsLock)/.test(key)) {
                target.current?.stroke(code, Object.keys(MODIFIERS).filter((name) => event[name]).map((name) => MODIFIERS[name]));
                blank();
            }
        }
    };
    // UN TEXTE COLLÉ, de cet appareil ; sans texte à coller ici, celui que le jeu a copié.
    const onPaste = (event) => {
        const text = event.clipboardData?.getData("text") || "";
        event.preventDefault();

        text ? target.current?.write(text.replace(/\s+/g, " ").trim()) : target.current?.stroke("KeyV", ["ControlLeft"]);
    };

    const covered = Boolean(opened) && visible !== null;

    return {
        open,
        covered,
        picture: covered && !turned ? {
            "--gameflex-visible-height": `${opened.full}px`,
            height: `${opened.full}px`,
            transform: `translateY(-${lift}px)`,
        } : null,
        field: keyboard && (
            <input ref={input} className="play-typing" type="text" defaultValue={BLANK} tabIndex={-1} aria-label={t("play.keyboard.field")} data-key="play-typing"
                autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="enter" onInput={onInput} onKeyDown={onKeyDown} onPaste={onPaste}
                onCompositionStart={() => {
                    composing.current = true;
                }}
                onCompositionEnd={() => {
                    composing.current = false;
                }} />
        ),
    };
}
