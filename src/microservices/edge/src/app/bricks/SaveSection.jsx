import React, { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Form, FormButton, formContext } from "../ui/Forms.jsx";
import { ButtonSection, saveState, useFormReply } from "./ButtonSection.jsx";
import { Listing, useListSearch } from "./Listing.jsx";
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
// LES CHAMPS À ÉTAT PRÉDÉFINI PARTENT AU CHANGEMENT (`#845`, use-auto-save.js) : un interrupteur, un sélecteur, une
// glissière, un choix passent par `set` ; leur réponse est un toast. LES CHAMPS TEXTE ATTENDENT LE BOUTON (le porteur,
// 2026-12-07 : « C'est seulement quand il y a un input ou textarea (onInput) qu'on doit rajouter le bouton formulaire ») :
// ils passent par `form` (formContext), et la section n'a un bouton que si elle en montre un — lu dans ce qu'elle
// affiche, pas déclaré par la page. Actif quand un champ texte a changé ; sa réponse dans la section du bouton (useFormReply,
// `#917`), comme tout bouton. Une section mêlée fait les deux : l'interrupteur part seul, le texte attend.
// LE BOUTON SUIT LA SECTION, DANS LA SIENNE (ButtonSection, `#844`), sans titre ni description (`#917`).
//
// `saved` : ce qui est enregistré (un objet) ; quand il change (une relecture), les champs le suivent. `onSave(values)` →
// la réponse ({ok, detail | errorMessage}) ; `success` : le texte d'un enregistrement réussi (ou `(values) => texte`).
// `disabled` : rien à enregistrer (une page grisée). `after` : ce qui suit les champs dans la section (une note).
// `rules` : les règles des champs texte ({champ: (values) => Ruleset…}, comme formContext) ; une règle enfreinte garde le
// bouton éteint.
//
// `list` : DES LIGNES QUI PEUVENT ÊTRE NOMBREUSES (un interrupteur par serveur fédéré ; le porteur, 2026-11-25 :
// « Pagination et recherche, oui ») — `{ items, textOf, placeholder, render: (item, values, set) => ligne }` : un
// listing qui se cherche et se feuillette (Listing), sous les champs de `children` s'il y en a. Sa recherche n'est pas un
// champ à enregistrer.
// Le champ chiffré d'une glissière (Form.Range, `.form-range-value`) n'en est pas un : il part au changement avec elle.
const TYPED = 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="hidden"]):not([type="button"]):not([type="submit"]):not(.form-range-value), textarea';

export function SaveSection({ id, title, help = null, sense = "modify", saved, onSave, success = null, disabled = false, after = null, rules = {}, list = null,
    children = null }) {
    const { t } = useTranslation();
    const auto = useAutoSave({ saved, onSave, success, disabled });
    const { values, base } = auto;
    const reply = useFormReply(values);
    const [sending, setSending] = useState(false);
    const [typed, setTyped] = useState(false);
    const fields = useRef(null);

    // Un champ texte peut paraître ou partir avec une valeur (une case qui ouvre un mot de passe) : relu à chaque rendu
    // de ses champs.
    useLayoutEffect(() => {
        setTyped([...(fields.current?.querySelectorAll(TYPED) || [])].some((input) => input.getAttribute("data-key") !== `${id}-search`));
    }, [id, values, saved, disabled]);

    const broken = Object.values(rules).some((rule) => Boolean(rule(values)));
    const changed = !disabled && !broken && Object.keys(values).some((name) => !auto.autoKeys.has(name) && JSON.stringify(values[name]) !== JSON.stringify(base[name]));
    const form = formContext(values, auto.setValues, rules);
    const listed = useListSearch(list?.items || [], list?.textOf || (() => ""));

    const send = async (event) => {
        event.preventDefault();

        if (!changed || sending) {
            return;
        }
        auto.takeAll();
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
                <div ref={fields}>
                    {list ? (
                        <>
                            {children && <Rows className="mb-3">{children(values, auto.set, form)}</Rows>}
                            <Listing items={listed.found} search={listed.search} onSearch={listed.onSearch} placeholder={list.placeholder} searchKey={`${id}-search`}
                                render={(item) => list.render(item, values, auto.set)} />
                        </>
                    ) : (
                        <Rows>{children(values, auto.set, form)}</Rows>
                    )}
                </div>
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
