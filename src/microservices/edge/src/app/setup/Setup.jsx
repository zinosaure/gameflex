// Route : /setup — L'ACCUEIL DE GAMEFLEX SUR UN APPAREIL, LE MÊME PARTOUT (chantier 110) : l'AppImage, GameFlex OS, l'application Android et GameFlex FE. EN SECTIONS
// (`#890` ; le porteur, 2026-12-08 : « dans l'accueil APK/AppImage/OS/FE, on va mettre des sections à la place des tuiles », puis « Tout devient en section avec
// lien/switches ») : GameFlex (l'ouvrir), GameFlex OS (le configurer d'un téléphone), Serveur, Manettes, Compte root, Stockage, Système, À propos.
//
// CHACUNE SE MONTRE D'APRÈS CE QUE L'APPAREIL SAIT FAIRE (l'état, Shared.jsx), jamais d'après son nom : les manettes et le réseau, où BlueZ et NetworkManager
// répondent (chantier 93) ; rien d'un serveur chez GameFlex FE, qui n'en a pas (`client`). LA MÊME PAGE DANS L'APPLICATION ANDROID APPAIRÉE à un GameFlex OS
// (chantier 105) : tout, sauf ce qui ne vaut que devant sa télé, et un retour vers l'accueil de l'application (`parent={null}`).
//
// UN JOUEUR DEVANT LA TÉLÉ N'Y TROUVE QUE CE QU'IL RÈGLE (`restricted`, `#975`, issue #164) : ouvrir GameFlex, les manettes, le réseau, redémarrer
// ou éteindre. Le serveur, root, le stockage, les téléphones et la mise à jour demandent un administrateur : la console les lui refuse aussi
// (cmd/desktop/pairing.go, adminOrPaired).
//
// LE QR DE L'APPAIRAGE N'EST PLUS ICI (le porteur, 2026-12-10 : « l'écran de la télé doit montrer que le QR code et
// surtout pas avec le bouton "copy" ») : quand rien n'est branché, la fenêtre de l'OS le dessine par-dessus toute page,
// celle-ci comprise (window/main.js) ; il reste dans Système › Téléphones appairés.
import React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ActionButton } from "../bricks/ActionButton.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Note } from "../bricks/Note.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { useConfirm } from "../bricks/use-confirm.jsx";
import { AT_MACHINE, call, openGameflex } from "./host.js";
import { deviceGuide, serverStatus, SetupPage, useSetup, useSystemEvents } from "./Shared.jsx";
import { spaceText } from "../libs/format.js";
import { RETURN_TO_APP } from "../screens/access/RootSetup.jsx";
import { toast } from "../shell/Toasts.jsx";
import { partOf } from "./updates.js";

export default function Setup() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { state, updates } = useSetup();
    const confirm = useConfirm();
    const running = Boolean(state.running);
    const [status, tone] = serverStatus(state);
    const accounts = state.accounts || {};
    const system = state.system || {};
    const disks = state.disks || [];
    const withServer = Boolean(state.client && state.fixed);
    const { offer, coming, installed } = updates.kinds.app;
    // CE QUI TIENT UN SERVEUR, et l'administre : ni GameFlex FE, ni un joueur devant la télé.
    const manages = !state.client && !state.restricted;
    // LES MANETTES BLUETOOTH CONNECTÉES (`#939`) : en direct (le flux de la console), à la télé comme depuis le téléphone.
    const [live] = useSystemEvents({ controllers: Boolean(system.bluetooth) });
    const controllers = live?.controllers ?? system.controllers;
    const phones = state.phones || [];
    // LE PREMIER LANCEMENT (le porteur, 2026-12-10 : « détecter s'il y a un compte déjà créé ou pas. Si c'est pas le cas
    // alors le lien pour ouvrir GameFlex devient "Créer l'administrateur et commencer à jouer" ») : GameFlex s'ouvre sur la
    // création de l'administrateur (screens/access/RootSetup.jsx) — seul le texte change. Des comptes qui ne répondent pas n'en disent rien.
    const firstLaunch = running && !state.client && !state.accountsDown && !(accounts.admins > 0);
    // GAMEFLEX, DEPUIS LE TÉLÉPHONE, POUR Y CRÉER L'ADMINISTRATEUR SEULEMENT (`#952` ; le porteur, 2026-12-10 : « sur MB du
    // coup, il faut seulement faire créer l'administrateur. Et ensuite si l'administrateur est déjà créé on ne mets rien.
    // Donc pas de possibilité d'ouvrir Gameflex OS sur téléphone ») : le serveur de cette machine à l'adresse par laquelle
    // le téléphone l'atteint, que l'application ouvre dans sa WebView (MainActivity) ; créé, l'administrateur ramène ici
    // (`RETURN_TO_APP`, RootSetup.jsx). L'administrateur existant, la section disparaît du téléphone.
    const gameflexUrl = AT_MACHINE ? state.localUrl : `${window.location.protocol}//${window.location.hostname}:${state.port}/?${RETURN_TO_APP}`;
    // ÉTEINDRE, REDÉMARRER LA MACHINE (logind) : après confirmation ; la console s'arrête avec elle.
    const power = (action) => confirm({ title: t(`setup.${action}`), message: t(`setup.${action}Confirm`), onConfirm: async () => {
        const answer = await call("/system/power", "POST", { action });

        if (!answer.ok) {
            toast(t("settings.actionFailed"), "danger");
        }
    } });

    return (
        <SetupPage title={AT_MACHINE ? null : state.hostname || t("setup.os")} parent={null} guides={[[deviceGuide(state)], ...(state.client ? [] : [["remoteAccess"]])]}>
            {/* GAMEFLEX : l'ouvrir ici (serveur arrêté, grisé) ; depuis le téléphone, seulement créer le premier administrateur. PLUS DE « REJOINDRE UN
                SERVEUR » (chantier 107, point 4 ; le porteur, 2026-12-25 : « Je ne pense pas que c'est utile de mettre rejoindre un serveur depuis setup. Car
                maintenant que fe et ex sont deux choses différentes ») : un autre serveur se joue depuis GameFlex, par un compte fédéré. */}
            {(AT_MACHINE || firstLaunch) && (
                <Section title={t("setup.gameflex")} help={t(AT_MACHINE ? "setup.gameflexHelp" : "setup.gameflexHelpPhone")} sense="play">
                    <ActionButton id="dc-open" label={t(!AT_MACHINE ? "setup.createAdmin" : firstLaunch ? "setup.openFirst" : "setup.openGameflex")}
                        note={t(firstLaunch ? "setup.openFirstHelp" : "setup.openHelp")} disabled={!running} onClick={() => openGameflex(gameflexUrl)} />
                </Section>
            )}
            {state.machines && (
                <Section title={t("setup.os")} help={t("setup.machinesHelp")} sense="modify">
                    <Rows>
                        <NavRow id="dc-machines" label={t("setup.machines")} value={state.machines.length ? t("setup.machinesCount", { count: state.machines.length }) : t("setup.machinesNone")}
                            onOpen={() => navigate("/machines")} />
                    </Rows>
                </Section>
            )}
            {/* LE SERVEUR : sa page, inviter à le rejoindre, son port, et celui du VPN intégré sous lui (`#898`). PLUS D'INTERRUPTEUR (`#938` ; le porteur,
                2026-12-10) : une page Serveur, ses détails, ses opérations, chacune confirmée (Server.jsx) — sur GameFlex OS, il ne s'arrête pas (« Tant que
                l'os est sur le réseau le serveur sera disponible », cmd/desktop/console.go). */}
            {manages && (
                <Section title={t("setup.server")} help={t(state.kiosk ? "setup.serverHelpOs" : "setup.serverHelp")} sense="modify">
                    <Rows>
                        <NavRow id="dc-server" label={t("setup.serverSwitch")} help={t("setup.serverSwitchHelp")}
                            value={t(status)} state={tone} onOpen={() => navigate("/server")} />
                        <NavRow id="dc-invite" label={t("setup.invite")} help={t("setup.inviteHelp")} disabled={!running} onOpen={() => navigate("/invite")} />
                        <NavRow id="dc-port" label={t("setup.port")} value={String(state.port)} onOpen={() => navigate("/port")} />
                        <NavRow id="dc-vpn-port" label={t("setup.vpnPort")} value={String(state.vpnPort)} onOpen={() => navigate("/vpn-port")} />
                    </Rows>
                </Section>
            )}
            {system.bluetooth && (
                <Section title={t("setup.controllers")} help={t("setup.controllersHelp")} sense="modify">
                    <Rows>
                        <NavRow id="dc-bluetooth" label={t("setup.bluetooth")}
                            value={controllers ? t("setup.btCount", { count: controllers }) : t("setup.btNone")}
                            onOpen={() => navigate("/bluetooth")} />
                    </Rows>
                </Section>
            )}
            {manages && (
                <>
                    <Section title={t("setup.rootAccount")} help={t("setup.rootAccountHelp")} sense="modify">
                        <Rows>
                            <NavRow id="dc-root" label={t("setup.rootPassword")}
                                value={!running ? t("setup.stopped") : state.accountsDown ? t("setup.accountsUnavailable")
                                    : [`@${accounts.root || "root"}`, t("setup.adminsCount", { count: accounts.admins || 0 })]}
                                disabled={!running || Boolean(state.accountsDown)} onOpen={() => navigate("/account")} />
                        </Rows>
                    </Section>
                    <Section title={t("setup.storage")} help={t("setup.storageHelp")} sense="modify">
                        <Rows>
                            <NavRow id="dc-location" label={t("setup.location")} value={[state.library, spaceText(t, state.space)].filter(Boolean)}
                                help={state.access === "denied" ? t("setup.filesDeniedRow") : null} onOpen={() => navigate("/location")} />
                            <NavRow id="dc-disks" label={t("setup.disks")}
                                value={disks.length ? t("setup.disksCount", { count: disks.length }) : t("setup.disksNone")} onOpen={() => navigate("/disks")} />
                        </Rows>
                    </Section>
                </>
            )}
            {(system.network || system.power || state.kiosk) && (
                <Section title={t("setup.system")} help={t("setup.systemHelp")} sense="modify">
                    <Rows>
                        {state.kiosk && !state.restricted && (
                            <NavRow id="dc-phone" label={t("setup.phones")} help={t("setup.phonesRowHelp")}
                                value={phones.length ? t("setup.phonesCount", { count: phones.length }) : t("setup.phonesNone")} onOpen={() => navigate("/phone")} />
                        )}
                        {system.network && (
                            <NavRow id="dc-network" label={t("setup.network")}
                                value={system.connected || t(system.wired ? "setup.cable" : "setup.networkNone")} onOpen={() => navigate("/network")} />
                        )}
                        {system.power && (
                            <>
                                <NavRow id="dc-reboot" label={t("setup.reboot")} help={t("setup.rebootHelp")} opens="confirm"
                                    onOpen={() => power("reboot")} />
                                <NavRow id="dc-poweroff" label={t("setup.poweroff")} help={t("setup.poweroffHelp")} opens="confirm"
                                    onOpen={() => power("poweroff")} />
                            </>
                        )}
                    </Rows>
                    {state.restricted && <Note>{t("setup.restricted")}</Note>}
                </Section>
            )}
            {/* GAMEFLEX FE DANS UN NAVIGATEUR est la page d'un serveur : elle se met à jour avec lui. */}
            <Section title={t("setup.about")} help={t(state.restricted ? "setup.aboutHelpPlayer" : "setup.aboutHelp")} sense="optional">
                <Rows>
                    <NavRow id="dc-update" label={t("setup.update")} notice={Boolean(offer || installed)}
                        value={coming ? t("setup.updateComing", { part: partOf(coming) }) : t(installed ? "setup.updateWaiting" : "setup.updateValue", { version: installed || state.version })}
                        help={withServer ? t("setup.updateWithServer") : null} disabled={Boolean(state.restricted) || withServer} onOpen={() => navigate("/update")} />
                    <NavRow id="dc-device" label={t("setup.device")} value={state.device} onOpen={() => navigate("/device")} />
                    {!state.client && <NavRow id="dc-how" label={t("setup.how")} help={t("setup.howHelp")} onOpen={() => navigate("/how")} />}
                </Rows>
            </Section>
        </SetupPage>
    );
}
