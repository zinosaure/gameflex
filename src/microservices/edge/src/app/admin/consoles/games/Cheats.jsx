// Routes : /admin/consoles/<console>/games/<source>/cheats?ref= — LES CODES DE TRICHE D'UN JEU D'ICI (`#902` ; le
// porteur, 2026-12-08 : « à rajouter la page cheats code dans settings/consoles/games/(gameid) »), un code de ce compte ouvert sur place
// (`?open=`) ; …/cheat-add?ref= — en ajouter un.
//
// La page du panneau des codes de la partie (screens/play/menu/Cheats.jsx, `#892`), dans les Réglages : UN LISTING, EN PREMIER
// (le porteur, 2026-12-09 : « le listing toujours en premier dans la page ») — vos codes d'abord, puis ceux du jeu (la
// base de libretro, les autres comptes) —, « Télécharger » (CheatsSourceSection, la même que dans le préréglage et la
// partie), puis « Plus », toujours en dernier (le porteur, 2026-12-09 : « la section plus est toujours en dernier (c'est
// une règle) ») : « Ajouter un code » (sa page : pas de formulaire avec la liste). RIEN NE S'Y ALLUME :
// chaque joueur active un code dans sa partie (décision du chantier 102 ; le porteur, 2026-12-08 : « les cheats code ne
// s'activer jamais seul. C'est l'utilisateur qui choisit »). Un code ajouté ici va au fichier du compte, `<compte>.txt`,
// éteint ; seul son auteur le retire (cheats.Add, cheats.Remove, au kernel du serveur et du téléphone).
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BandRow } from "../../../bricks/BandRow.jsx";
import { DangerRow } from "../../../bricks/DangerRow.jsx";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { ItemRow } from "../../../bricks/ItemRow.jsx";
import { Listing, useListSearch } from "../../../bricks/Listing.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { ButtonSection, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { TextRow } from "../../../bricks/TextRow.jsx";
import { addGameCheat, gameCheatCodes, gameCheats, removeGameCheat } from "../../../libs/api.js";
import { cheatCode, cheatOrigin, cheatRules } from "../../../libs/cheats.js";
import { useData } from "../../../libs/data.jsx";
import { fact } from "../../../libs/format.js";
import { CheatsSourceSection } from "../../../screens/library/GameSettings.jsx";
import { toast } from "../../../shell/Toasts.jsx";
import { Form, FormButton, formContext, Ruleset } from "../../../ui/Forms.jsx";
import SettingsPage, { NotFound, useOpenRow, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { gamePagePath, gameSourceOf, isLocal, sourcePath, useAddressedGame, useGameTitle, useLevels } from "../Games.jsx";

const GUIDES = [["consoles"], ["library", "keep-favorites"]];

// LE JEU ET SES CODES, pour les deux pages : la liste du compte (`undefined` tant qu'elle se lit, `null` refusée), si
// son émulateur applique des codes, et de quoi la relire.
function useGameCheats() {
    const { t } = useTranslation();
    const addressed = useAddressedGame();
    const { consoleId, slug, source, reference, game } = addressed;
    const title = useGameTitle(consoleId, source, game);
    const [codes, setCodes] = useState(undefined);
    const [supported, setSupported] = useState(undefined);
    const [epoch, setEpoch] = useState(0);
    const local = isLocal(source);
    const gameSource = gameSourceOf(source);

    useEffect(() => {
        if (!local) {
            setCodes(null);

            return undefined;
        }
        let cancelled = false;
        gameCheatCodes(consoleId, reference, gameSource).then((answer) => !cancelled && setCodes(answer.ok ? answer.data || [] : null));
        gameCheats(consoleId, reference, "", gameSource).then((answer) => !cancelled && setSupported(Boolean(answer.ok && answer.data?.supported)));

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [consoleId, slug, reference, epoch]);

    const cheatsPage = gamePagePath(consoleId, slug, reference, "cheats");

    return {
        ...addressed, title, codes, supported, gameSource, local, cheatsPage,
        reload: () => setEpoch((value) => value + 1),
        levels: { ...useLevels(consoleId, slug, title), [`${sourcePath(consoleId, slug)}/cheats`]: t("play.cheats.title") },
    };
}

export default function Cheats() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const { row: band, shows, close } = useOpenRow();
    const { consoleId, slug, reference, game, codes, supported, gameSource, local, levels, reload } = useGameCheats();
    // Mes serveurs fédérés : le nom de celui d'où vient un code téléchargé (`server-<id>.txt`).
    const { exchanges } = useData();
    // Vos codes d'abord, puis les autres.
    const ordered = [...(codes || []).filter((entry) => entry.mine), ...(codes || []).filter((entry) => !entry.mine)];
    const found = useListSearch(ordered, (entry) => [entry.description, entry.code, entry.mine ? "" : cheatOrigin(entry.origin, t, exchanges)].join(" "));
    const remove = async (entry) => {
        const answer = await removeGameCheat(consoleId, reference, gameSource, entry.code);

        toast(answer.ok ? t("gameAdmin.cheatRemoved", { name: entry.description || entry.code }) : answer.errorMessage || t("settings.actionFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            close();
            reload();
        }
    };
    // Un code du compte s'ouvre sur ce qu'on en fait : le retirer, pour tous les comptes ; celui d'un autre fichier se lit — seul son auteur
    // le retire.
    const row = (entry) => (entry.mine ? (
        <BandRow key={entry.code} id={`gc-mine-${entry.code}`} label={entry.description || entry.code} help={entry.description ? fact(t("play.cheats.code"), entry.code) : null} {...band(entry.code)}>
            <InfoRow label={t("play.cheats.origin")} value={t("gameAdmin.cheatYours")} />
            <DangerRow id="gc-delete" label={t("play.cheats.delete")} help={t("gameAdmin.cheatDeleteHelp")} question={t("play.cheats.deleteConfirm")} onConfirm={() => remove(entry)} />
        </BandRow>
    ) : <ItemRow key={entry.code} label={entry.description || entry.code} value={entry.description ? entry.code : null} help={cheatOrigin(entry.origin, t, exchanges)} />
    );

    return (
        <SettingsPage title={t("play.cheats.title")} parent={gamePagePath(consoleId, slug, reference)} levels={levels} guides={GUIDES}>
            {!local || game === null || codes === null ? <NotFound /> : (
                <>
                    <Section title={t("play.cheats.list")} help={t("gameAdmin.cheatsListHelp")} sense="modify">
                        <Listing items={found.found} loading={codes === undefined} search={found.search} onSearch={found.onSearch} placeholder={t("gameAdmin.cheatsSearch")}
                            searchKey="gc-search" found={t("play.cheats.found", { count: found.found.length })} empty={t("play.cheats.none")} opened={(entry) => shows(entry.code)} render={row} />
                    </Section>
                    <CheatsSourceSection consoleId={consoleId} reference={reference} game={gameSource}
                        onMessage={(text, failed) => toast(text, failed ? "danger" : "success")} onDownloaded={reload} />
                    {/* « Ajouter un code » en dernier, « Plus » l'est toujours ; dix codes par page, la ligne reste à portée. */}
                    <Section title={t("more")} help={t("play.cheats.moreHelp")} sense="modify">
                        <Rows>
                            <NavRow id="gc-add" label={t("play.cheats.addTitle")}
                                help={supported === false ? t("gameAdmin.cheatsUnsupported") : t("play.cheats.help")} pending={supported === undefined} disabled={supported === false}
                                onOpen={() => open(gamePagePath(consoleId, slug, reference, "cheat-add"), "gc-add", { game })} />
                        </Rows>
                    </Section>
                </>
            )}
        </SettingsPage>
    );
}

// AJOUTER UN CODE : son nom, son code, « Ajouter » — le formulaire du panneau de la partie (CheatAddPanel), éteint ici.
// Ajouté, retour à la liste.
export function CheatAddPage() {
    const { t } = useTranslation();
    const { back } = useSettingsNavigation();
    const { consoleId, reference, game, gameSource, local, supported, levels, cheatsPage } = useGameCheats();
    const [values, setValues] = useState({ "ca-name": "", "ca-code": "" });
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues, cheatRules(t, "ca-code"));
    const reply = useFormReply(values);
    const code = cheatCode(values["ca-code"]);
    const name = (values["ca-name"] || "").trim();

    const add = async (event) => {
        event.preventDefault();

        if (!code || Ruleset.hasFeedbacks(form) || pending) {
            return;
        }
        reply.clear();
        setPending(true);
        const answer = await addGameCheat(consoleId, reference, gameSource, { code, description: name });
        setPending(false);

        if (!answer.ok) {
            reply.failed(answer.errorMessage || t("settings.actionFailed"));

            return;
        }
        toast(t("gameAdmin.cheatAdded", { name: name || code }), "success");
        back(cheatsPage);
    };

    return (
        <SettingsPage title={t("play.cheats.addTitle")} parent={cheatsPage} levels={levels} guides={GUIDES}>
            {!local || game === null ? <NotFound /> : (
                <Form props={{ onSubmit: add }}>
                    <Section title={t("play.cheats.addTitle")} help={supported === false ? t("gameAdmin.cheatsUnsupported") : t("play.cheats.help")} sense="modify">
                        <Rows>
                            <TextRow id="ca-name" label={t("play.cheats.name")} context={form} props={{ placeholder: t("play.cheats.namePlaceholder") }} />
                            <TextRow id="ca-code" kind="longtext" label={t("play.cheats.code")} help={t("play.cheats.codeHelp")} context={form}
                                props={{ rows: 3, className: "font-monospace", placeholder: t("play.cheats.codePlaceholder") }} />
                        </Rows>
                    </Section>
                    <ButtonSection state={supported === false ? t("submit.cheatAdd.unsupported") : pending ? t("submit.state.pending") : !code ? t("submit.cheatAdd.idle")
                            : Ruleset.hasFeedbacks(form) ? t("submit.state.broken") : t("submit.cheatAdd.ready")} reply={reply.view}>
                        <FormButton id="ca-submit" label={t("play.cheats.add")} isReplaced={Boolean(name || (values["ca-code"] || "").trim())} pending={pending}
                            disabled={!code || Boolean(Ruleset.hasFeedbacks(form)) || supported === false} />
                    </ButtonSection>
                </Form>
            )}
        </SettingsPage>
    );
}
