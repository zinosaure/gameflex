// Route : /admin/plugins/metadata/<service> — un fournisseur et ses clés.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router-dom";
import { Loading } from "../../../bricks/Loading.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { toast } from "../../../shell/Toasts.jsx";
import SettingsPage, { NotFound, openPath } from "../../../settings/SettingsPage.jsx";
import { METADATA, METADATA_SERVICES, MetadataKeysForm, readMetadataServices } from "../Metadata.jsx";

// Les clés d'un service à compte ; le retirer est sous sa ligne, dans la liste (Metadata.jsx). Son état vient de la liste qui l'a ouvert, sinon il se relit (un
// lien direct, un rechargement). Un service sans compte, ou inconnu, n'a pas de page.
export default function MetadataService() {
    const { t } = useTranslation();
    const { service: key } = useParams();
    const location = useLocation();
    const service = METADATA_SERVICES.find((entry) => entry.key === key && entry.fields);
    const passed = location.state?.status;
    const [status, setStatus] = useState(() => (passed?.service === key ? passed : undefined));
    const name = service ? t(`settings.metadata.${service.key}.label`) : key;

    useEffect(() => {
        let cancelled = false;

        if (service && status === undefined) {
            readMetadataServices().then((items) => {
                if (cancelled) {
                    return;
                }

                if (items === null) {
                    toast(t("settings.metadataLoadFailed"), "danger");
                }
                setStatus((items || []).find((entry) => entry.service === key) || null);
            });
        }

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    // La réponse d'un enregistrement est la liste relue : l'état du service en vient.
    const saved = (items) => {
        const next = (items || []).find((entry) => entry.service === key);

        if (next) {
            setStatus(next);
        }
    };

    return (
        <SettingsPage title={name} parent={openPath(METADATA, key)} guides={[["library", "if-something-is-missing"]]}>
            {!service ? <NotFound /> : status === undefined ? <Section><Loading /></Section> : (
                <MetadataKeysForm service={service} status={status} onSaved={saved} />
            )}
        </SettingsPage>
    );
}
