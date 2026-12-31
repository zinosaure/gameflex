import { useEffect, useRef, useState } from "react";
import { holdSave, leaveSave, saveNow } from "./save-countdown.jsx";

// UN RÉGLAGE À ÉTAT PRÉDÉFINI S'ENREGISTRE AU CHANGEMENT (`#845` ; le porteur, 2026-12-07 : « Toujours en auto-commit car les selecteur, les
// range input, switches sont des champs à etat predifinie. Le onChange ne pose pas de probleme. C'est seulement quand il
// y a un input ou textarea (onInput) qu'on doit rajouter le bouton formulaire »), APRÈS UN DÉCOMPTE DE DEUX SECONDES (`#1093`, save-countdown.jsx) — défait,
// pour eux, la règle du 2026-11-25 (journal 849 : un bouton partout).
//
//   const auto = useAutoSave({ saved, onSave, success });
//   <SwitchRow checked={auto.values.on} onChange={(on) => auto.set({ on })} />
//
// `set(change)` : un interrupteur, un sélecteur, une glissière, un choix a changé. Il attend le décompte de la page, puis part :
// `onSave({ ...ce qui est enregistré, ...ces changements })` → la réponse ({ok, detail | errorMessage}). Réussi : un toast
// (`success`, un texte ou `(valeurs) => texte`, sinon « Enregistré. »). Refusé : les champs reviennent à ce qui est
// enregistré, et le toast dit pourquoi. Un envoi à la fois : ce qui change pendant qu'il part attend sa fin, puis part.
// Rien n'est grisé pendant l'envoi : un champ désactivé perd la lumière de la manette. Un retour à la valeur enregistrée
// avant la fin du décompte n'envoie rien. La page quittée avant elle envoie tout de suite.
//
// `immediate` : SANS DÉCOMPTE, les préférences de l'appareil (le même jour : « pour ce qui est dans mon compte / préférences (et appearance). Le changement
// doit se faire immédiat. Comme l'orientation, le fullscreen, changement de language, son, etc... Manette n'est pas concerné »). `delay` : ce qu'on y tire
// s'applique à chaque pas, et ne s'envoie qu'une fois la main arrêtée. `now(change)` : tout de suite aussi, une question vient d'en décider.
//
// `setValues` : changer une valeur sans l'envoyer — dans un formulaire à bouton, tout attend ce bouton (SaveSection ; le porteur,
// 2026-12-30), et `setBase` dit après lui ce qui est enregistré. `saved` : ce qui est enregistré ; quand il change (une relecture),
// les champs le suivent, sauf ce qui attend encore son envoi et ce qu'on est en train de changer.
const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);
const pick = (values, names) => Object.fromEntries(names.map((name) => [name, values[name]]));
// COMBIEN DE CHOSES ONT CHANGÉ dans un réglage : chaque case cochée ou décochée en est une.
const changesOf = (before, after) => {
    if (!Array.isArray(before) || !Array.isArray(after)) {
        return 1;
    }
    const missing = (items, others) => items.filter((item) => !others.some((other) => same(item, other))).length;

    return missing(before, after) + missing(after, before) || 1;
};

export function useAutoSave({ saved, onSave, success = null, disabled = false, immediate = false, delay = 0 }) {
    const [base, setBaseState] = useState(saved);
    const [values, setValues] = useState(saved);
    const baseRef = useRef(saved);
    const waiting = useRef({});
    // Ce qui part en ce moment, et sa fin.
    const flying = useRef(null);
    const turn = useRef(null);
    const timer = useRef(0);
    const latest = useRef(null);
    latest.current = { onSave, success, disabled };
    const key = JSON.stringify(saved);
    const setBase = (next) => {
        baseRef.current = next;
        setBaseState(next);
    };
    const reference = () => flying.current || baseRef.current;

    // Une relecture : les champs suivent ce qui est enregistré, sauf ce qui attend son envoi et ce qu'on est en train de changer (un
    // champ qui diffère de ce qui était enregistré avant elle).
    useEffect(() => {
        const before = baseRef.current;
        setBase(saved);
        setValues((current) => {
            const typing = Object.keys(current).filter((name) => !same(current[name], before[name]));

            return { ...saved, ...pick(current, typing), ...waiting.current };
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    const sendOne = async () => {
        const { onSave: save, disabled: off } = latest.current;
        const sent = waiting.current;
        const payload = { ...baseRef.current, ...sent };
        const count = entry.current.changes();
        waiting.current = {};

        if (off || same(payload, baseRef.current)) {
            return null;
        }
        flying.current = payload;
        const answer = await save(payload);
        flying.current = null;

        if (answer?.ok) {
            const { success: said } = latest.current;
            setBase(payload);

            return { ok: true, text: typeof said === "function" ? said(payload) : said, count };
        }
        setValues((current) => ({ ...current, ...pick(baseRef.current, Object.keys(sent).filter((name) => !(name in waiting.current))) }));

        return { ok: false, text: answer?.detail || answer?.errorMessage };
    };
    const entry = useRef(null);

    if (!entry.current) {
        entry.current = {
            changes: () => Object.entries(waiting.current).reduce((sum, [name, value]) => sum + changesOf(reference()[name], value), 0),
            revert: () => {
                const names = Object.keys(waiting.current);
                waiting.current = {};
                setValues((current) => ({ ...current, ...pick(reference(), names) }));
            },
            send: () => {
                turn.current = flying.current ? turn.current.then(sendOne) : sendOne();

                return turn.current;
            },
        };
    }

    const change = (next) => {
        const before = reference();
        waiting.current = Object.fromEntries(Object.entries({ ...waiting.current, ...next }).filter(([name, value]) => !same(value, before[name])));
        setValues((current) => ({ ...current, ...next }));
        clearTimeout(timer.current);
        timer.current = 0;
    };
    const flush = () => {
        timer.current = 0;
        saveNow(entry.current);
    };
    const now = (next) => {
        change(next);
        flush();
    };
    const set = (next) => {
        change(next);

        if (!immediate) {
            holdSave(entry.current);
        } else if (delay) {
            timer.current = setTimeout(flush, delay);
        } else {
            flush();
        }
    };

    useEffect(() => () => {
        if (timer.current) {
            clearTimeout(timer.current);
            flush();
        } else {
            leaveSave(entry.current);
        }
    }, []);

    return { values, setValues, base, setBase, set, now };
}
