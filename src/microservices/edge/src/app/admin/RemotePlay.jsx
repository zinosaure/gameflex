// REMOTE PLAY (administration, « Le serveur ») — la page Remote Play de la webapp (RemotePlay.jsx), portée dans les
// Réglages en direction C (le porteur, 2026-11-13 : « Pour Remote Play tu peux prendre l'exemple dans webapp. C'est
// déjà fait mais ce n'était pas dans le settings auparavant. ») : les mêmes étapes, les mêmes champs, les mêmes appels.
//
//   /admin/remote-play         les consoles enregistrées sur CE serveur (DeviceList), une ligne chacune, qui s'ouvre sur place (`?open=`) :
//                                 son adresse, son image de fond, la dissocier ;
//   /admin/remote-play/new     en enregistrer une (RegisterPanel) — le seul endroit d'où l'on enregistre une
//                                 console : l'écran Remote Play ne montre que les consoles enregistrées (chantier 53, P12) ;
//   /admin/remote-play/<id>/background   son image de fond : la remplacer par une recherche, la remettre par défaut.
//
// SEULEMENT LES CONSOLES D'ICI : celles d'un serveur fédéré s'appairent et se règlent chez lui ; le sélecteur de
// source de la webapp (ici / un pair) n'a donc rien à choisir dans un coin d'administration. Jouer une console reste
// l'affaire de l'écran Remote Play (se connecter, l'allumer) ; ni « Jouer » ni « Regarder » ici.
//
// LA LIGNE D'UNE CONSOLE N'A NI LE FLUX NI LE RÉVEIL (le porteur, 2026-11-14 : « Supprime la section "stream settings"
// et "more" (on n'est pas supposé allumer la console depuis l'admin). Et remplace le texte "Delete this console" par
// "unlink this console" dans la section danger. ») :
//   - le réveil reste là où un joueur lance sa partie : l'écran Remote Play (Platforms.jsx, Allumer) ;
//   - LE FLUX N'EST PAS UNE AFFAIRE D'ADMINISTRATION : chaque utilisateur le choisit dans l'engrenage de la console, sur
//     l'écran Remote Play (Platforms.jsx), il est retenu dans son navigateur et part avec sa connexion (le porteur,
//     2026-11-16 : « C'est l'utilisateur qui choisit »). Le réglage au serveur, sur la ligne de la console, « pour tout
//     le monde », est supprimé avec sa route (`/playstation/device-settings/{id}`) et sa colonne (`config_json`).
//
// L'IMAGE DE FOND (le porteur, 2026-11-14, chantier 53, P12 : « celui-ci affiche un background qu'on choisit dans
// settings / remote play / la console. Ce serait le même mécanisme que pour les autres consoles sauf que là on choisit
// une seule grande image. ») : le premier emplacement du fond de sa console (`rp-ps5`…), rangé et servi comme ceux des
// autres consoles (metadata/console_backgrounds.go), cherché chez les fournisseurs de métadonnées
// (admin/consoles/ImageSearch.jsx) ; la « Danger » le remet par défaut. Il vaut pour toutes les consoles de ce type sur
// ce serveur : le fond est rangé par console, pas par appareil, et la page le dit.
//
// L'ÉTAT DES CONSOLES EN DIRECT, comme la webapp : la liste lue une fois (`my-devices`, qui sonde chaque console),
// puis le canal d'état du service (use-device-status.js, pas de sondage) là où l'hôte ouvre des sessions — c'est lui
// qui fait passer une console de « Veille » à « En ligne » quand on l'allume.
//
// LES LISTES LUES EN ASYNCHRONE se feuillettent (Listing ; le porteur, 2026-11-14 : « Rajouter des pagination pour les
// listes asynchrone ») : les consoles d'ici (leur page dans l'adresse, `?page=`), celles que la recherche sur le réseau
// a trouvées — et, le temps de leur lecture ou de la recherche, des lignes fantômes.

import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { BandRow } from "../bricks/BandRow.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Listing, useListSearch } from "../bricks/Listing.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Note } from "../bricks/Note.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { Thumb } from "../bricks/Thumb.jsx";
import { useDeviceStatus } from "../engine/stream/remoteplay/hooks/use-device-status.js";
import { deleteDevice, listConsoleBackgrounds, listDevices } from "../libs/api.js";
import { can, useData } from "../libs/data.jsx";
import { fact } from "../libs/format.js";
import { consoleBackgroundPath, forgetConsoleBackgrounds, useImage } from "../libs/images.js";
import { focusElement } from "../libs/input.js";
import { forgetBand } from "../screens/library/ConsoleVisual.jsx";
import { toast } from "../shell/Toasts.jsx";
import SettingsPage, { useOpenRow, useQueryState, useSettingsNavigation } from "../settings/SettingsPage.jsx";

export const ROOT = "/admin/remote-play";

// Seule la PlayStation a une implémentation (le service `/api/v1/playstation`) : ses deux types, ceux que le service
// sait appairer.
export const HOST_TYPES = ["PS4", "PS5"];

// Le site qui donne l'identifiant de compte PSN (Base64) qu'attend l'appairage (RemotePlay.jsx, décidé le 2026-10-10).
export const PSN_ACCOUNT_ID_URL = "https://psn.flipscreen.games/";

export const deviceName = (device) => device.hostName || device.hostId;

// LA LUMIÈRE NE TOMBE PAS : un bouton grisé le temps d'un appel la perd (la recherche, Enregistrer) ; elle
// revient au premier de ces contrôles qui l'accepte, si rien d'autre ne l'a prise entre-temps.
export const restoreLight = (...keys) => requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) {
        return;
    }
    focusElement(keys.map((key) => document.querySelector(`[data-key^="${CSS.escape(key)}"]`)).find((element) => element && !element.disabled));
});

// L'état d'une console, dit. Une partie en cours (la ligne le dit, le pool des parties le
// confirme) l'emporte sur « En ligne » : quelqu'un y joue.
export function useStatus(device) {
    const { t } = useTranslation();
    const { sessions } = useData();
    const busy = Boolean(device?.hasActiveSession) && sessions.some((session) => session.id === device.id);

    if (!device) {
        return { busy: false, label: "" };
    }

    if (busy) {
        return { busy, label: t("remoteplay.device.sessionActive") };
    }

    return { busy, label: t(`remoteplay.status.${device.status}`, { defaultValue: device.status || "" }) };
}

// LES CONSOLES D'ICI, ET DE QUOI EN RETIRER UNE : `[liste, retirer(id)]` — `null` le temps de la lecture, `false` si elle a échoué, puis la
// liste, tenue à jour par le canal d'état du service.
export function useDevices() {
    const { t } = useTranslation();
    const { capabilities } = useData();
    const [devices, setDevices] = useState(null);
    const onDevices = useCallback((updated) => setDevices(updated || []), []);

    useEffect(() => {
        let cancelled = false;
        listDevices().then((answer) => {
            if (cancelled) {
                return;
            }

            if (answer.ok) {
                setDevices(answer.data || []);
            } else {
                setDevices((current) => current || false);
                toast(answer.errorMessage || t("remoteplay.loadFailed"), "danger");
            }
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useDeviceStatus({ onDevicesUpdate: onDevices, onStatusUpdate: onDevices, enabled: can(capabilities, "spawnsSessions") });

    return [devices, (id) => setDevices((current) => (current || []).filter((device) => device.id !== id))];
}

// UNE CONSOLE DE LA LISTE : son nom, son modèle et son état ; ouverte (BandRow ; le porteur, 2026-12-29), son adresse, son image de fond,
// et la dissocier — l'appairage oublié, il faudra la réenregistrer pour s'y connecter. Ni le flux ni le réveil.
function DeviceRow({ device, onUnlinked, ...row }) {
    const { t } = useTranslation();
    const status = useStatus(device);

    return (
        <BandRow id={`rp-${device.id}`} label={deviceName(device)} help={[fact(t("remoteplay.device.type"), device.hostType), fact(t("remoteplay.device.status"), status.label)]} {...row}>
            <DeviceLinks device={device} onUnlinked={onUnlinked} />
        </BandRow>
    );
}

function DeviceLinks({ device, onUnlinked }) {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const { refreshDevices } = useData();
    const background = useRemoteBackground(device);

    const unlink = async () => {
        try {
            const result = await deleteDevice(device.id);

            toast(result.ok ? t("rp.unlinked", { name: deviceName(device) }) : result.errorMessage || t("rp.unlinkFailed"), result.ok ? "success" : "danger");
            if (result.ok) {
                refreshDevices();
                onUnlinked();
            }
        } catch (failure) {
            console.error("échec de la dissociation de l'appareil", failure);
            toast(t("rp.unlinkFailed"), "danger");
        }
    };

    return (
        <>
            <InfoRow label={t("remoteplay.device.ip")} value={device.ipAddress} />
            <NavRow id="rp-background" lead={<RemoteBackgroundImage consoleId={backgroundConsole(device)} name={background?.name} server={background?.server} width={256} thumb />}
                label={t("rp.background")} help={t("rp.backgroundHelp", { console: device.hostType })}
                onOpen={() => open(`${ROOT}/${encodeURIComponent(device.id)}/background`, "rp-background", { device })} />
            <DangerRow id="rp-unlink" label={t("rp.unlink")} question={t("rp.unlinkConfirm", { name: deviceName(device) })} confirmLabel={t("rp.unlinkAction")} onConfirm={unlink} />
        </>
    );
}

// Route : /admin/remote-play — les consoles PlayStation.
// Les consoles d'ici, puis « Plus » : en enregistrer une, la même ligne sous la liste et sous la liste vide (l'état
// vide n'a plus de bouton : son remède est une ligne).
export default function RemotePlay() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const [devices, drop] = useDevices();
    const [read] = useQueryState();
    const { row, shows, turn, close } = useOpenRow();
    const found = useListSearch(devices || [], (device) => [deviceName(device), device.hostType, device.ipAddress, device.id].join(" "));

    return (
        <SettingsPage title={t("settings.items.remotePlay.label")}>
            {devices === false ? <Note>{t("remoteplay.loadFailed")}</Note> : (
                <>
                    <Section title={t("rp.devicesTitle")} help={t("rp.devicesHelp")} sense="modify">
                        <Listing items={found.found} loading={devices === null} found={t("consoles.found", { count: found.found.length })} empty={t("remoteplay.noDevicesFound")}
                            search={found.search} onSearch={(q) => { found.onSearch(q); turn(null); }} placeholder={t("rp.searchDevices")} searchKey="rp-search"
                            page={read("page")} onPage={turn} opened={(device) => shows(device.id)}
                            render={(device) => <DeviceRow key={device.id} device={device} {...row(device.id)} onUnlinked={() => {
                                close();
                                drop(device.id);
                            }} />} />
                    </Section>
                    <Section title={t("more")} help={t("rp.moreHelp")} sense="modify">
                        <Rows>
                            <NavRow id="rp-add" label={t("remoteplay.addDevice")} help={t("remoteplay.addDeviceDesc")} onOpen={() => open(`${ROOT}/new`, "rp-add")} />
                        </Rows>
                    </Section>
                </>
            )}
            <GuideSection guides={[["remotePlay"]]} />
        </SettingsPage>
    );
}

// LA CONSOLE DU REGISTRE QUI RANGE LE FOND D'UN APPAREIL : `rp-ps5` pour une PS5.
export const backgroundConsole = (device) => `rp-${String(device?.hostType || "").toLowerCase()}`;

// LE PREMIER EMPLACEMENT DU FOND D'UNE CONSOLE REMOTE PLAY : `{name, server, serverName}` — son nom (« 01.jpg », ""
// s'il est libre) et le serveur fédéré qui le prête quand cette console n'a aucune image ici (`#740`), avec son nom —,
// `undefined` tant qu'on ne sait pas, `null` si la lecture a échoué. `epoch` : le relire après un geste.
export function useRemoteBackground(device, epoch = 0) {
    const consoleId = backgroundConsole(device);
    const [background, setBackground] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        setBackground(undefined);
        listConsoleBackgrounds(consoleId).then((answer) => {
            if (!cancelled) {
                setBackground(answer.ok
                    ? { name: (answer.data?.slots || []).find((slot) => slot.slot === 1)?.name || "", server: answer.data?.server || null, serverName: answer.data?.serverName || "" }
                    : null);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [consoleId, epoch]);

    return background;
}

// L'image en grand (« L'image actuelle »), ou sa vignette en tête d'une ligne.
export function RemoteBackgroundImage({ consoleId, name, server = null, width = 1280, thumb = false }) {
    const image = useImage(name ? consoleBackgroundPath(consoleId, name, width, server) : null);

    if (thumb) {
        return <Thumb url={image?.url || null} fit="cover" />;
    }

    return <div className="ratio ratio-16x9 rounded-4 overflow-hidden bg-body-secondary">{image ? <img className="object-fit-cover" src={image.url} alt="" /> : <span></span>}</div>;
}

// Le fond changé : ses images, et celle de l'écran Remote Play, se relisent.
export const forgetRemoteBackground = (consoleId) => {
    forgetConsoleBackgrounds(consoleId);
    forgetBand(consoleId);
};
