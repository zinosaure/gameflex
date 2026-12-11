// Route : /desktop — L'ACCUEIL DE LA CONSOLE DU PC, comme celui de l'APK (ConsolePanel.java, HomePage). EN SECTIONS, PLUS
// DE TUILES NI DE BANNIÈRE (`#890` ; le porteur, 2026-12-08 : « dans l'accueil APK/AppImage/OS/FE, on va mettre des
// sections à la place des tuiles. Ce qui va faire comme sections: Gameflex (pour ouvrir le WebView), serveur, manettes
// (pas utile sur APK et Fe), root, stockage et à propos », puis « Tout devient en section avec lien/switches ») :
// GameFlex (l'ouvrir, en rejoindre un autre), Serveur (l'interrupteur, le redémarrer, inviter, le port), Manettes (les
// manettes Bluetooth), Compte root, Stockage, puis Système (le réseau, redémarrer ou éteindre la machine) et À propos.
// Manettes et Système n'ont que ce que la machine offre (D-Bus : BlueZ, NetworkManager, logind — GameFlex OS d'abord,
// chantier 93) ; sans rien, la section n'est pas là. Chaque section son sens et sa description (chantier 81). LA MÊME
// PAGE DANS L'APPLICATION ANDROID APPAIRÉE (chantier 105) : tout, sauf ce qui ne vaut que pour l'écran de la machine — et
// là-bas, un retour vers l'accueil de l'application (Shared.jsx, `parent={null}`).
//
// LE QR DE L'APPAIRAGE N'EST PLUS ICI (le porteur, 2026-12-10 : « l'écran de la télé doit montrer que le QR code et
// surtout pas avec le bouton "copy" ») : quand rien n'est branché, la fenêtre de l'OS le dessine par-dessus toute page,
// celle-ci comprise (window/main.js) ; il reste dans Système › Téléphones appairés.
import React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { AT_MACHINE, call, DesktopPage, useDesktopState, useSystemEvents } from "./Shared.jsx";
import { RETURN_TO_APP } from "../access/RootSetup.jsx";
import { toast } from "../../shell/Shell.jsx";

export default function Desktop() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { state } = useDesktopState();
    const confirm = useConfirm();
    const running = Boolean(state.running);
    const accounts = state.accounts || {};
    const system = state.system || {};
    // LES MANETTES BLUETOOTH CONNECTÉES (`#939`) : en direct (le flux de la console), à la télé comme depuis le téléphone.
    const [live] = useSystemEvents({ controllers: Boolean(system.bluetooth) });
    const controllers = live?.controllers ?? system.controllers;
    const phones = state.phones || [];
    // LE PREMIER LANCEMENT (le porteur, 2026-12-10 : « détecter s'il y a un compte déjà créé ou pas. Si c'est pas le cas
    // alors le lien pour ouvrir GameFlex devient "Créer l'administrateur et commencer à jouer" ») : GameFlex s'ouvre sur la
    // création de l'administrateur (screens/access/RootSetup.jsx) — seul le texte change.
    const firstLaunch = running && !(accounts.admins > 0);
    // GAMEFLEX, DEPUIS LE TÉLÉPHONE, POUR Y CRÉER L'ADMINISTRATEUR SEULEMENT (`#952` ; le porteur, 2026-12-10 : « sur MB du
    // coup, il faut seulement faire créer l'administrateur. Et ensuite si l'administrateur est déjà créé on ne mets rien.
    // Donc pas de possibilité d'ouvrir Gameflex OS sur téléphone ») : le serveur de cette machine à l'adresse par laquelle
    // le téléphone l'atteint, que l'application ouvre dans sa WebView (MainActivity) ; créé, l'administrateur ramène ici
    // (`RETURN_TO_APP`, RootSetup.jsx). L'administrateur existant, la section disparaît du téléphone.
    const gameflexUrl = AT_MACHINE ? state.localUrl : `${window.location.protocol}//${window.location.hostname}:${state.port}/?${RETURN_TO_APP}`;
    const showsGameflex = AT_MACHINE || firstLaunch;
    // ÉTEINDRE, REDÉMARRER LA MACHINE (logind) : après confirmation ; la console s'arrête avec elle.
    const power = (action) => confirm({ title: t(`desktop.${action}`), message: t(`desktop.${action}Confirm`), onConfirm: async () => {
        const answer = await call("/system/power", "POST", { action });

        if (!answer.ok) {
            toast(t("settings.actionFailed"), "danger");
        }
    } });

    return (
        <DesktopPage title={AT_MACHINE ? null : state.hostname || t("desktop.os")} parent={null} guides={[["install"], ["remoteAccess"]]}>
            {/* GAMEFLEX : l'ouvrir dans cette fenêtre (serveur arrêté, grisé), ou en rejoindre un autre — rejoindre, à la
                machine seule : le téléphone a les siens. Depuis le téléphone, seulement créer le premier administrateur. */}
            {showsGameflex && (
                <Section title={t("desktop.gameflex")} help={t(AT_MACHINE ? "desktop.gameflexHelp" : "desktop.gameflexHelpPhone")} sense="play">
                    <Rows>
                        <NavRow id="dc-open" icon={AT_MACHINE ? "bi-controller" : "bi-person-plus"}
                            label={t(!AT_MACHINE ? "desktop.createAdmin" : firstLaunch ? "desktop.openFirst" : "desktop.openGameflex")}
                            help={t(firstLaunch ? "desktop.openFirstHelp" : "desktop.openHelp")} opens="action" disabled={!running}
                            onOpen={() => { window.location.href = gameflexUrl; }} />
                        {AT_MACHINE && <NavRow id="dc-join" icon="bi-box-arrow-in-right" label={t("desktop.join")} help={t("desktop.joinHelp")} onOpen={() => navigate("/desktop/join")} />}
                    </Rows>
                </Section>
            )}
            {/* LE SERVEUR : sa page, inviter à le rejoindre, son port, et celui du VPN intégré sous lui (`#898`). PLUS
                D'INTERRUPTEUR (`#938` ; le porteur, 2026-12-10). PARTOUT COMME LE TÉLÉPHONE (« 2 comme le téléphone », puis
                pour GameFlex OS : « la section serveur n'est pas comme celle de l'APK, il faut que ça reste cohérent ») : une
                page Serveur, ses détails, ses opérations, chacune confirmée (Server.jsx) — sur GameFlex OS, il ne s'arrête
                pas (« Tant que l'os est sur le réseau le serveur sera disponible », console.go). */}
            <Section title={t("desktop.server")} help={t(state.kiosk ? "desktop.serverHelpOs" : "desktop.serverHelp")} sense="modify">
                <Rows>
                    <NavRow id="dc-server" icon="bi-power" label={t("desktop.serverSwitch")} help={t("desktop.serverSwitchHelp")}
                        value={t(running ? "desktop.serverStarted" : "desktop.serverOff")} valueTone={running ? "success" : "danger"}
                        onOpen={() => navigate("/desktop/server")} />
                    <NavRow id="dc-invite" icon="bi-qr-code" label={t("desktop.invite")} help={t("desktop.inviteHelp")} disabled={!running} onOpen={() => navigate("/desktop/invite")} />
                    {/* SES SERVEURS FÉDÉRÉS (chantier 106, `#956`) : les rejoindre et s'y authentifier, depuis le téléphone aussi. */}
                    <NavRow id="dc-federation" icon="bi-arrow-left-right" label={t("desktop.federation")} help={t("desktop.federationHelp")} disabled={!running}
                        onOpen={() => navigate("/desktop/federation")} />
                    <NavRow id="dc-port" icon="bi-ethernet" label={t("desktop.port")} value={String(state.port)} onOpen={() => navigate("/desktop/port")} />
                    <NavRow id="dc-vpn-port" icon="bi-shield-lock" label={t("desktop.vpnPort")} value={String(state.vpnPort)} onOpen={() => navigate("/desktop/vpn-port")} />
                </Rows>
            </Section>
            {system.bluetooth && (
                <Section title={t("desktop.controllers")} help={t("desktop.controllersHelp")} sense="modify">
                    <Rows>
                        <NavRow id="dc-bluetooth" icon="bi-controller" label={t("desktop.bluetooth")}
                            value={controllers ? t("desktop.btCount", { count: controllers }) : t("desktop.btNone")}
                            onOpen={() => navigate("/desktop/bluetooth")} />
                    </Rows>
                </Section>
            )}
            <Section title={t("desktop.rootAccount")} help={t("desktop.rootAccountHelp")} sense="modify">
                <Rows>
                    <NavRow id="dc-root" icon="bi-key" label={t("desktop.rootPassword")}
                        value={running ? [`@${accounts.root || "root"}`, t("desktop.adminsCount", { count: accounts.admins || 0 })] : t("desktop.stopped")}
                        disabled={!running} onOpen={() => navigate("/desktop/account")} />
                </Rows>
            </Section>
            <Section title={t("desktop.storage")} help={t("desktop.storageHelp")} sense="modify">
                <Rows>
                    <NavRow id="dc-location" icon="bi-folder2-open" label={t("desktop.location")} value={state.library} onOpen={() => navigate("/desktop/location")} />
                    <NavRow id="dc-disks" icon="bi-device-hdd" label={t("desktop.disks")}
                        value={(state.disks || []).length ? t("desktop.disksCount", { count: state.disks.length }) : t("desktop.disksNone")} onOpen={() => navigate("/desktop/disks")} />
                </Rows>
            </Section>
            {(system.network || system.power || state.kiosk) && (
                <Section title={t("desktop.system")} help={t("desktop.systemHelp")} sense="modify">
                    <Rows>
                        {state.kiosk && (
                            <NavRow id="dc-phone" icon="bi-phone" label={t("desktop.phones")} help={t("desktop.phonesRowHelp")}
                                value={phones.length ? t("desktop.phonesCount", { count: phones.length }) : t("desktop.phonesNone")} onOpen={() => navigate("/desktop/phone")} />
                        )}
                        {system.network && (
                            <NavRow id="dc-network" icon="bi-wifi" label={t("desktop.network")}
                                value={system.connected || t(system.wired ? "desktop.cable" : "desktop.networkNone")} onOpen={() => navigate("/desktop/network")} />
                        )}
                        {system.power && (
                            <>
                                <NavRow id="dc-reboot" icon="bi-arrow-counterclockwise" label={t("desktop.reboot")} help={t("desktop.rebootHelp")} opens="confirm"
                                    onOpen={() => power("reboot")} />
                                <NavRow id="dc-poweroff" icon="bi-power" label={t("desktop.poweroff")} help={t("desktop.poweroffHelp")} opens="confirm"
                                    onOpen={() => power("poweroff")} />
                            </>
                        )}
                    </Rows>
                </Section>
            )}
            <Section title={t("desktop.about")} help={t("desktop.aboutHelp")} sense="optional">
                <Rows>
                    <NavRow id="dc-update" icon="bi-cloud-arrow-down" label={t("desktop.update")} value={t("desktop.updateValue", { version: state.version })}
                        onOpen={() => navigate("/desktop/update")} />
                    <InfoRow icon="bi-pc-display" label={t("desktop.machine")} value={state.device} />
                    <InfoRow icon="bi-tag" label={t("desktop.version")} value={state.version} />
                </Rows>
            </Section>
        </DesktopPage>
    );
}
