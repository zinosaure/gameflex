import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { fetchRequired } from "../../libs/api.js";
import { useAuth, useData } from "../../libs/data.jsx";
import { focusElement, useScreenInput } from "../../libs/input.js";
import { currentPath } from "../../libs/server-route.js";
import { firstCommand } from "../../settings/SettingsPage.jsx";
import { Page } from "../../shell/Page.jsx";

// UN ONGLET DONT AUCUNE CONSOLE N'A DE JEU, CHEZ LE SERVEUR PRINCIPAL (chantier 111, `#1038` ; le porteur, 2026-12-28 : « tout me convient ») :
// ce que voit d'abord qui vient d'installer GameFlex. « Aucune console avec des jeux » ne disait ni où mettre un jeu, ni
// qu'il faut un émulateur. À un administrateur, les trois étapes, chacune menant à sa page ; à un membre, à qui le
// demander. Le jeu posé, l'écran devient celui de sa console, de lui-même (libs/data.jsx, `gamesChanged`).
//
// `method` : la famille de l'onglet, celle de sa liste dans les Réglages avancés (`/admin/retrogaming`, `/admin/streamex`).
const FAMILIES = ["retrogaming", "streamex"];

export default function Start({ method, tab }) {
    const { t } = useTranslation();
    const { isAdmin } = useAuth();
    const box = useRef(null);

    useScreenInput({ back: () => {} });
    useEffect(() => {
        focusElement(firstCommand(box.current), true, true);
    }, []);

    return (
        <Page home band={{ tone: "green", icon: "bi-controller", name: t(`tab.${tab}`) }} title={t(isAdmin ? "start.title" : "start.none")} lead={t(isAdmin ? "start.help" : "start.askAdmin")}
            tab={tab} boxRef={box}>
            {isAdmin && <FirstSteps method={method} />}
        </Page>
    );
}

function FirstSteps({ method }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { capabilities, consoles, libraryCountOf } = useData();
    const [installed, setInstalled] = useState(false);
    // Des jeux dans l'autre famille : l'étape « Jouer » y mène.
    const elsewhere = consoles.find((entry) => FAMILIES.includes(entry.method) && entry.method !== method && libraryCountOf(entry.id) > 0)?.method || null;
    // B et le bouton retour de la page ramènent ici, pas à la liste des Réglages (SettingsPage.jsx).
    const open = (path) => navigate(path, { state: { back: true, fromScreen: currentPath() } });

    // L'étape de l'émulateur est faite dès qu'une console de la famille a le sien.
    useEffect(() => {
        let cancelled = false;
        const ids = new Set(consoles.filter((entry) => entry.method === method).map((entry) => entry.id));
        fetchRequired("cores").then((answer) => !cancelled && setInstalled(answer.ok
            && (answer.data?.consoles || []).some((entry) => ids.has(entry.consoleId) && (entry.items || []).some((item) => item.installed))));

        return () => {
            cancelled = true;
        };
    }, [consoles, method]);

    return (
        <Section title={t("start.title")} help={t("start.help")} sense="play">
            <Rows>
                <NavRow id="st-emulator" label={t("start.emulator")} help={t(method === "streamex" ? "start.emulatorHelpRecent" : "start.emulatorHelp")}
                    checked={installed} onOpen={() => open(`/admin/${method}`)} />
                <NavRow id="st-game" label={t("start.game")} help={t(capabilities?.edition === "OS" ? "start.gameHelpOS" : "start.gameHelp")}
                    onOpen={() => open("/admin/add-game")} />
                <NavRow id="st-play" label={t("start.play")} help={t("start.playHelp")}
                    value={elsewhere && t("start.gamesIn", { tab: t(`tab.${elsewhere}`) })} disabled={!elsewhere} onOpen={() => navigate(`/${elsewhere}`)} />
            </Rows>
        </Section>
    );
}
