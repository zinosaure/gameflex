// Route : /admin/consoles/<console>/games/<source>/game?ref= — un jeu : d'ici, d'un serveur jumelé, d'une ressource.
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { DangerRow } from "../../../bricks/DangerRow.jsx";
import { DangerSection } from "../../../bricks/DangerSection.jsx";
import { DownloadRow } from "../../../bricks/DownloadRow.jsx";
import { GameFacts } from "../../../bricks/GameFacts.jsx";
import { GameImages } from "../../../bricks/GameImages.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Note } from "../../../bricks/Note.jsx";
import { RadioRow } from "../../../bricks/RadioRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { useConfirm } from "../../../bricks/use-confirm.jsx";
import { copyFederatedSheet, deleteInstall, deleteRom, discardCopy, gameCheats, gamePatch } from "../../../libs/api.js";
import { useData } from "../../../libs/data.jsx";
import { downloadOutcome, downloadTone, followDownload, queuedNotice, runDownload, useDownloads } from "../../../libs/downloads.js";
import { useFavorite } from "../../../bricks/use-favorite.js";
import { counted, fact, formatSize, statusOf } from "../../../libs/format.js";
import { gameMetadataStatus, useGameMetadata } from "../../../libs/metadata.js";
import { gameScreenPath } from "../../../libs/tabs.js";
import { toast } from "../../../shell/Toasts.jsx";
import SettingsPage, { NotFound, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { useSavesLink } from "../../../account/myfavorites/Sheet.jsx";
import { GameReset } from "../GameMetadata.jsx";
import { InstallPlace } from "./InstallPlace.jsx";
import { gamePagePath, gameSettingsPath, gameSourceOf, pausedPill, peerReference, refusalOf, sheetRefusalOf, SOURCE_ICONS, sourcePath, useAddressedGame, useGameTitle, useLevels,
    useSourceNames } from "../Games.jsx";

// LES SECTIONS D'UN JEU, LES MÊMES SUR SES TROIS PAGES (la mise en forme du porteur, 2026-11-24 ; le 2026-11-25 : « les
// sections dépendent du fait qu'on est dans catalogue/jeux ou consoles/jeux. Par exemple le download c'est différent. Dans
// consoles/jeux ça devient add to library ») : ses images, ses détails, puis ce qui suit — d'ici (LocalGame), d'un serveur
// jumelé (PeerGame), d'une ressource externe (ResourceGame). Ce qu'une page ne peut pas faire reste là, désactivé, avec sa
// raison.
//
// « JOUER MAINTENANT OU PLUS TARD » : le jouer — sa fiche à l'écran, pour un jeu d'ici seulement (`here`) — et mes favoris.
// `lent` : un jeu d'un serveur jumelé ne se joue pas là-bas (aucun compte ne s'y ouvre par un jumelage), il n'a donc ni
// favori ni sauvegarde tant qu'il n'est pas copié ici.
function PlaySection({ console, game, here, lent = false }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const favorite = useFavorite(console?.id, game);

    return (
        <Section title={t("gameAdmin.sections.play")} help={t("gameAdmin.sections.playHelp")} sense="play">
            <Rows>
                <NavRow id="gm-favorite" label={t(favorite.on ? "favorites.remove" : "favorites.add")}
                    help={t(lent ? "gameAdmin.playNotHere" : "favorites.help")} pending={favorite.pending || !favorite.loaded} disabled={!console || lent}
                    opens="action" icon={favorite.on ? "bi-star-fill" : "bi-star"} onOpen={favorite.toggle} />
                <NavRow id="gm-library" label={t("gameAdmin.play")} help={here ? t("gameAdmin.openInLibraryHelp") : t("gameAdmin.playNotHere")}
                    disabled={!here || !console} onOpen={() => navigate(gameScreenPath(console, game.reference))} />
            </Rows>
        </Section>
    );
}

// « PLUS » : ses sauvegardes (`saves`, useSavesLink : la page de Mes sauvegardes ; désactivée, sa raison dessous, quand il
// n'en a pas) et « Ce n'est pas le bon jeu ? » (`onMatch` ; désactivé pour un jeu d'ailleurs : sa fiche se corrige chez lui).
function MoreSection({ saves, onMatch = null }) {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();

    return (
        <Section title={t("more")} help={t("gameAdmin.sections.moreHelp")} sense="optional">
            <Rows>
                <NavRow id="gm-saves" label={t("catalog.saves.label")}
                    help={saves === undefined ? t("settings.loading") : saves.path ? saves.help : saves.reason} pending={saves === undefined} disabled={!saves?.path}
                    onOpen={() => open(saves.path, "gm-saves")} />
                <NavRow id="gm-match" label={t("gameAdmin.wrongGame")} help={onMatch ? t("gameAdmin.matchHelp") : t("gameAdmin.matchElsewhere")}
                    disabled={!onMatch} onOpen={onMatch || undefined} />
            </Rows>
        </Section>
    );
}

// UN JEU D'ICI (le modèle 23) : ses informations (sa fiche, son identifiant, sa taille) ; « Plus » — son correctif (lu à
// part, `…/patch` : installé ou non ; grisé sans identifiant de jeu), son apparence, les corrections de sa fiche ; le
// retirer de son disque ou de la bibliothèque, dans « Danger » (ses sauvegardes restent : deleteRom n'y touche pas).
function LocalGame({ consoleId, slug, source, game }) {
    const { t } = useTranslation();
    const { refreshCounts, consoles } = useData();
    const navigate = useNavigate();
    const console = consoles.find((entry) => entry.id === consoleId);
    const { open, back } = useSettingsNavigation();
    const gameSource = gameSourceOf(source);
    const metadata = useGameMetadata(consoleId, game.reference, gameSource);
    const [patch, setPatch] = useState(undefined);
    // SES CODES DE TRICHE (`#902`) : si son émulateur en applique, et combien le dossier du jeu en a (cheats.State).
    const [cheats, setCheats] = useState(undefined);
    const disk = source.kind === "disk" ? source.id : null;
    const missingId = Boolean(patch) && !patch.gameId;
    // UN JEU DE « PC (Ports) » EST À UNE AUTRE CONSOLE (`#1102`), d'où il se retire.
    const home = game.console ? consoles.find((entry) => entry.id === game.console)?.name || game.console : null;
    const saves = useSavesLink(console, game, metadata);

    useEffect(() => {
        let cancelled = false;
        gamePatch(consoleId, game.reference, gameSource).then((answer) => !cancelled && setPatch(answer.ok ? answer.data : null));
        gameCheats(consoleId, game.reference, "", gameSource).then((answer) => !cancelled && setCheats(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [consoleId, slug, game.reference]);

    const page = (name, key) => () => open(gamePagePath(consoleId, slug, game.reference, name), key, { game });

    return (
        <>
            <GameImages consoleId={consoleId} reference={game.reference} game={gameSource} />
            <Section title={t("details")} help={t("gameAdmin.sections.detailsHelp")} sense="info">
                <GameFacts facts={{ console: console?.name, origin: disk || t("consoles.sourceHere"), status: statusOf(game) || "untested", gameId: patch?.gameId, sizeBytes: game.sizeBytes,
                    onStatus: page("status", "g-status") }}
                    metadata={metadata} />
            </Section>
            {/* OÙ IL EST INSTALLÉ, un réglage : avant les sections qui n'ouvrent que des pages. */}
            {console?.installs && !console?.store && (
                <InstallPlace key={slug} name={game.title} disk={disk || ""} sizeBytes={game.sizeBytes || 0}
                    onMoved={(to) => {
                        refreshCounts();
                        navigate(gameSettingsPath(consoleId, { disk: to || null }, game.reference), { replace: true });
                    }} />
            )}
            <Section title={t("gameAdmin.sections.appearance")} help={t("gameAdmin.sections.appearanceHelp")} sense="modify">
                <Rows>
                    <NavRow id="gm-patch" label={t("gameAdmin.patch")} help={t(missingId ? "gameAdmin.noGameId" : "gameAdmin.patchHelp")}
                        value={patch?.gameId ? t(patch.installed ? "consoles.installed" : "consoles.missing") : null} state={patch?.installed ? "success" : "danger"} disabled={missingId}
                            onOpen={page("patch", "gm-patch")} />
                    {/* SES CODES DE TRICHE (`#902`) : grisés, leur raison dessous, quand son émulateur n'en applique pas. */}
                    <NavRow id="gm-cheats" label={t("play.cheats.title")}
                        help={cheats === undefined ? t("settings.loading") : cheats === null ? t("settings.loadFailed") : t(cheats.supported ? "gameAdmin.cheatsHelp" : "gameAdmin.cheatsUnsupported")}
                        value={cheats?.supported ? counted(t, "codes", cheats.count) : null} pending={cheats === undefined} disabled={!cheats?.supported}
                        onOpen={page("cheats", "gm-cheats")} />
                    <NavRow id="gm-appearance" label={t("consoles.appearance")} help={t("gameAdmin.appearanceHelp")} onOpen={page("appearance", "gm-appearance")} />
                    <NavRow id="gm-infos" label={t("gameAdmin.fixInfos")} help={t("gameAdmin.fixInfosHelp")} onOpen={page("infos", "gm-infos")} />
                </Rows>
            </Section>
            <PlaySection console={console} game={game} here />
            {/* « AJOUTER À LA BIBLIOTHÈQUE » (au lieu du « Télécharger » du Catalogue) : un jeu d'ici y est déjà. */}
            <Section title={t("gameAdmin.sections.library")} help={t("gameAdmin.sections.libraryHelp")} sense="add">
                <Rows>
                    <NavRow id="gm-download" label={t("gameAdmin.download")} help={t("gameAdmin.alreadyHereHelp")} disabled onOpen={() => {}} />
                </Rows>
            </Section>
            <MoreSection saves={saves} onMatch={page("match", "gm-match")} />
            {/* Réinitialiser la fiche couvre ses textes et ses images (les pages « Corriger les informations » et
                « Apparence ») : elle est ici, sur la page qui les ouvre toutes deux. */}
            <DangerSection>
                <NavRow id="gm-forget" label={t("gameAdmin.meta.forget")} help={t("gameAdmin.cacheHelp")} onOpen={page("forget", "gm-forget")} />
                <GameReset consoleId={consoleId} reference={game.reference} game={gameSource} title={metadata?.title || game.title} />
                {/* UN JEU PC EST SON INSTALLATION (chantier 99) : il se désinstalle ici, à son emplacement ; sa source reste dans
                    Réglages › PC › Jeux à installer. */}
                {console?.installs && !console?.store && (
                    <DangerRow id="gm-uninstall" label={t("installs.uninstall")} help={t("installs.uninstallHelp")} question={t("installs.confirm", { name: game.title })}
                        onConfirm={async () => {
                            const answer = await deleteInstall(consoleId, game.title, disk || "");

                            if (!answer.ok) {
                                toast(answer.errorMessage || t("settings.actionFailed"), "danger");

                                return;
                            }
                            toast(t("installs.uninstalled", { name: game.title }), "success");
                            refreshCounts();
                            back(sourcePath(consoleId, slug));
                        }} />
                )}
                {/* UN JEU STEAM se désinstalle dans Steam même (chantier 98) : GameFlex n'a pas de fichier à lui retirer. */}
                {!(console?.installs && !console?.store) && <DangerRow id="gm-remove" label={t(disk ? "gameAdmin.removeFromDisk" : "gameAdmin.remove")}
                    help={console?.store ? t("gameAdmin.storeRemoveHelp") : home ? t("gameAdmin.removeHome", { name: home }) : disk ? t("gameAdmin.removeDiskHelp", { name: disk })
                        : t("gameAdmin.removeHelp")}
                    disabled={Boolean(console?.store || home)}
                    question={t("gameAdmin.removeConfirm", { name: game.title })} onConfirm={async () => {
                        // LA SUPPRESSION EST UNE TÂCHE SUIVIE (le porteur, 2026-11-17 : « La suppression des gros jeux
                        // c'est long ») : acceptée, la page revient à la liste et le dit ; sa progression est dans
                        // En direct › Notifications ; sa fin, un avis, et les compteurs relus.
                        const answer = await deleteRom(consoleId, game.reference, disk);

                        if (!answer.ok || !answer.data?.downloadId) {
                            toast(answer.errorMessage || t("consoles.removeFailed"), "danger");

                            return;
                        }
                        toast(t("consoles.removing", { name: game.title }), "success");
                        back(sourcePath(consoleId, slug));
                        followDownload(answer.data.downloadId).then((done) => {
                            toast(done.ok ? t("consoles.removed", { name: game.title }) : done.errorMessage || t("consoles.removeFailed"), done.ok ? "success" : "danger");
                            refreshCounts();
                        });
                    }} />}
            </DangerSection>
        </>
    );
}


// « AJOUTER À LA BIBLIOTHÈQUE » un jeu d'un jumeau ou d'une ressource : le télécharger par la file des jeux (`command`), ou REPRENDRE SA COPIE ARRÊTÉE EN
// ROUTE, qui dit ce qui en est descendu et s'efface (`game.paused` ; le porteur, 2026-12-30, issue #185). `refused` : pourquoi il ne se copie pas.
// `children` : ses autres lignes.
function LibrarySection({ consoleId, source, from, game, command, refused = null, reload, children = null }) {
    const { t } = useTranslation();
    const { refreshCounts } = useData();
    const confirm = useConfirm();
    const key = `roms/${consoleId}/${game.reference}`;
    const running = useDownloads().find((entry) => entry.key === key) || null;
    const wasRunning = useRef(Boolean(running));
    const [discarding, setDiscarding] = useState(false);
    const size = formatSize(game.sizeBytes);
    const kept = running ? "" : formatSize(game.paused?.received);

    useEffect(() => {
        if (wasRunning.current && !running) {
            reload();
            refreshCounts();
        }
        wasRunning.current = Boolean(running);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [running]);

    const start = async () => {
        const answer = await runDownload({
            key, label: game.title, source: `${source.kind}:${source.id}`, onQueued: (position) => toast(queuedNotice(game.title, position, t), "info"),
            command: { ...command, section: "roms", ...(game.sizeBytes ? { total: game.sizeBytes } : {}) },
        });
        toast(downloadOutcome(answer, game.title, t), downloadTone(answer));
    };

    const discard = async () => {
        setDiscarding(true);
        const answer = await discardCopy(source, consoleId, command.body.reference);
        setDiscarding(false);
        toast(answer.ok ? t("gameAdmin.discarded", { name: game.title }) : answer.errorMessage || t("settings.actionFailed"), answer.ok ? "success" : "danger");
        reload();
    };

    const ask = () => confirm({
        title: t("consoles.fetchFrom", { source: from }),
        message: kept ? t("gameAdmin.resumeConfirm", { size: kept }) : t(size ? "gameAdmin.downloadConfirmSized" : "gameAdmin.downloadConfirm", { name: game.title, size }),
        confirmLabel: t(kept ? "gameAdmin.resume" : "consoles.download"),
        onConfirm: start,
    });

    return (
        <Section title={t("gameAdmin.sections.library")} help={t("gameAdmin.sections.libraryHelp")} sense="add">
            <Rows>
                {running ? <DownloadRow entry={running} id="gm-download" label={t("gameAdmin.download")} />
                    : <NavRow id="gm-download" label={t("gameAdmin.download")}
                        help={refused || (game.here ? t("gameAdmin.alreadyHereHelp")
                            : [pausedPill(game, t), t(size ? "gameAdmin.downloadHelp" : "gameAdmin.downloadHelpUnsized", { size, source: from })])}
                        disabled={Boolean(refused) || Boolean(game.here)} opens="confirm" onOpen={ask} />}
                <DangerRow id="gm-discard" label={t("gameAdmin.discard")} help={t(kept ? "gameAdmin.discardHelp" : "gameAdmin.discardNone")} disabled={!kept} pending={discarding}
                    question={t("gameAdmin.discardConfirm", { size: kept, name: game.title })} onConfirm={discard} />
                {children}
            </Rows>
        </Section>
    );
}

function PeerGame({ consoleId, source, from, game, reload }) {
    const { t } = useTranslation();
    const { consoles } = useData();
    const console = (consoles || []).find((entry) => entry.id === consoleId);
    const confirm = useConfirm();
    const gameSource = gameSourceOf(source);
    const metadata = useGameMetadata(consoleId, game.reference, gameSource);
    const failure = metadata === null ? gameMetadataStatus(consoleId, game.reference, gameSource) : null;
    // LES SOURCES D'UN JEU (chantier 61, `#808`) : un serveur prête aussi ses ressources externes, et un jeu peut
    // être dans plusieurs — ses sources arrivent de la meilleure à la moins bonne (disponibilité, adéquation, débit).
    // La première est choisie ; la page en prend une autre, que le téléchargement demande (`source`).
    const sources = game.sources || [];
    const [chosen, setChosen] = useState(sources[0]?.id || "");
    const [copying, setCopying] = useState(false);

    const copySheet = async () => {
        setCopying(true);
        const answer = await copyFederatedSheet(consoleId, game.reference, gameSource);
        setCopying(false);
        toast(answer.ok ? t("gameAdmin.sheetCopied", { name: metadata?.title || game.title }) : answer.errorMessage || t("settings.actionFailed"), answer.ok ? "success" : "danger");
    };

    const askSheet = () => confirm({
        title: t("gameAdmin.copySheet"),
        message: t("gameAdmin.copySheetConfirm", { name: metadata?.title || game.title, source: from }),
        confirmLabel: t("gameAdmin.copySheetDo"),
        onConfirm: copySheet,
    });

    return (
        <>
            <GameImages consoleId={consoleId} reference={game.reference} game={gameSource} />
            <Section title={t("details")} help={t("gameAdmin.sections.detailsHelp")} sense="info">
                <GameFacts facts={{ console: console?.name, here: game.here, origin: from, status: statusOf(game) || "untested", sizeBytes: game.sizeBytes }} metadata={metadata}
                    refusal={failure !== null ? sheetRefusalOf(failure, from, t) : null} />
            </Section>
            {sources.length > 1 && (
                <Section title={t("gameAdmin.sourcesTitle")} help={t("gameAdmin.sourcesHelp")} sense="modify">
                    <Rows>
                        <RadioRow id="gm-source" value={chosen} onChange={setChosen} options={sources.map((option, index) => ({
                            value: option.id,
                            icon: SOURCE_ICONS[option.kind] || "bi-hdd-network",
                            label: option.name,
                            help: [fact(t("facts.type"), t(`gameAdmin.sourceKinds.${option.kind}`, { defaultValue: option.kind })),
                                fact(t("game.size"), option.sizeBytes ? formatSize(option.sizeBytes) : ""),
                            option.unavailable ? t("gameAdmin.sourceUnavailable") : option.pinned ? t("gameAdmin.sourcePinned") : index === 0 ? t("gameAdmin.sourceBest") : ""],
                        }))} />
                    </Rows>
                </Section>
            )}
            <PlaySection console={console} game={game} here={false} lent />
            <LibrarySection consoleId={consoleId} source={source} from={from} game={game} reload={reload}
                refused={console?.store ? t("gameAdmin.storeDownloadHelp") : game.installedOnly ? t("gameAdmin.installedOnlyDownloadHelp") : null}
                command={{ route: "server", server: source.id, body: { consoleId, reference: peerReference(game.reference), title: game.title,
                    ...(sources.length > 1 && chosen ? { source: chosen } : {}) } }}>
                <NavRow id="gm-copy-sheet" label={t("gameAdmin.copySheet")}
                    help={game.here ? t("gameAdmin.copySheetHere") : failure !== null ? sheetRefusalOf(failure, from, t) : t("gameAdmin.copySheetHelp", { source: from })}
                    pending={copying} disabled={Boolean(game.here) || failure !== null || metadata === undefined} opens="confirm" onOpen={askSheet} />
            </LibrarySection>
            <MoreSection saves={{ reason: t("gameAdmin.playNotHere") }} />
        </>
    );
}

// UN JEU D'UNE RESSOURCE EXTERNE (`#808`) : d'où il vient, sa taille, s'il est déjà ici ; « Télécharger dans la
// bibliothèque », par la file des jeux (la commande `download`, route `resource`), comme le jeu d'un ami. Pas de fiche à
// copier : une ressource n'en a pas — la bibliothèque fera la sienne.
function ResourceGame({ consoleId, source, from, game, reload }) {
    const { t } = useTranslation();
    const { consoles } = useData();
    const console = (consoles || []).find((entry) => entry.id === consoleId);

    return (
        <>
            <Section title={t("details")} help={t("gameAdmin.sections.detailsHelp")} sense="info">
                <GameFacts facts={{ console: console?.name, here: game.here, origin: from, sizeBytes: game.sizeBytes }} metadata={null} />
            </Section>
            <PlaySection console={console} game={game} here={false} />
            <LibrarySection consoleId={consoleId} source={source} from={from} game={game} reload={reload}
                command={{ route: "resource", resource: source.id, body: { consoleId, reference: game.reference, title: game.title } }} />
        </>
    );
}

// /…/games/<source>/game?ref= : UN JEU — d'ici (LocalGame), d'un serveur jumelé (PeerGame), d'une ressource externe
// (ResourceGame).
export default function Game() {
    const { t } = useTranslation();
    const { consoleId, slug, source, game, failure, reload } = useAddressedGame();
    const { name } = useSourceNames(slug);
    const title = useGameTitle(consoleId, source, game);
    const levels = useLevels(consoleId, slug);

    return (
        <SettingsPage title={title || (game === undefined ? "…" : name)} parent={sourcePath(consoleId, slug)} levels={levels} guides={[["consoles"], ["library", "keep-favorites"]]}>
            {game === undefined ? <Section title={t("details")} help={t("gameAdmin.sections.detailsHelp")} sense="info"><Loading /></Section>
                : game === null ? failure ? <Section><Note>{refusalOf(failure, t)}</Note></Section> : <NotFound />
                    : source.kind === "server" ? <PeerGame consoleId={consoleId} source={source} from={name} game={game} reload={reload} />
                        : source.kind === "resource" ? <ResourceGame consoleId={consoleId} source={source} from={name} game={game} reload={reload} />
                            : <LocalGame consoleId={consoleId} slug={slug} source={source} game={game} />}
        </SettingsPage>
    );
}
