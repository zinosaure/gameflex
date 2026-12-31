// Route : /account/pairing-code — « RAJOUTER UN COMPTE FÉDÉRÉ » (chantier 107), une ligne de Mon compte : ajouter à ma
// liste FE un compte que j'ai sur un autre serveur (le porteur, 2026-12-16 : « ça devrait être l'utilisateur lui-même qui
// rajoute ses serveurs au lieu que ça soit l'admin », puis « Chaque compte aura sa liste de FE propre à lui »). Tout
// compte, joueur ou administrateur, le peut : l'adresse du serveur, le nom du compte là-bas et le code de son « Fédérer
// mon compte ». UNE ENTRÉE PAR COMPTE FÉDÉRÉ (le porteur, 2026-12-23) : un autre compte du même serveur en fait une
// autre. Le formulaire est celui de la reconnexion d'une entrée déjà dans la liste (FederatedTokenForm), l'adresse et le
// nom en plus. L'entrée ajoutée rejoint Mes fédérations ; on revient à Mon compte, d'où la page s'ouvre.
import React from "react";
import { useTranslation } from "react-i18next";
import { addServer } from "../libs/api.js";
import { useData } from "../libs/data.jsx";
import { FederatedTokenForm } from "../screens/access/FederatedAccount.jsx";
import SettingsPage, { ACCOUNT, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { FEDERATION_GUIDES } from "./GameflexFe.jsx";

export default function AddServer() {
    const { t } = useTranslation();
    const { refreshServers } = useData();
    const { back } = useSettingsNavigation();

    // L'ÉCHANGE, PAR NOTRE KERNEL (`POST /servers`) : il ouvre une session là-bas avec l'accès donné avant de ranger quoi que
    // ce soit — un accès refusé n'ajoute rien.
    const send = async (typed, username, link) => {
        const answer = await addServer({ link, username, code: typed });

        return answer.ok ? { ok: true, name: answer.data?.hostname || answer.data?.link || link } : { ok: false, code: answer.errorCode || "serverUnreachable" };
    };

    return (
        <SettingsPage title={t("settings.items.pairingCode.label")} parent={ACCOUNT} guides={FEDERATION_GUIDES}>
            <FederatedTokenForm server={{ id: null, link: "", name: t("myFed.theServer") }} title={t("myFed.addTitle")} help={t("myFed.addFormHelp")} send={send}
                onSignedIn={async () => {
                    await refreshServers();
                    back(ACCOUNT);
                }} />
        </SettingsPage>
    );
}
