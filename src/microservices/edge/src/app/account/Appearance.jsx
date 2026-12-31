import React from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../bricks/ActionButton.jsx";
import { AutoSaved } from "../bricks/AutoMark.jsx";
import { RangeRow } from "../bricks/RangeRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { SelectRow } from "../bricks/SelectRow.jsx";
import { useAutoSave } from "../bricks/use-auto-save.js";
import { updateMe } from "../libs/api.js";
import { applyLook, DEFAULT_LOOK, isDefaultLook, lookOf, LOOKS, SLOPE_MAX, useLook } from "../libs/appearance.js";
import { can, useAuth, useData } from "../libs/data.jsx";
import { CLIENT } from "../libs/client.js";
import { useLayoutKind } from "../libs/layout.js";
import SettingsPage, { usePageText } from "../settings/SettingsPage.jsx";

// Route : /account/appearance — L'APPARENCE DE GAMEFLEX, AU CHOIX DE CHAQUE JOUEUR (`#1073`, issue #221 ; le porteur,
// 2026-12-29 : « l'esthétique de l'App on pourra le rajouter dans /account pour que chaque joueur modifie l'aspect comme il
// veut avec les réglages qu'on a déjà ») : la police, les couleurs, l'espacement, le dessin des menus, la pente, les titres et
// les boutons (libs/appearance.js). LA PAGE SE MONTRE ELLE-MÊME : tout change au toucher, puis s'enregistre avec le compte
// (`PATCH /auth/me`, `appearance`) et suit le joueur sur tous ses appareils ; un refus rend l'apparence d'avant. Sans compte
// (GameFlex FE), elle est celle de cet appareil.
//
// DES CHOIX COMME LES AUTRES, UN PAR LIGNE (SelectRow ; le porteur, 2026-12-30 : « Évite des mettre les doubles (ou plus) colonnes […] Il faut
// toujours mettre sur un seul row les éléments ») ; chaque valeur a son échantillon devant elle, dessiné avec ses propres variables (Sample).
const TONES = ["amber", "green", "sky", "rose", "indigo"];

function Sample({ name, choice, t }) {
    switch (name) {
    case "font": return <b className={`look-font-${choice}`}>Aa</b>;
    case "colors": return <span className={`gf-tones look-colors-${choice}`}>{TONES.map((tone) => <i key={tone} className={`tone-${tone}`}></i>)}</span>;
    case "spacing": return <span className={`gf-strokes gf-strokes-${choice}`}><i></i><i></i><i></i></span>;
    case "menus": return choice === "bands" ? <span className="gf-tones gf-tones-wide">{["amber", "sky", "indigo"].map((tone) => <i key={tone} className={`tone-${tone}`}></i>)}</span>
        : <span className="gf-strokes gf-strokes-titles"><i></i><i></i><i></i></span>;
    case "titles": return <b style={{ fontStyle: choice === "slanted" ? "italic" : "normal" }}>{t("look.sample")}</b>;
    case "buttons": return <span className="gf-shape" style={{ transform: choice === "slanted" ? "skewX(-12deg)" : "none" }}></span>;
    default: return <span className={`gf-tones ${choice === "facts" ? "gf-tones-wide" : ""}`}>{["sky", "indigo", "amber"].map((tone) => <i key={tone} className={`tone-${tone}`}></i>)}</span>;
    }
}

export default function Appearance() {
    const { t, i18n } = useTranslation();
    const { title } = usePageText("appearance");
    const { user, refreshMe } = useAuth();
    const { capabilities } = useData();
    const kind = useLayoutKind();
    const look = useLook();
    const kept = !CLIENT && Boolean(user) && can(capabilities, "accounts");
    const saved = kept ? lookOf(user.appearance) : look;
    // CHAQUE CHOIX S'APPLIQUE À L'APPUI (`choose`), et se garde une fois la main arrêtée : la pente se tire (`#1093`).
    const auto = useAutoSave({
        saved,
        immediate: true,
        delay: 600,
        onSave: async (next) => {
            if (!kept) {
                return { ok: true };
            }
            // Celle d'un compte neuf ne s'écrit pas : le compte suit celle-là, quand une version la change.
            const answer = await updateMe({ appearance: isDefaultLook(lookOf(next)) ? null : next });

            if (answer.ok) {
                await refreshMe();
            } else {
                applyLook(saved);
            }

            return answer;
        },
    });
    const choose = (change) => {
        applyLook({ ...look, ...change });
        auto.set(change);
    };
    const choice = (name) => (
        <SelectRow key={name} id={`look-${name}`} label={t(`look.${name}.title`)} help={i18n.exists(`look.${name}.help`) ? t(`look.${name}.help`) : null} value={look[name]}
            onChange={(value) => choose({ [name]: value })} options={LOOKS[name].map((value) => ({ value, label: t(`look.${name}.${value}`),
                help: i18n.exists(`look.${name}.${value}Note`) ? t(`look.${name}.${value}Note`) : null, sample: <Sample name={name} choice={value} t={t} /> }))} />
    );

    return (
        <SettingsPage title={title} lead={t(kept ? "settings.items.appearance.help" : "look.deviceLead")}>
            <AutoSaved.Provider value>
                <Section title={t("look.text")} help={t("look.textHelp")} sense="modify">
                    <Rows>{["font", "colors", "spacing"].map(choice)}</Rows>
                </Section>
                <Section title={t("look.shapes")} help={t("look.shapesHelp")} sense="modify">
                    <Rows>
                        {choice("menus")}
                        {/* Une bande fermée n'a deux formes que sur un grand écran : un téléphone debout les empile, couché il les écrit sur la
                            tranche. Les grands titres n'en ont pas. */}
                        {["land", "tv"].includes(kind) && look.menus === "bands" && choice("closed")}
                        <RangeRow id="look-slope" label={t("look.slope")} help={t("look.slopeHelp")} value={look.slope} min={0} max={SLOPE_MAX} text={look.slope ? `${look.slope}°` : t("look.flat")}
                            bounds={[t("look.flat"), `${SLOPE_MAX}°`]} onChange={(slope) => choose({ slope })} />
                        {["titles", "buttons"].map(choice)}
                    </Rows>
                </Section>
                <Section title={t("look.default")} help={t("look.defaultHelp")}>
                    <ActionButton id="look-default" kind="other" label={t("look.reset")} disabled={isDefaultLook(look)} onClick={() => choose({ ...DEFAULT_LOOK })} />
                </Section>
            </AutoSaved.Provider>
        </SettingsPage>
    );
}
