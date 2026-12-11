import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { readToken } from "../../libs/api.js";
import { CLIENT, followShellDiscovery, searchShellDiscovery } from "../../libs/client.js";
import { useData } from "../../libs/data.jsx";
import { kernelReachable, kernelTarget, useKernelChannel, useKernelTopic } from "../../libs/kernel-channel.js";
import { useShareOrigin } from "./Invitation.jsx";
import { EmptyRow } from "../../bricks/EmptyRow.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Note } from "../../bricks/Note.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { fact } from "../../libs/format.js";

// LE CODE D'APPAIRAGE (chantier 60 ; le porteur, 2026-11-17 : « Comme ça à côté de la création du token on a "code
// appairage" et dans rejoins un serveur et s'authentifier on aura entrér le code d'appairage ») : six chiffres, affichés
// par un serveur et tapés dans l'autre, une fois. Ils ne s'acceptent que pendant un MODE DÉCOUVERTE — le mode serveur
// (l'administrateur, le code qui crée le lien entre deux serveurs) ou le mode compte (chacun pour le sien, le code qui
// sert à s'authentifier) — QUE LE CODE OUVRE LUI-MÊME (le porteur, 2026-11-30 : « pas besoin d'avoir le switch mode
// découverte ») : cinq minutes, ou jusqu'à ce qu'il serve ou soit annulé.
//
// PAS DE SONDAGE (CODE_CONVENTIONS.md) : l'état des modes et des codes arrive par le sujet `pairing` du kernel ; la
// fenêtre d'un code se ferme quand le sujet dit qu'il a servi, expiré ou été annulé. Le compte à rebours affiché est une
// horloge : il ne décide de rien. Les serveurs du réseau local arrivent par le sujet `discovery`, auquel la page ne
// s'abonne que le temps où elle les montre ; « Chercher de nouveau » est un geste.


// Le canal de CE kernel, tant que le composant vit, ou null.
function useOwnChannel(enabled = true) {
    const token = readToken();

    return useKernelChannel(enabled && kernelReachable(token) ? kernelTarget(null, token) : null);
}

// LE SUJET `pairing` : `{server, account, codes, ended, closed}` (la part de ce compte), ou null le temps qu'il arrive.
export function usePairing() {
    const channel = useOwnChannel();
    const [state, setState] = useState(null);

    useKernelTopic(channel, "pairing", null, (data) => setState(data || null));

    return state;
}

// LE SUJET `discovery` : les serveurs du réseau local en mode découverte, tant que `enabled` ; `search` repose la
// question une fois. AU CLIENT DE LA FÉDÉRATION, ni kernel ni sujet : la coquille Android cherche, et pousse la même
// liste (chantier 100, B4.3, followShellDiscovery).
export function useDiscovery(enabled) {
    const channel = useOwnChannel(enabled && !CLIENT);
    const [servers, setServers] = useState(null);

    useEffect(() => {
        if (!enabled) {
            setServers(null);

            return undefined;
        }

        return CLIENT ? followShellDiscovery(setServers) : undefined;
    }, [enabled]);
    useKernelTopic(channel, enabled && !CLIENT ? "discovery" : null, null, (data) => setServers(data?.servers || []));

    return { servers, search: () => (CLIENT ? searchShellDiscovery() : channel?.request("discovery.search")) };
}

// Son ton (`toast`, `#901`) : un serveur l'a pris, en vert ; annulé, une information ; trop d'essais faux, un refus ;
// expiré, un avertissement.
const ENDED_TONES = { used: "success", cancelled: "info", too_many_failures: "danger" };

// Ce qu'un code est devenu, dit à la fermeture de sa fenêtre.
const endedText = (t, ended) => {
    switch (ended?.reason) {
    case "used":
        return t("pairing.endedUsed", { name: ended.by || "—", address: ended.from || "—" });
    case "cancelled":
        return t("pairing.endedCancelled");
    case "too_many_failures":
        return t("pairing.endedFailures");
    default:
        return t("pairing.endedExpired");
    }
};

// Le temps qui reste, « 1 min 40 s ».
const leftText = (t, milliseconds) => {
    const seconds = Math.max(0, Math.ceil(milliseconds / 1000));

    return seconds >= 60
        ? t("pairing.leftMinutes", { minutes: Math.floor(seconds / 60), seconds: seconds % 60 })
        : t("pairing.leftSeconds", { seconds });
};

// LA FENÊTRE DU CODE (comme InvitationReveal) : ses six chiffres d'un seul tenant — copiés, ils se collent sans espace
// (le porteur, 2026-11-30) —, le temps qui reste, ce serveur (son
// nom, celui que voient ses serveurs fédérés, et son adresse : l'autre côté vérifie qu'il vise le bon) ; puis
// « Plus » › « Annuler le code ». Elle se ferme d'elle-même quand le sujet dit que le code a servi, expiré ou été
// annulé — `onDone(texte, ton)` dit pourquoi.
export function PairingReveal({ created, pairing, onCancel, onDone }) {
    const { t } = useTranslation();
    const origin = useShareOrigin();
    const serverName = useData().capabilities?.serverName || "";
    const [now, setNow] = useState(Date.now());
    const seen = useRef(false);
    const finished = useRef(false);

    // L'horloge affichée, et rien d'autre : seule l'échéance poussée par le serveur ferme la fenêtre.
    useEffect(() => {
        const clock = setInterval(() => setNow(Date.now()), 1000);

        return () => clearInterval(clock);
    }, []);

    useEffect(() => {
        if (!pairing || finished.current) {
            return;
        }
        const ended = (pairing.ended || []).find((entry) => entry.id === created.id);
        const alive = (pairing.codes || []).some((entry) => entry.id === created.id);
        seen.current = seen.current || alive;

        if (ended || (seen.current && !alive)) {
            finished.current = true;
            onDone(endedText(t, ended), ENDED_TONES[ended?.reason] || "warning");
        }
    }, [pairing, created.id, onDone, t]);

    return (
        <>
            <Section title={t("pairing.code")} help={t("pairing.codeSectionHelp")} sense="modify">
                <p className="display-4 font-monospace text-center mb-0" data-key="pr-code" aria-label={t("pairing.code")}>{created.code}</p>
                <Note>{t("pairing.validFor", { left: leftText(t, Date.parse(created.expires_at) - now) })}</Note>
            </Section>
            <Section title={t("fed.serverTitle")} help={t("pairing.serverHelp")} sense="info">
                <Rows>
                    <InfoRow icon="bi-hdd-network" label={serverName || t("fed.urlLabel")} value={serverName ? fact(t("fed.urlLabel"), origin) : origin} help={t("pairing.thisServerHelp")} />
                </Rows>
            </Section>
            <Section title={t("more")} help={t("pairing.moreHelp")} sense="modify">
                <Rows>
                    <NavRow id="pr-cancel" icon="bi-x-circle" label={t("pairing.cancel")} help={t("pairing.cancelHelp")} opens="action" onOpen={onCancel} />
                </Rows>
            </Section>
        </>
    );
}

// LES MODES ALTERNATIFS, SOUS LE MODE APPAIRAGE (chantier 106 ; le porteur, 2026-12-10 : « Puis dans la section "mode
// alternatives" on retrouve par QR code et par Token ») : une ligne par mode, qui ouvre sa page enfant, avec son propre
// formulaire. Un formulaire qui vit aussi dans un panneau (s'authentifier, l'engrenage d'un jeu) change de mode sur
// place : `opens` « action », et la ligne du code d'appairage revient avec `onCode`. `helps` : l'aide de chaque ligne,
// `{ code, qr, token }`, déjà traduite. Seuls les modes qui ont leur geste ont leur ligne.
export function AlternativesSection({ prefix, helps, onCode = null, onQr = null, onToken = null, opens = undefined }) {
    const { t } = useTranslation();

    return (
        <Section title={t("pairing.alternatives")} help={t("pairing.alternativesHelp")} sense="add">
            <Rows>
                {onCode && <NavRow id={`${prefix}-alt-code`} icon="bi-123" label={t("pairing.byCode")} help={helps.code || t("pairing.byCodeHelp")} opens={opens} onOpen={onCode} />}
                {onQr && <NavRow id={`${prefix}-alt-qr`} icon="bi-qr-code" label={t("pairing.byQr")} help={helps.qr} opens={opens} onOpen={onQr} />}
                {onToken && <NavRow id={`${prefix}-alt-token`} icon="bi-key" label={t("pairing.byToken")} help={helps.token} opens={opens} onOpen={onToken} />}
            </Rows>
        </Section>
    );
}

// LES SERVEURS DU RÉSEAU LOCAL : une ligne chacun, son nom et son adresse ; la choisir remplit l'adresse. Un nom vu à
// deux adresses se signale (un autre appareil peut se faire passer pour un serveur). La liste vide garde sa boîte.
// « Chercher de nouveau » repose la question, dans sa propre section (le porteur, 2026-11-26 : « Un listing doit être
// indépendant. Et le chercher de nouveau doit être dans sa section à lui »).
export function LocalServersSection({ onChoose }) {
    const { t } = useTranslation();
    const { servers, search } = useDiscovery(true);
    const counted = {};

    (servers || []).forEach((server) => {
        counted[server.name] = (counted[server.name] || 0) + 1;
    });

    return (
        <>
            <Section title={t("pairing.localTitle")} help={t("pairing.localHelp")} sense="modify">
                <Rows>
                    {(servers || []).map((server) => (
                        <NavRow key={`${server.instance}-${server.address}`} id={`pr-found-${server.address}-${server.instance}`} icon="bi-hdd-network"
                            label={server.name} help={counted[server.name] > 1 ? [fact(t("fed.urlLabel"), server.address), t("pairing.sameName")] : fact(t("fed.urlLabel"), server.link)}
                            opens="action" onOpen={() => onChoose(server)} />
                    ))}
                    {servers && servers.length === 0 && <EmptyRow icon="bi-wifi-off" text={t("pairing.localEmpty")} />}
                    {servers === null && <EmptyRow icon="bi-wifi" text={t("pairing.localSearching")} />}
                </Rows>
            </Section>
            <Section title={t("pairing.searchTitle")} help={t("pairing.searchHelp")} sense="modify">
                <Rows>
                    <NavRow id="pr-search" icon="bi-arrow-repeat" label={t("pairing.searchAgain")} help={t("pairing.searchAgainHelp")} opens="action"
                        disabled={servers === null} onOpen={() => search()} />
                </Rows>
            </Section>
        </>
    );
}

// Le refus d'un code, par son code : ceux du code d'appairage d'abord, puis ceux des invitations.
export const pairingRefusal = (t, code, server = "") => t(`pairing.errors.${code}`, {
    server,
    defaultValue: t(`invitations.errors.${code || "serverUnreachable"}`, { server, defaultValue: t("fed.unreachable") }),
});
