import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";

import { ActionButton } from "../../bricks/ActionButton.jsx";
import { DangerSection } from "../../bricks/DangerSection.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { SaveSection } from "../../bricks/SaveSection.jsx";
import { Section } from "../../bricks/Section.jsx";
import { fetchSteamAccount, fetchSteamPlace, saveSteamPlace, signOutOfSteam } from "../../libs/api.js";
import { useAuth, useData } from "../../libs/data.jsx";
import { playPath, useLaunch } from "../../libs/play.js";
import { LaunchOver } from "../../screens/play/Launch.jsx";
import { streamOf, streamSizesOf } from "../../screens/library/GameSettings.jsx";
import { PlaceChoice, PlaceSpace } from "../consoles/InstallsPlaces.jsx";
import SettingsPage, { useSettingsNavigation } from "../../settings/SettingsPage.jsx";
import { PC_GAMES, PC_STEAM } from "../Pc.jsx";
import { toast } from "../../shell/Toasts.jsx";

// STEAM (chantier 98 ; le porteur, 2026-12-06 : « Tu peux rajouter Steam dans Gameflex je vais rajouter mon compte »),
// dans PC (le porteur, 2026-12-06 : « retire Steam dans settings/contenus pour le rajouter dans PC […] on va devoir passer
// par le lien PC pour rejoindre Steam ») : le compte Steam du serveur. Pas de formulaire d'identifiant : on se connecte dans Steam même,
// au cours d'une partie sans jeu (le QR code de l'application Steam, ou l'identifiant et le code Steam Guard tapés dans
// Steam), et Steam garde la connexion dans son dossier. GameFlex ne voit jamais le mot de passe.
//   - le compte : son nom public, ou « Non connecté » (steam_api.go) ;
//   - « Se connecter » (« Ouvrir Steam » une fois connecté) : la partie sans jeu, Steam en Big Picture, comme un jeu
//     qu'on lance — son écran de lancement, puis sa page de jeu, qui ramène ici en partant. La première fois, elle passe
//     par la configuration de Steam (steam/Setup.jsx), qui demande son emplacement ;
//   - « Se déconnecter » (`#831`), une fois connecté : Steam oublie le compte (steam_api.go) ; refusé tant que Steam
//     est ouvert ;
//   - l'emplacement de Steam, une fois configuré (chantier 99 ; le porteur, 2026-12-06 : « on a la possibilité de changer
//     le pointage du disque par la suite sans devoir tout réinstaller ») : le changer ne déplace rien.
export const STEAM_SETUP = `${PC_STEAM}/setup`;

// OUVRIR STEAM : la partie sans jeu, son écran de lancement, puis sa page, qui ramène à `back` en partant.
export function useSteamOpener(back) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { consoles } = useData();
    const { user } = useAuth();
    const launcher = useLaunch();
    const steam = (consoles || []).find((entry) => entry.id === "steam") || null;
    const open = async () => {
        const result = await launcher.start({ console: steam, rom: { title: "", reference: "" }, settings: streamOf("steam", streamSizesOf(steam)), username: user?.username });

        if (result.ok) {
            launcher.close();
            navigate(playPath(result.sessionId, { play: true, launch: result.launchId }), { state: { back, game: result.game } });
        }
    };
    const screen = launcher.screen && (
        <LaunchOver game={launcher.screen.game} label={t("play.launching")} steps={launcher.screen.steps} failure={launcher.screen.failure}
            conflict={launcher.screen.conflict} onConflict={() => {
                const other = launcher.screen.conflict;
                launcher.close();
                navigate(playPath(other.id, { play: true }), { state: { back } });
            }} onInstall={launcher.install} onCancel={launcher.cancel} />
    );

    return { steam, open, screen };
}

export default function Steam() {
    const { t } = useTranslation();
    const location = useLocation();
    const { open: openPage } = useSettingsNavigation();
    const opener = useSteamOpener(`${location.pathname}${location.search}`);
    const [account, setAccount] = useState(undefined);
    const [configured, setConfigured] = useState(false);
    const [place, setPlace] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        fetchSteamAccount().then((answer) => {
            if (!cancelled) {
                setAccount(answer.ok ? answer.data?.account || "" : null);
                setConfigured(Boolean(answer.data?.configured));
            }
        });
        fetchSteamPlace().then((answer) => !cancelled && setPlace(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
    }, []);

    const accountValue = account === undefined ? t("settings.loading") : account === null ? t("settings.actionFailed") : account || t("steam.notConnected");
    const places = place?.places || [];

    return (
        <SettingsPage title={t("settings.items.steam.label")} parent={PC_GAMES}>
            {/* Le renseignement seul dans sa section, le geste dans « Plus » (le porteur, 2026-12-06 : « Pas de lien avec la
                section Info. Se connecter doit être dans une autre section ») — comme Membres › Sauvegardes. */}
            <Section title={t("steam.account")} help={t("steam.accountHelp")} sense="info">
                <Rows>
                    <InfoRow label={t("steam.accountName")} value={accountValue} state={account ? "success" : undefined} />
                </Rows>
            </Section>
            {configured && place && (
                <SaveSection id="steam-place" title={t("steam.place")} help={t("steam.placeHelp")} saved={{ disk: place.disk || "" }} success={t("steam.placeSaved")}
                    onSave={async (values) => {
                        const answer = await saveSteamPlace(values.disk);

                        if (answer.ok) {
                            setPlace(answer.data);
                            fetchSteamAccount().then((next) => next.ok && setAccount(next.data?.account || ""));
                        }

                        return answer;
                    }}>
                    {(values, set) => (
                        <>
                            <PlaceChoice id="steam-place-disk" places={places} value={values.disk} onChange={(disk) => set({ disk })} />
                            <PlaceSpace places={places} value={values.disk} />
                        </>
                    )}
                </SaveSection>
            )}
            <Section title={t("more")} help={t("steam.moreHelp")} sense="play">
                {configured ? (
                    <ActionButton id="st-open" label={t(account ? "steam.open" : "steam.signIn")} note={t(account ? "steam.openHelp" : "steam.signInHelp")} disabled={!opener.steam}
                        onClick={opener.open} />
                ) : (
                    <Rows><NavRow id="st-open" label={t(account ? "steam.open" : "steam.signIn")} help={t("steam.setupHelp")} disabled={!opener.steam}
                        onOpen={() => openPage(STEAM_SETUP, "st-open")} /></Rows>
                )}
            </Section>
            {account && (
                <DangerSection id="st-sign-out" opens="confirm" label={t("steam.signOut")} help={t("steam.signOutHelp")}
                    question={t("steam.signOutConfirm", { account })} onConfirm={async () => {
                        const answer = await signOutOfSteam();

                        if (answer.ok) {
                            setAccount(answer.data?.account || "");
                            toast(t("steam.signedOut"), "success");
                        } else {
                            toast(answer.errorMessage || t("settings.actionFailed"), "danger");
                        }
                    }} />
            )}
            {opener.screen}
        </SettingsPage>
    );
}
