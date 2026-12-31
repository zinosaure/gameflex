// Route : /account/gameflex-fe/connections/<id> — UNE CONNEXION VERS MON COMPTE (chantier 90 ; le porteur,
// 2026-11-30 : « on pourra voir les informations ») : ses détails — ses sessions, sa dernière utilisation —, si elle exige mon code PIN de fédération avant chaque partie (un
// interrupteur qui s'enregistre seul, chantier 107 ; le porteur, 2026-12-23), si son serveur peut m'administrer (le
// porteur, 2026-12-25, « Aussi après »), qui s'en sert (le nom qu'il se donne, son
// compte de là-bas, son adresse : « Depuis votre réseau actuel » en vert, la seule marque qu'il ne peut pas inventer,
// #787). Son nom et la révoquer sont sous sa ligne, dans la liste (GameflexFe.jsx, ConnectionLinks). ELLE N'A PAS D'ÉCHÉANCE (chantier 107) : elle
// dure jusqu'à sa révocation. NI SON JETON, NI LA RÉGÉNÉRER (le porteur, 2026-12-17) : une connexion naît du code de
// « Fédérer mon compte », et son jeton ne se montre jamais.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { fetchMyConnection, setMyConnectionPinRequired, setMyConnectionRemoteAdmin } from "../../../libs/api.js";
import { useAuth } from "../../../libs/data.jsx";
import { counted, dateTime } from "../../../libs/format.js";
import SettingsPage, { NotFound, openPath } from "../../../settings/SettingsPage.jsx";
import { EmptyRow } from "../../../bricks/EmptyRow.jsx";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { SwitchRow } from "../../../bricks/SwitchRow.jsx";
import { useAutoSave } from "../../../bricks/use-auto-save.js";
import { administeredFromAfar, atUsername } from "../../../globals/accounts.js";
import { FEDERATION, TOKEN_GUIDES } from "../../GameflexFe.jsx";

// SON CODE PIN DE FÉDÉRATION (chantier 107) : l'interrupteur, qui s'enregistre au changement (`#845`) et vaut dès le
// lancement suivant ; après cinq codes faux de suite, sa note dit jusqu'à quand elle refuse tout code.
function PinSection({ connection }) {
    const { t, i18n } = useTranslation();
    const auto = useAutoSave({
        saved: { required: Boolean(connection.pin_required) },
        success: (next) => t(next.required ? "myFed.pinRequiredOn" : "myFed.pinRequiredOff"),
        onSave: (next) => setMyConnectionPinRequired(connection.id, next.required),
    });
    const blocked = connection.pin_blocked_until && new Date(connection.pin_blocked_until) > new Date() ? connection.pin_blocked_until : null;

    return (
        <Section title={t("myFed.pinTitle")} help={t("myFed.pinSectionHelp")} sense="modify">
            <Rows auto>
                <SwitchRow id="mf-connection-pin" label={t("myFed.pinRequired")} help={t("myFed.pinRequiredHelp")} checked={auto.values.required}
                    note={blocked ? t("myFed.pinBlockedUntil", { date: dateTime(blocked, i18n.language) }) : null}
                    onChange={(required) => auto.set({ required })} />
            </Rows>
        </Section>
    );
}

// « CE SERVEUR PEUT M'ADMINISTRER » (le porteur, 2026-12-25) : l'interrupteur, au changement lui aussi ; coupé, les
// Réglages avancés ouverts par cette connexion se ferment à leur requête suivante. Grisé pour un compte qui n'est pas
// administrateur : sa note dit pourquoi, et le service des comptes refuse de l'allumer.
function RemoteAdminSection({ connection }) {
    const { t } = useTranslation();
    const { user } = useAuth();
    const mayAdminister = administeredFromAfar(user?.role_level);
    const auto = useAutoSave({
        saved: { allowed: Boolean(connection.remote_admin) },
        success: (next) => t(next.allowed ? "myFed.remoteAdminOn" : "myFed.remoteAdminOff"),
        onSave: (next) => setMyConnectionRemoteAdmin(connection.id, next.allowed),
    });

    return (
        <Section title={t("fed.remoteUses")} help={t("myFed.remoteUsesHelp")} sense="modify">
            <Rows auto>
                <SwitchRow id="mf-connection-remote-admin" label={t("myFed.remoteAdmin")} help={t("myFed.remoteAdminHelp")}
                    checked={auto.values.allowed && mayAdminister} disabled={!mayAdminister}
                    note={mayAdminister ? null : t("myFed.remoteAdminAdminsOnly")} onChange={(allowed) => auto.set({ allowed })} />
            </Rows>
        </Section>
    );
}

export default function Connection() {
    const { t, i18n } = useTranslation();
    const { id } = useParams();
    const [state, setState] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        fetchMyConnection(id).then((answer) => !cancelled && setState(answer.ok ? answer.item : null));

        return () => {
            cancelled = true;
        };
    }, [id]);

    if (!state) {
        return (
            <SettingsPage title={t("myFed.connectionTitle")} parent={FEDERATION} guides={TOKEN_GUIDES}>
                {state === null ? <NotFound /> : <Section><Loading /></Section>}
            </SettingsPage>
        );
    }
    const users = state.connections || [];

    return (
        <SettingsPage title={state.label} parent={openPath(FEDERATION, `con-${state.id}`)} guides={TOKEN_GUIDES}>
            <Section title={t("details")} help={t("myFed.connectionDetailsHelp")} sense="info">
                <Rows>
                    <InfoRow label={t("members.tokenSessions")} value={counted(t, "sessions", state.use_count || 0)} />
                    <InfoRow label={t("members.tokenLastUsed")} value={state.last_used_at ? dateTime(state.last_used_at, i18n.language) : t("members.tokenNever")} />
                </Rows>
            </Section>
            <PinSection connection={state} />
            <RemoteAdminSection connection={state} />
            <Section title={t("myFed.usedByTitle")} help={t("myFed.usedByHelp")} sense="info">
                <Rows>
                    {users.length ? users.map((row) => (
                        <InfoRow key={`${row.name}|${row.address}`} label={row.name || t("myFed.connectionUnnamed")}
                            value={dateTime(row.last_used_at, i18n.language)}
                            help={[
                                row.member_name, row.member ? atUsername(row.member) : "", row.address || t("myFed.connectionNoAddress"),
                                row.here ? t("myFed.connectionHere") : "",
                            ].filter(Boolean).join(" • ")} />
                    )) : <EmptyRow icon="bi-people" text={t("myFed.usedByNobody")} />}
                </Rows>
            </Section>
        </SettingsPage>
    );
}
