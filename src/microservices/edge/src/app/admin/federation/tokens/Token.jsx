// Route : /admin/federation/tokens/<id> — un accès délivré.
import React from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { updateCatalogTokenRelayAllowed, updateCatalogTokenRelayed, updateCatalogTokenScopes } from "../../../libs/api.js";
import SettingsPage, { openPath } from "../../../settings/SettingsPage.jsx";
import { FEDERATION_GUIDES } from "../../../account/GameflexFe.jsx";
import { FEDERATION, IssuedTokenSections, loadTokens, usePassed, Waiting, withSavedName } from "../../Federation.jsx";

export default function Token() {
    const { t } = useTranslation();
    const { tokenId } = useParams();
    const passed = withSavedName("token", usePassed("token", tokenId, () => loadTokens()));

    if (!passed) {
        return <Waiting item={passed} title={t("fed.accessTitle")} parent={FEDERATION} />;
    }

    return (
        <SettingsPage title={passed.label} parent={openPath(FEDERATION, `tok-${passed.id}`)} guides={FEDERATION_GUIDES}>
            <IssuedTokenSections token={passed}
                onScopes={(scopes) => updateCatalogTokenScopes(passed.id, scopes)}
                onRelayAllowed={(allowed) => updateCatalogTokenRelayAllowed(passed.id, allowed)}
                onRelayed={(ids) => updateCatalogTokenRelayed(passed.id, ids)} />
        </SettingsPage>
    );
}
