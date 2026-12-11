// Route : /settings/pc-games/pending — les jeux PC à installer.
import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Listing } from "../../bricks/Listing.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { PlaceholderRow } from "../../bricks/PlaceholderRow.jsx";
import { Section } from "../../bricks/Section.jsx";
import { fetchPendingInstalls } from "../../libs/api.js";
import { formatSize } from "../../libs/format.js";
import { GameCover } from "../../screens/library/HeroArt.jsx";
import { toast } from "../../shell/Shell.jsx";
import SettingsPage, { useQueryState, useSettingsNavigation } from "../SettingsPage.jsx";
import { PC_GAMES, PC_PENDING } from "../PcGames.jsx";

// LES JEUX PC À INSTALLER (chantier 99) : chaque source de roms/pc, de ce serveur puis de chaque disque — un même jeu
// sur deux disques y est deux fois, chacun avec sa source. Le sous-titre (le porteur, 2026-12-06 : « ça doit être
// provenance et taille du jeu ») : d'où vient la source, puis sa taille. Chaque jeu, installé ou non, s'ouvre sur sa
// pré-installation (PendingGame.jsx ; le porteur : « tous les liens vont vers le préinstall ») : l'installer est dans
// sa page, jamais sur la ligne.
export const pendingGamePath = (reference, source = "") => `${PC_PENDING}/${encodeURIComponent(reference)}${source ? `?${new URLSearchParams({ source })}` : ""}`;

export const readPending = () => fetchPendingInstalls().then((answer) => ({
    ok: answer.ok,
    errorMessage: answer.errorMessage,
    entries: answer.data?.entries || [],
}));

export default function Pending() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const [read, update] = useQueryState();
    const [answer, setAnswer] = useState(null);
    const search = read("q");

    useEffect(() => {
        let cancelled = false;
        readPending().then((result) => {
            if (cancelled) {
                return;
            }
            if (!result.ok) {
                toast(result.errorMessage || t("settings.loadFailed"), "danger");
            }
            setAnswer(result);
        });

        return () => {
            cancelled = true;
        };
    }, [t]);

    const entries = useMemo(() => {
        const needle = search.trim().toLowerCase();
        const all = answer?.entries || [];

        return needle ? all.filter((entry) => entry.title.toLowerCase().includes(needle)) : all;
    }, [answer, search]);

    return (
        <SettingsPage title={t("pcGames.pending")} parent={PC_GAMES} levels={{ [PC_GAMES]: t("settings.items.pcGames.label") }} guides={[["consoles"]]}>
            <Section title={t("pcGames.pendingList")} help={t("pcGames.pendingListHelp")} sense="play">
                <Listing items={entries} loading={answer === null} search={search} onSearch={(q) => update({ q, page: null })} page={read("page")}
                    onPage={(page) => update({ page: page > 1 ? page : null })} placeholder={t("pcGames.search")}
                    found={t("pcGames.found", { count: entries.length })} empty={t("pcGames.none")}
                    placeholderRow={() => <PlaceholderRow lead="cover" />}
                    render={(entry) => {
                        const key = `pp-${entry.disk || ""}-${entry.reference}`;

                        return (
                            <NavRow key={key} id={key} icon="bi-box-arrow-in-down" label={entry.title}
                                lead={<GameCover consoleId="pc" reference={entry.reference} game={{}} />}
                                help={[entry.disk || t("consoles.sourceHere"), formatSize(entry.sizeBytes)]}
                                onOpen={() => open(pendingGamePath(entry.reference, entry.disk), key, { entry })} />
                        );
                    }} />
            </Section>
        </SettingsPage>
    );
}
