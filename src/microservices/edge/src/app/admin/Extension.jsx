// LES RESSOURCES : LES DISQUES INTERNES SEULEMENT (le porteur, 2026-11-14 : « on gère que les ressources internes,
// c'est-à-dire les disques ») — InternalDisks.jsx de la webapp. Une page, /admin/extension (`?disksPage=`), la liste
// feuilletée (Listing ; « Rajouter des pagination pour les listes asynchrone ») : les disques déclarés au compose
// (`/mnt/<nom>`) ; un disque s'ouvre sur place (BandRow ; le porteur, 2026-12-29) : ses jeux par console
// (/admin/extension/disks/<nom>), le relire.
//
// LES RESSOURCES EXTERNES (Samba, WebDAV, kDrive, FTP, SFTP) REVIENNENT ICI (le porteur, 2026-11-20 : gameflex-federation
// s'intègre à GameFlex, « Un serveur Gameflex peut faire office de serveur fédéré seul », `#808`) : leur liste, « Ajouter
// une ressource externe » dans « Plus », la page de leurs genres, puis le formulaire d'un genre — les pages de
// gameflex-federation, branchées sur le kernel (resources_api.go) : leurs sections s'ajoutent à ce que ce serveur prête à
// ses amis, derrière la bibliothèque et les disques. Une ressource s'ouvre sur place aussi : son état, ses jeux, la relire, la
// modifier, la retirer.

import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { BandRow } from "../bricks/BandRow.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Listing, matching } from "../bricks/Listing.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { listDisks, readToken, removeResource, rescanDisk, rescanResource } from "../libs/api.js";
import { totalGames } from "../libs/consoles.js";
import { useData } from "../libs/data.jsx";
import { counted, dateTime, fact, spaceText } from "../libs/format.js";
import { kernelReachable, kernelTarget, useKernelChannel, useKernelTopic } from "../libs/kernel-channel.js";
import { toast } from "../shell/Toasts.jsx";
import SettingsPage, { useOpenRow, useQueryState, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { hostGuide } from "../libs/capabilities.js";

// LES DISQUES INTERNES : une ligne par disque, son nombre de jeux et sa place ; ouverte, ses jeux par console, et le relire — grisés avec sa
// raison quand le disque est absent.
export function Disks() {
    const { t } = useTranslation();
    const [read, update] = useQueryState();
    const { row, shows, turn } = useOpenRow();
    const [disks, reload] = useDisks();
    const { consoles } = useData();
    const matches = matching(read("q"));
    const text = useDiskText();

    return (
        <Section title={t("resources.internalTitle")} help={text("intro")} sense="modify">
            <Listing items={(disks || []).filter((disk) => matches(disk.name))} loading={disks === null} empty={text("empty")}
                search={read("q")} onSearch={(q) => update({ q, page: null, open: null })} placeholder={t("resources.searchDisk")} searchKey="dk-search"
                page={read("page")} onPage={turn} opened={(disk) => shows(disk.name)}
                render={(disk) => (
                    <BandRow key={disk.name} id={`dk-${disk.name}`} label={disk.name}
                        help={disk.present ? [counted(t, "games", totalGames(consoles, disk.consoles)), fact(t("setup.space"), spaceText(t, disk))] : text("absent")} {...row(disk.name)}>
                        <DiskLinks disk={disk} onRescanned={reload} />
                    </BandRow>
                )} />
        </Section>
    );
}

function DiskLinks({ disk, onRescanned }) {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const text = useDiskText();
    const [pending, setPending] = useState(false);
    const absent = disk.present ? null : text("absent");

    const rescan = async () => {
        setPending(true);
        const answer = await rescanDisk(disk.name);
        setPending(false);
        toast(answer.ok ? t("resources.disks.rescanned", { name: disk.name }) : answer.errorMessage || t("resources.disks.rescanFailed"), answer.ok ? "success" : "danger");

        if (answer.ok) {
            onRescanned();
        }
    };

    return (
        <>
            <NavRow id="dk-rescan" label={t("resources.disks.rescan")} help={absent || t("resources.disks.rescanHelp")} disabled={!disk.present} pending={pending} opens="action"
                icon="bi-arrow-clockwise" onOpen={rescan} />
            <NavRow id="dk-games" label={t("resources.disks.contentsTitle")} help={absent || t("resources.disks.contentsHelp")} disabled={!disk.present}
                onOpen={() => open(`/admin/extension/disks/${encodeURIComponent(disk.name)}`, "dk-games", { disk })} />
        </>
    );
}

// LE SUJET `resources` DU CENTRE DE MESSAGES : la liste des ressources externes et l'état de leur parcours, repoussée à
// chaque changement (jamais relue à intervalle) ; undefined le temps qu'elle arrive.
export function useExternalResources() {
    const token = readToken();
    const channel = useKernelChannel(kernelReachable(token) ? kernelTarget(null, token) : null);
    const [list, setList] = useState(undefined);

    useKernelTopic(channel, "resources", null, (data) => setList(Array.isArray(data) ? data : []));

    return list;
}

// Une date du serveur, sans l'instant zéro de Go (« 0001-01-01 ») : une valeur jamais posée.
export const when = (value, language) => (value && !value.startsWith("0001") ? dateTime(value, language, "") : "");

// L'état d'une ressource en une phrase : en cours de lecture, injoignable, pas encore lue, ou ses jeux.
export const stateText = (t, language, state) => {
    if (state?.scanning) {
        return t("fedService.connections.scanning");
    }
    if (state?.error) {
        return t("fedService.connections.failed", { error: state.error });
    }
    if (!state?.scannedAt || state.scannedAt.startsWith("0001")) {
        return t("fedService.connections.never");
    }
    if (state.empty) {
        return noLibraryText(t, state);
    }

    return [fact(t("facts.games"), counted(t, "games", state.games)), fact(t("fedService.connections.lastScan"), when(state.scannedAt, language))];
};

// LUE, MAIS VIDE (le porteur, 2026-11-23 : un kDrive rangé sous /gameflex/roms, « Dossier » laissé vide, « je ne trouve
// aucun jeu ») : aucun dossier de bibliothèque là où elle commence ; le serveur nomme ceux, un niveau plus bas, qui en
// ont un — ce que « Dossier » devrait dire.
export const noLibraryText = (t, state) => (state.suggest?.length
    ? t("resources.external.noLibrarySuggest", { folders: state.suggest.join(", ") })
    : t("resources.external.noLibrary"));

// LE STATUT D'UNE RESSOURCE, DANS SA COULEUR, ET SA RAISON (le porteur, 2026-11-23 : « une ligne "Status" pour voir le statut de
// la Resources comme badge : online, offline, unreachable, etc ... Et en deuxième ligne : la raison ») — d'après son
// dernier parcours et le genre de son erreur, que le serveur range (`state.problem`). Une raison seulement quand il y a
// quelque chose à dire (une erreur, une bibliothèque introuvable) : le nombre de jeux et la date ont leurs lignes.
const STATUS_TONE = { online: "success", scanning: "info", never: "secondary", empty: "warning", folder: "warning", offline: "danger", refused: "danger", error: "danger" };
const statusOfResource = (t, state) => {
    if (state.scanning) {
        return { key: "scanning", reason: null };
    }
    if (!state.scannedAt || state.scannedAt.startsWith("0001")) {
        return { key: "never", reason: null };
    }
    if (state.error) {
        return { key: STATUS_TONE[state.problem] ? state.problem : "error", reason: state.error };
    }
    if (state.empty) {
        return { key: "empty", reason: noLibraryText(t, state) };
    }

    return { key: "online", reason: null };
};

// Les consoles où une ressource a des jeux, et combien, par le nom de la console.
const consolesOfResource = (resource, consoles) => Object.entries(resource.consoles || {}).filter(([, count]) => count > 0)
    .map(([id, count]) => ({ id, count, name: (consoles || []).find((entry) => entry.id === id)?.name || id }))
    .sort((left, right) => left.name.localeCompare(right.name));
// La page des jeux d'une console qui vient de cette ressource (Réglages › Consoles › la console › Jeux).
export const resourceGamesPath = (consoleId, resource) => `/admin/consoles/${encodeURIComponent(consoleId)}/games/resource-${resource.id}`;

// LES RESSOURCES EXTERNES : une ligne par connexion, son genre et son état ; ouverte (BandRow), son adresse, son statut et sa dernière lecture,
// ses jeux, la relire, la modifier, la retirer.
export function ExternalResources() {
    const { t, i18n } = useTranslation();
    const [read, update] = useQueryState();
    const { row, shows, turn, close } = useOpenRow();
    const list = useExternalResources();
    const matches = matching(read("q"));

    return (
        <Section title={t("resources.external.title")} help={t("resources.external.intro")} sense="modify">
            <Listing items={(list || []).filter((resource) => matches(resource.name, t(`fedService.kinds.${resource.kind}.label`)))}
                loading={list === undefined} empty={t("resources.external.empty")} search={read("q")} onSearch={(q) => update({ q, page: null, open: null })}
                placeholder={t("resources.searchExternal")} searchKey="rx-search" page={read("page")} onPage={turn} opened={(resource) => shows(resource.id)}
                render={(resource) => (
                    <BandRow key={resource.id} id={`rx-${resource.id}`}
                        label={resource.name} help={[t(`fedService.kinds.${resource.kind}.label`), [].concat(stateText(t, i18n.language, resource.state))[0]]} {...row(resource.id)}>
                        <ExternalLinks resource={resource} onRemoved={close} />
                    </BandRow>
                )} />
        </Section>
    );
}

// « JEUX » MÈNE À SES JEUX (le porteur, 2026-11-23) : la page des jeux de la console quand il n'y en a qu'une, la liste de ses consoles
// sinon. SES SAUVEGARDES (le porteur, 2026-11-25 : « il faut rajouter en deuxième dans contents le lien vers les "saves". Tu peux le mettre
// en grisé pour le moment ») : pas encore lues d'une ressource, NYI. La modifier est une page à part (le porteur, 2026-11-23).
function ExternalLinks({ resource, onRemoved }) {
    const { t, i18n } = useTranslation();
    const { consoles } = useData();
    const { open } = useSettingsNavigation();
    const own = `/admin/extension/external/${resource.id}`;
    const state = resource.state || {};
    const status = statusOfResource(t, state);
    const withGames = consolesOfResource(resource, consoles);
    const total = withGames.reduce((sum, entry) => sum + entry.count, 0);

    const rescan = async () => {
        const answer = await rescanResource(resource.id);

        if (!answer.ok) {
            toast(answer.errorMessage || t("fedService.failed"), "danger");
        }
    };
    const remove = async () => {
        const answer = await removeResource(resource.id);

        toast(answer.ok ? t("fedService.connections.removed") : answer.errorMessage || t("fedService.failed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            onRemoved();
        }
    };

    return (
        <>
            <InfoRow label={t(`fedService.kinds.${resource.kind}.address`)} value={resource.address} />
            <InfoRow label={t("fedService.fields.folder")} value={resource.folder} />
            <InfoRow label={t("resources.external.statusTitle")} value={t(`resources.external.status.${status.key}`)} state={STATUS_TONE[status.key]} help={status.reason} />
            <InfoRow label={t("fedService.connections.lastScan")} value={when(state.scannedAt, i18n.language)} />
            <NavRow id="rx-rescan" label={t("fedService.connections.rescan")} help={t("fedService.connections.rescanHelp")} pending={Boolean(state.scanning)} opens="action"
                icon="bi-arrow-clockwise" onOpen={rescan} />
            <NavRow id="rx-games" label={t("consoles.games")} disabled={!total}
                help={[counted(t, "games", total), withGames.length > 1 ? counted(t, "consoles", withGames.length) : withGames[0]?.name].filter(Boolean)}
                onOpen={() => open(withGames.length === 1 ? resourceGamesPath(withGames[0].id, resource) : `${own}/games`, "rx-games")} />
            <NavRow id="rx-saves" label={t("catalog.saves.label")} help={t("resources.external.savesNotYet")} disabled />
            <NavRow id="rx-edit" label={t("resources.external.edit")} help={t("resources.external.editHelp")} onOpen={() => open(`${own}/edit`, "rx-edit")} />
            <DangerRow id="rx-remove" label={t("fedService.connections.remove")} help={t("fedService.connections.removeHelp")}
                question={t("fedService.connections.removeQuestion", { name: resource.name })} onConfirm={remove} />
        </>
    );
}

// LE GUIDE DES RESSOURCES EXTERNES, au bas des pages d'ajout et de modification (le porteur, 2026-11-23 : « Dans la
// page Edit the connection il faut rajouter les guides ») : *Games on a network share* du guide du stockage — ajouter,
// lire, télécharger ses jeux. Le « Bon à savoir » qui l'accompagnait annonçait pour plus tard ce qui est fait (le
// téléchargement) : retiré le même jour (« Supprime-le pour le moment »).
export const EXTERNAL_GUIDES = [["storage", "games-on-a-network-share"]];

// Route : /admin/extension — les disques et les ressources externes.
// La liste des disques, puis le guide : comment un disque s'ajoute — au compose d'un serveur, ou sur le téléphone.
// LES DISQUES DE CE SERVEUR, ET DE QUOI LES RELIRE : lus une fois par page (leur listing, leur nombre sur l'index) ; `null` le temps de la lecture.
// Branché ou non, relu à chaque lecture (chantier 88), comme sur le téléphone. Sous l'administration à distance, ceux du
// serveur administré.
export function useDisks() {
    const { t } = useTranslation();
    const [disks, setDisks] = useState(null);
    const load = useCallback(() => listDisks().then((answer) => {
        if (!answer.ok) {
            toast(answer.errorMessage || t("resources.disks.loadFailed"), "danger");
        }
        setDisks(answer.ok ? answer.data || [] : []);
    }), [t]);

    useEffect(() => {
        load();
    }, [load]);

    return [disks, load];
}

// UN SEUL LISTING PAR ROUTE (le porteur, 2026-11-25 : « mettre en liens pour ensuite aller sur la route des listings. Ça
// évitera d'avoir 2 listings sur une seule page ») : les disques (extension/Disks.jsx) et les ressources externes
// (extension/External.jsx), une ligne chacun, leur nombre en pastille.
// LES TEXTES DES DISQUES, ceux d'un serveur ou ceux d'un téléphone (`internalDisks: "device"`) : une fois, pour la liste et
// la page d'un disque.
export function useDiskText() {
    const { t } = useTranslation();
    const { capabilities } = useData();
    const device = capabilities.internalDisks === "device";

    return (key, values) => t(`resources.disks.${key}${device ? "Device" : ""}`, values);
}

export default function Resources() {
    const { t } = useTranslation();
    const diskText = useDiskText();
    const { open } = useSettingsNavigation();
    const [disks] = useDisks();
    const external = useExternalResources();

    return (
        <SettingsPage title={t("settings.items.resources.label")} guides={[hostGuide("disks", ["storage", "more-disks-of-games"])]}>
            <Section title={t("resources.storageTitle")} help={t("resources.storageHelp")} sense="modify">
                <Rows>
                    <NavRow id="rs-disks" label={t("resources.internalTitle")} value={disks ? counted(t, "disks", disks.length) : null}
                        help={diskText("intro")} onOpen={() => open("/admin/extension/disks", "rs-disks")} />
                    <NavRow id="rs-external" label={t("resources.external.title")} value={external ? counted(t, "resources", external.length) : null}
                        help={t("resources.external.intro")} onOpen={() => open("/admin/extension/external", "rs-external")} />
                </Rows>
            </Section>
        </SettingsPage>
    );
}
