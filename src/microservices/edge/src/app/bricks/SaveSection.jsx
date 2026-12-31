import React, { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Form, FormButton, formContext } from "../ui/Forms.jsx";
import { AutoSaved } from "./AutoMark.jsx";
import { ButtonSection, saveState, useFormReply } from "./ButtonSection.jsx";
import { Rows } from "./Rows.jsx";
import { Section } from "./Section.jsx";
import { useAutoSave } from "./use-auto-save.js";

// UNE SECTION DE RÉGLAGES QUI S'ENREGISTRE — écrite UNE fois : ses champs (`children(values, set, form)`), et ce qui les
// envoie.
//
//   <SaveSection id="lg" title={…} help={…} saved={{ kernel: true }} onSave={(values) => api(values)}>
//       {(values, set) => <SwitchRow … checked={values.kernel} onChange={(kernel) => set({ kernel })} />}
//   </SaveSection>
//
// SANS CHAMP TEXTE, TOUT PART AU CHANGEMENT (`#845`, use-auto-save.js) : un interrupteur, un sélecteur, une glissière, un choix
// passent par `set`, attendent le décompte de la page (`#1093`, save-countdown.jsx), et leur réponse est un toast ; chaque ligne le dit par l'éclair après
// son nom (AutoMark). `immediate` : sans décompte, une préférence de l'appareil. AVEC UN CHAMP
// TEXTE, elle a un bouton (« C'est seulement quand il y a un input ou textarea (onInput) qu'on doit rajouter le bouton
// formulaire », le porteur, 2026-12-07), et TOUT L'ATTEND, interrupteurs compris (le porteur, 2026-12-30 : « les champs/switches
// qui sont dans des formulaires avec un bouton de validation, ne doit pas être en auto-commit ») : `set` change alors la valeur
// sans l'envoyer. Un champ texte passe par `form` (formContext) ; la section lit dans ce qu'elle affiche si elle en a un, la page
// ne le déclare pas. Le bouton s'allume quand quelque chose a changé ; sa réponse est dans sa section (useFormReply, `#917`).
// LE BOUTON SUIT LA SECTION, DANS LA SIENNE (ButtonSection, `#844`), sans titre ni description (`#917`).
//
// `saved` : ce qui est enregistré (un objet) ; quand il change (une relecture), les champs le suivent. `onSave(values)` →
// la réponse ({ok, detail | errorMessage}) ; `success` : le texte d'un enregistrement réussi (ou `(values) => texte`).
// `disabled` : rien à enregistrer (une page grisée). `after` : ce qui suit les champs dans la section (une note).
// `rules` : les règles des champs texte ({champ: (values) => Ruleset…}, comme formContext) ; une règle enfreinte garde le
// bouton éteint.
//
// `data-live` : un champ qui n'appelle pas de bouton — le nombre d'une glissière change avec elle (RangeRow), la recherche d'une liste ne
// s'enregistre pas (Listing, DropRow).
const TYPED = 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="hidden"]):not([type="button"]):not([type="submit"]):not([data-live]), textarea';

export function SaveSection({ id, title, help = null, sense = "modify", saved, onSave, success = null, disabled = false, immediate = false, after = null, rules = {}, children }) {
    const { t } = useTranslation();
    const auto = useAutoSave({ saved, onSave, success, disabled, immediate });
    const { values, base } = auto;
    const reply = useFormReply(values);
    const [sending, setSending] = useState(false);
    const [typed, setTyped] = useState(false);
    const fields = useRef(null);

    // Un champ texte peut paraître ou partir avec une valeur (une case qui ouvre un mot de passe) : relu à chaque rendu
    // de ses champs.
    useLayoutEffect(() => {
        setTyped(Boolean(fields.current?.querySelector(TYPED)));
    }, [values, saved, disabled]);

    const broken = Object.values(rules).some((rule) => Boolean(rule(values)));
    const changed = !disabled && !broken && Object.keys(values).some((name) => JSON.stringify(values[name]) !== JSON.stringify(base[name]));
    const form = formContext(values, auto.setValues, rules);
    const set = typed ? form.setValues : auto.set;

    const send = async (event) => {
        event.preventDefault();

        if (!changed || sending) {
            return;
        }
        reply.clear();
        setSending(true);
        const sent = values;
        const answer = await onSave(sent);
        setSending(false);

        if (answer?.ok) {
            auto.setBase(sent);
            reply.success((typeof success === "function" ? success(sent) : success) || t("settings.saved"));
        } else {
            reply.failed(answer?.detail || answer?.errorMessage || t("settings.saveFailed"));
        }
    };

    return (
        <Form props={{ onSubmit: send }}>
            <Section title={title} help={help} sense={sense}>
                <div ref={fields}><AutoSaved.Provider value={!typed}><Rows>{children(values, set, form)}</Rows></AutoSaved.Provider></div>
                {after}
            </Section>
            {typed && (
                <ButtonSection state={saveState(t, { changed, broken, pending: sending })} reply={reply.view}>
                    <FormButton id={`${id}-save`} label={t("settings.save")} isReplaced={changed} pending={sending} />
                </ButtonSection>
            )}
        </Form>
    );
}
