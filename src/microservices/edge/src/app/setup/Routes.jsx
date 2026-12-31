import React from "react";
import { useTranslation } from "react-i18next";
import { Route, Routes } from "react-router-dom";
import { Loading } from "../bricks/Loading.jsx";
import { Note } from "../bricks/Note.jsx";
import { Section } from "../bricks/Section.jsx";
import { SetupPage, SetupState, useHostState } from "./Shared.jsx";
import { useUpdates } from "./updates.js";
import { UpdateSheet } from "./UpdateSheet.jsx";
import Setup from "./Setup.jsx";
import Port from "./Port.jsx";
import Server from "./Server.jsx";
import VpnPort from "./VpnPort.jsx";
import Location from "./Location.jsx";
import Account from "./Account.jsx";
import Invite from "./Invite.jsx";
import Phone from "./Phone.jsx";
import Machines from "./Machines.jsx";
import MachineCode from "./machines/Code.jsx";
import Disks from "./Disks.jsx";
import DiskAdd from "./disks/Add.jsx";
import Update from "./Update.jsx";
import Device from "./Device.jsx";
import How from "./How.jsx";
import Network from "./Network.jsx";
import Wifi from "./network/Wifi.jsx";
import Bluetooth from "./Bluetooth.jsx";
import BluetoothName from "./bluetooth/Name.jsx";

// L'ACCUEIL D'UN APPAREIL (chantiers 70 et 110) : ni compte ni session, il vaut un écran posé sur la machine. LA TABLE DE SES ROUTES, sous `/setup`, chacune
// son fichier à son chemin (chantier 81 : « une route = une arborescence/fichier ») ; l'état et les mises à jour se lisent ici une fois, et passent aux pages
// (SetupState).
const ROUTES = [
    { path: "server", page: Server },
    { path: "port", page: Port },
    { path: "vpn-port", page: VpnPort },
    { path: "location", page: Location },
    { path: "account", page: Account },
    { path: "invite", page: Invite },
    { path: "phone", page: Phone },
    { path: "machines", page: Machines },
    { path: "machines/code", page: MachineCode },
    { path: "disks", page: Disks },
    { path: "disks/add", page: DiskAdd },
    { path: "update", page: Update },
    { path: "device", page: Device },
    { path: "how", page: How },
    { path: "network", page: Network },
    { path: "network/:ssid", page: Wifi },
    { path: "bluetooth", page: Bluetooth },
    { path: "bluetooth/:address/name", page: BluetoothName },
];

export default function SetupRoutes() {
    const { t } = useTranslation();
    const host = useHostState();
    const { state } = host;
    const updates = useUpdates(state);

    if (!state) {
        return <SetupPage><Section><Loading /></Section></SetupPage>;
    }
    if (state.status === 403 || state.status === 0) {
        return <SetupPage><Section><Note>{t("setup.localOnly")}</Note></Section></SetupPage>;
    }

    return (
        <SetupState.Provider value={{ ...host, updates }}>
            <Routes>
                <Route index element={<Setup />} />
                {ROUTES.map(({ path, page: Page }) => <Route key={path} path={path} element={<Page />} />)}
            </Routes>
            {Object.keys(updates.kinds).filter((kind) => updates.kinds[kind].shown).map((kind) => <UpdateSheet key={kind} kind={kind} />)}
        </SetupState.Provider>
    );
}
