// Route : /settings/federation/tokens/<id>/name — le nom d'un accès délivré (chantier 106) : celui du serveur qui a
// échangé le code d'appairage, ou celui tapé pour un QR code ou un jeton, à changer.
import React from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { renameCatalogToken } from "../../../libs/api.js";
import { FEDERATION_GUIDES } from "../../profile/Federation.jsx";
import { ACCESSES, at, loadTokens, NamePage, savedNames, useLevels, usePassed, Waiting, withSavedName } from "../../Federation.jsx";

export default function TokenName() {
    const { t } = useTranslation();
    const { tokenId } = useParams();
    const token = withSavedName("token", usePassed("token", tokenId, () => loadTokens()));
    const parent = at(`tokens/${tokenId}`);
    const levels = { ...useLevels(), [parent]: token ? token.label : "…" };

    if (!token) {
        return <Waiting item={token} title={t("fed.nameLabel")} parent={ACCESSES} />;
    }

    return (
        <NamePage title={t("fed.nameLabel")} help={t("fed.accessNameHelp")} value={token.label} parent={parent} levels={levels} guides={FEDERATION_GUIDES}
            apply={async (name) => {
                const answer = await renameCatalogToken(token.id, name);

                if (answer.ok) {
                    savedNames.set(`token:${token.id}`, name);
                }

                return answer;
            }} />
    );
}
