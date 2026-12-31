import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { BandRow } from "../../../bricks/BandRow.jsx";
import { ButtonSection, saveState, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { Listing, useListSearch } from "../../../bricks/Listing.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { SwitchRow } from "../../../bricks/SwitchRow.jsx";
import { TextRow } from "../../../bricks/TextRow.jsx";
import { playedHost } from "../../../libs/api.js";
import { cheatCode, cheatOrigin, cheatRules } from "../../../libs/cheats.js";
import { useData } from "../../../libs/data.jsx";
import { fact } from "../../../libs/format.js";
import { Form, FormButton, formContext, Ruleset } from "../../../ui/Forms.jsx";
import { CheatsSourceSection } from "../../library/GameSettings.jsx";
import { useMenuNav } from "./Frame.jsx";
import { usePlayMenu } from "./shared.js";

// LES CODES DE TRICHE (`#884`, chantier 102) : ceux du dossier du jeu, `cheats/<console>/<jeu>/`, que tous les comptes
// voient, appliqués en direct par le moteur (`setCheats`). Un code ajouté ici va au fichier du compte (`<compte>.txt`) : sa ligne
// s'ouvre sur ce qu'on peut en faire — l'activer, le modifier, le retirer (BandRow). Un code d'un autre fichier (la base de libretro,
// un autre compte) n'est qu'un interrupteur : seul son auteur le modifie. Aucun code ne s'allume tout seul ; ce que le compte
// allume est gardé pour lui (le porteur, 2026-12-08 : « les cheats code ne s'activer jamais seul. C'est l'utilisateur qui choisit »).
// LA LISTE EN PREMIER : ses codes d'abord, puis les autres — une base peut en avoir des centaines (725 pour Super Mario Bros.) — ;
// dix par page, une recherche au-delà. Puis « Télécharger » (CheatsSourceSection), puis l'ajout, à sa page (`#892`). Un
// téléchargement fait relire son dossier à la partie, sans la redémarrer (la liste repart, `setcheats`, et revient avec les nouveaux).

// LA LISTE DE CETTE PARTIE, tenue le temps du menu : ses pages (la liste, l'ajout, un code) la partagent.
export function useCheats(cheats, context) {
    const { t } = useTranslation();
    const [entries, setEntries] = useState(cheats?.appliedCheats || []);
    const [pending, setPending] = useState(false);
    // La liste part entière ; la réponse rend celle qui est appliquée (les codes sur une ligne). Refusée, la liste
    // d'avant revient, et le refus se dit sous le bouton de la page qui l'a demandée (`refused`, `#917`), sinon en avis.
    const push = (next, done, refused) => {
        const before = entries;
        setEntries(next);
        setPending(true);
        cheats.setCheats(next, (refusal, applied) => {
            setPending(false);

            if (refusal) {
                const reason = refusal.detail || t("play.cheats.failed");
                setEntries(before);
                refused ? refused(reason) : context.toast.open(reason, { variant: "error" });

                return;
            }
            applied && setEntries(applied);
            done?.(applied || next);
        });
    };

    return { entries, pending, push, active: entries.filter((entry) => entry.enabled).length };
}

const isMine = (entry) => !entry.origin || entry.mine;

export function CheatsPage() {
    const { t } = useTranslation();
    const nav = useMenuNav();
    const { session, cheats, context, ask } = usePlayMenu();
    const { entries, pending, push } = cheats;
    const [page, setPage] = useState(1);
    const [open, setOpen] = useState(null);
    // D'où vient un code qui n'est pas du compte : la base de libretro, un serveur fédéré, ou le compte qui l'a ajouté
    // (libs/cheats.js). Le nom d'un serveur se lit dans mes serveurs, sauf pour une partie chez un serveur fédéré : ses
    // fichiers parlent de SON registre.
    const { servers } = useData();
    const originOf = (origin) => cheatOrigin(origin, t, playedHost() ? null : servers);
    // Ses codes, puis ceux des autres fichiers ; chacun garde son index.
    const indexed = entries.map((entry, index) => ({ entry, index }));
    const ordered = [...indexed.filter(({ entry }) => isMine(entry)), ...indexed.filter(({ entry }) => !isMine(entry))];
    const listed = useListSearch(ordered, ({ entry }) => [entry.description, entry.code, entry.origin ? originOf(entry.origin) : ""].join(" "));
    const change = (index, next) => push(entries.map((item, at) => (at === index ? { ...item, ...next } : item)));

    const row = ({ entry, index }) => {
        const code = entry.description ? fact(t("play.cheats.code"), entry.code) : null;

        return isMine(entry) ? (
            <BandRow key={index} id={`pt-cheat-${index}`} label={entry.description || entry.code} value={t(entry.enabled ? "settings.switchOn" : "settings.switchOff")} help={code}
                open={open === index} onToggle={() => setOpen(open === index ? null : index)}>
                <SwitchRow id="pc-enabled" label={t("play.cheats.apply")} checked={Boolean(entry.enabled)} disabled={pending} onChange={(enabled) => change(index, { enabled })} />
                <NavRow id="pc-edit" label={t("play.cheats.update")} onOpen={() => nav.open(`edit:${index}`)} />
                <NavRow id="pc-delete" label={t("play.cheats.delete")} danger opens="delete" disabled={pending}
                    onOpen={() => ask({ title: t("play.cheats.deleteTitle"), message: t("play.cheats.deleteConfirm"),
                    confirmLabel: t("play.cheats.delete"), danger: true, onConfirm: () => {
                        setOpen(null);
                        push(entries.filter((_, at) => at !== index));
                    } })} />
            </BandRow>
        ) : <SwitchRow key={index} id={`pt-cheat-${index}`} label={entry.description || entry.code} help={fact(t("play.cheats.origin"), originOf(entry.origin))} checked={Boolean(entry.enabled)}
            onChange={(enabled) => change(index, { enabled })} />;
    };

    return (
        <>
            <Listing items={listed.found} search={listed.search} onSearch={listed.onSearch} placeholder={t("gameAdmin.cheatsSearch")} searchKey="pt-search"
                found={t("play.cheats.found", { count: listed.found.length })} empty={t("play.cheats.none")} page={page} onPage={setPage} render={row} />
            <CheatsSourceSection consoleId={session.consoleId} reference={session.reference} host={playedHost()}
                onMessage={(text, failed) => context.toast.open(text, { variant: failed ? "error" : "success" })} onDownloaded={() => push(entries)} />
            <Section title={t("more")} help={t("play.cheats.moreHelp")} sense="modify">
                <Rows><NavRow id="pt-new" label={t("play.cheats.addTitle")} help={t("play.cheats.help")} onOpen={() => nav.open("new")} /></Rows>
            </Section>
        </>
    );
}

// UN CODE À ÉCRIRE : son nom et son code pour un nouveau ; son code seul pour un des siens (`index`), son nom restant celui de l'ajout. UN
// CODE SUR UNE LIGNE, BORNÉ (`#884`) : libs/cheats.js, avec la page d'un jeu des Réglages (`#902`). Accepté, on revient à la liste ;
// refusé, la raison est sous le bouton (`#917`). DÉJÀ DANS LA LISTE (la base, un autre compte), il est refusé ici, comme le serveur le fait dans
// les Réglages : ajouté, il se fondrait dans l'autre, sans qu'on le voie ni qu'on puisse le retirer.
export function CheatPage({ index = null }) {
    const { t } = useTranslation();
    const nav = useMenuNav();
    const { cheats: { entries, pending, push } } = usePlayMenu();
    const edited = index === null ? null : entries[index];
    const [values, setValues] = useState({ "pt-name": "", "pt-code": edited?.code || "" });
    const form = formContext(values, setValues, cheatRules(t, "pt-code"));
    const reply = useFormReply(values);
    const code = cheatCode(values["pt-code"]);
    const broken = Boolean(Ruleset.hasFeedbacks(form));
    const changed = edited ? code !== edited.code : Boolean(values["pt-name"].trim() || values["pt-code"].trim());

    const submit = (event) => {
        event.preventDefault();

        if (!code || broken) {
            return;
        }
        if (entries.some((item, at) => at !== index && item.code === code)) {
            reply.failed(t("kernelErrors.cheat_exists"));

            return;
        }
        reply.clear();
        push(edited ? entries.map((item, at) => (at === index ? { ...item, code } : item)) : [...entries, { code, enabled: true, description: values["pt-name"].trim() }], nav.back, reply.failed);
    };

    return (
        <Form props={{ onSubmit: submit }}>
            <p className="gf-help m-0">{t(edited ? "play.cheats.codeSectionHelp" : "play.cheats.help")}</p>
            <Rows>
                {!edited && <TextRow id="pt-name" label={t("play.cheats.name")} context={form} props={{ placeholder: t("play.cheats.namePlaceholder") }} />}
                <TextRow id="pt-code" kind="longtext" label={t("play.cheats.code")} help={t("play.cheats.codeHelp")} context={form}
                    props={{ rows: 3, className: "font-monospace", placeholder: t("play.cheats.codePlaceholder") }} />
            </Rows>
            <ButtonSection reply={reply.view} state={edited ? saveState(t, { changed, broken: !code || broken, pending })
                : pending ? t("submit.state.pending") : !code ? t("submit.cheatAdd.idle") : broken ? t("submit.state.broken") : t("submit.cheatAdd.ready")}>
                <FormButton id="pt-submit" label={t(edited ? "play.cheats.update" : "play.cheats.add")} isReplaced={changed} pending={pending} disabled={!code || broken || !changed} />
            </ButtonSection>
        </Form>
    );
}
