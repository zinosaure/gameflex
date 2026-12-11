import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { clientAccounts } from "../../libs/client.js";
import { chooseFederationAccount, forgetFederationAccount, needsFederatedSignIn, pasteFederationToken, typeFederationCode } from "../../libs/federation.js";
import { day } from "../../libs/format.js";
import { InvitationField } from "./Invitation.jsx";
import { AlternativesSection, pairingRefusal } from "./Pairing.jsx";
import { Form, formContext, FormButton, PadReach } from "../../ui/Forms.jsx";
import { ButtonSection, useFormReply } from "../../bricks/ButtonSection.jsx";
import { DangerRow } from "../../bricks/DangerRow.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SelectRow } from "../../bricks/SelectRow.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { toast } from "../../shell/Shell.jsx";

// NOTRE COMPTE CHEZ UN SERVEUR FÉDÉRÉ (shared/FederatedAccountPanel.jsx de la webapp) : le coller
// une fois (son invitation — son lien, ou l'image de son QR — ou son jeton), le voir, l'oublier ; ou
// pourquoi on n'y est pas. En direction C (bricks/) : chacun est UN groupe (Section), son titre compris —
// la page ou le panneau qui le montre le pose tel quel, sans groupe autour.

// Le message d'un refus, avec le nom du serveur ; un code inconnu : « ne répond pas ».
export const refusalText = (t, code, server) => t(`federation.errors.${code === "serverUnreachable" ? "peerUnreachable" : code}`, {
    server: server.name,
    defaultValue: t("federation.errors.peerUnreachable", { server: server.name }),
});

// LE FORMULAIRE : LE MODE APPAIRAGE D'ABORD (chantier 106 ; le porteur, 2026-12-10 : « Le pairing mode c'est direct. Si on
// doit se connecter sur un serveur fédéré. Il demande le lien du serveur (qui pour s'authentifier c'est déjà pré-rempli et
// impossible de modifier) et le code d'appairage ») — l'adresse du serveur, montrée, puis le champ du code ; l'aide dit
// où le serveur montre ce code (« rendez-vous sur le serveur "xxx" et allez dans Réglages > Profile > Fédération >
// Autoriser une authentification distante. Et ensuite activé le mode appairage. Si non, vous pouvez aussi utiliser le QR
// code ou le token qui sont à usage unique »). Puis « Modes alternatifs » : le QR code (l'invitation) et le jeton. Ce
// formulaire vit aussi dans des panneaux (l'engrenage d'un jeu), sans page enfant possible : un mode alternatif prend la
// place du code DANS LA MÊME SECTION, et la ligne du code d'appairage le ramène. Son bouton suit, dans sa propre section
// (ButtonSection, `#844`). PadReach mène la manette jusqu'aux contrôles que Skeleton dessine seul.
//
// `send(mode, texte)` → `{ ok, code }` : qui fait l'échange — notre kernel (typeFederationCode, pasteFederationToken) par
// défaut ; la console de GameFlex OS, sous le compte du propriétaire de la machine (chantier 106, screens/desktop/
// federation/Server.jsx). `onSignedIn` : après une réussite.
export function FederatedTokenForm({ server, refused = false, send = null, onSignedIn = null }) {
    const { t } = useTranslation();
    const [mode, setMode] = useState("code");
    const [values, setValues] = useState({ invitation: "", code: "", token: "" });
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues);
    const reply = useFormReply([mode, values]);
    const pasted = (values[mode] || "").trim();
    // Le bouton du mode choisi : ce qu'il envoie, et quand il s'allume.
    const ready = mode === "code" ? /^\d{3} ?\d{3}$/.test(pasted) : Boolean(pasted);
    const useLabel = { code: t("pairing.codeUse"), invitation: t("federation.invitationUse"), token: t("federation.tokenUse") }[mode];
    const waiting = { code: t("submit.federatedSignIn.idleCode"), invitation: t("submit.federatedSignIn.idleInvitation"), token: t("submit.federatedSignIn.idleToken") }[mode];
    const choose = (next) => () => setMode(next);

    const submit = async () => {
        reply.clear();
        setPending(true);
        const result = send ? await send(mode, pasted) : mode === "code" ? await typeFederationCode(server.id, pasted) : await pasteFederationToken(server.id, pasted);
        setPending(false);

        // LA RÉUSSITE SE DIT AUSSI (le porteur, 2026-11-26 : « j'ai rajouté mon jeton pour me connecter sur un serveur fédéré
        // et ça n'a rien affiché comme message de réussite ») : un toast vert, le formulaire laissant place au compte (`#917` ;
        // le porteur, 2026-12-09 : « Toast aussi avec état si réussit ») ; un refus, sous le bouton.
        if (result.ok) {
            setValues({ invitation: "", code: "", token: "" });
            toast(t("federation.signedIn", { server: server.name }), "success");
            onSignedIn?.(result);
        } else if (mode === "code") {
            reply.failed(result.code === "pairingClosed" ? t("pairing.errors.accountPairingClosed", { server: server.name }) : pairingRefusal(t, result.code, server.name));
        } else {
            reply.failed(refusalText(t, result.code, server));
        }
    };

    return (
        <PadReach>
            <Form props={{ onSubmit: (event) => {
                event.preventDefault();

                if (pasted && !pending) {
                    submit();
                }
            } }}>
                <Section title={t("federation.tokenTitle", { server: server.name })} help={t(refused ? "federation.tokenRefusedHelp" : "federation.tokenHelp", { server: server.name })} sense="modify">
                    {mode === "invitation" ? (
                        <InvitationField id="fa-field" label={t("federation.invitationLabel")} help={t("federation.invitationHelp", { server: server.name })}
                            value={values.invitation} onChange={(invitation) => setValues((previous) => ({ ...previous, invitation }))} />
                    ) : mode === "code" ? (
                        <Rows>
                            <InfoRow icon="bi-hdd-network" label={t("pairing.urlLabel")} value={server.link} />
                            <TextRow id="code" label={t("pairing.codeLabel")} help={t("pairing.accountCodeHelp", { server: server.name })} context={form}
                                props={{ "data-key": "fa-field", inputMode: "numeric", autoComplete: "one-time-code", maxLength: 7, placeholder: "000000" }} />
                        </Rows>
                    ) : (
                        <Rows>
                            <TextRow id="token" kind="password" label={t("federation.tokenLabel")} help={t("federation.tokenWhere", { server: server.name })} context={form}
                                props={{ "data-key": "fa-field" }} />
                        </Rows>
                    )}
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.federatedSignIn.ready", { server: server.name }) : waiting} reply={reply.view}>
                    <FormButton id="fa-use" label={useLabel} isReplaced={ready} pending={pending} />
                </ButtonSection>
            </Form>
            <AlternativesSection prefix="fa" opens="action" helps={{ qr: t("federation.byQrHelp", { server: server.name }), token: t("federation.byTokenHelp", { server: server.name }) }}
                onCode={mode === "code" ? null : choose("code")} onQr={mode === "invitation" ? null : choose("invitation")} onToken={mode === "token" ? null : choose("token")} />
        </PadReach>
    );
}

// On y est : sous quel compte — et on peut oublier le jeton. Il faudrait le recoller : c'est un geste qui détruit,
// une ligne rouge qui ouvre la fenêtre de confirmation de Skeleton (DangerRow ; le porteur, 2026-11-13). Elle reste
// DANS ce groupe, pas dans une section « Danger » en bas de la page : le groupe se pose au milieu de pages qui ne
// sont pas les siennes (l'engrenage d'un jeu, les sauvegardes d'un serveur fédéré, ses listes dessous), et la ligne
// n'a de sens qu'à côté du compte qu'elle oublie. `forget(id)` → `{ ok, revoked }` : qui déconnecte — notre kernel par
// défaut, la console de GameFlex OS pour la machine (chantier 106).
export function FederatedAccount({ server, account, forget = forgetFederationAccount }) {
    const { t } = useTranslation();

    return (
        <Section title={t("federation.playingAtTitle", { server: server.name })} help={t("federation.playingAtHelp", { name: account.displayName || account.username, server: server.name })}
            sense="info">
            <Rows>
                <DangerRow id="fa-forget" icon="bi-key" label={t("federation.tokenForget")} question={t("federation.tokenForgetConfirm", { server: server.name })}
                    onConfirm={async () => {
                        // Le serveur fédéré n'a pas répondu : déconnecté ici, mais la connexion vaut encore là-bas.
                        const { ok, revoked } = await forget(server.id);
                        if (ok && !revoked) {
                            toast(t("myFed.signedOutNotRevoked", { server: server.name }), "warning");
                        }
                    }} />
            </Rows>
        </Section>
    );
}

// On n'y est pas, et ce n'est pas une affaire de jeton : pourquoi — l'aide du groupe, plus une alerte (le porteur,
// 2026-11-16 : « retirer les alerts »).
export function FederatedRefusal({ server, code }) {
    const { t } = useTranslation();

    return <Section title={t("federation.refusedTitle", { server: server.name })} help={refusalText(t, code, server)} />;
}

// LES COMPTES DE CET APPAREIL CHEZ UN SERVEUR, AU CLIENT DE LA FÉDÉRATION (chantier 100, idée 8 ; le porteur : « au lieu de
// faire logout, on rajoute un selectbox qui permet de changer d'utilisateur déjà authentifié auprès du serveur fédéré »).
// Chaque compte connecté par son code reste sur l'appareil, avec l'échéance de sa connexion ; celui qu'on choisit joue.
// Un compte échu se marque, et le choisir rouvre l'écran du code (`onExpired`). Le sélecteur : `{value, options,
// onChange}` d'un SelectRow — la ligne Compte de la fiche d'un jeu, la fiche d'un serveur rejoint.
export function accountChoices(server, t, language, onExpired = null) {
    const { accounts, chosen } = clientAccounts(server.id);
    const expired = (account) => Boolean(account.expiresAt) && Date.parse(account.expiresAt) <= Date.now();
    const until = (account) => (expired(account) ? t("game.accountExpired")
        : account.expiresAt ? t("game.accountUntil", { date: day(account.expiresAt, language) }) : t("game.accountUntilSignOut"));

    return {
        value: chosen,
        options: accounts.map((account) => ({ value: account.username, label: `${account.displayName || account.username} (${until(account)})`,
            attributes: expired(account) ? { className: "text-danger" } : {} })),
        onChange: (username) => {
            chooseFederationAccount(server.id, username);
            const account = accounts.find((entry) => entry.username === username);

            if (account && expired(account) && onExpired) {
                onExpired();
            }
        },
    };
}

// « VOTRE COMPTE LÀ-BAS », AU CLIENT DE LA FÉDÉRATION (idée 8 ; le porteur : « plus bas, dans la section "votre compte
// là-bas", on verra s'authentifier, qui sera le lien vers /u/pair [parti avec le chantier 106 : le formulaire du code] avec un QR code, et logout, qui permettra de logout le
// compte choisi plus haut. Bien sûr, pour logout il y aura une confirmation avant ») : S'authentifier (`onSignIn` : l'écran
// du code, en panneau sur la fiche d'un jeu), et Se déconnecter du compte choisi, après confirmation — la connexion se
// révoque chez le serveur. `choosing` : le sélecteur des comptes en tête, là où aucune ligne Compte ne le porte (la fiche
// d'un serveur rejoint). `federation` : useFederationSession, la session du compte choisi.
export function ClientAccountSection({ server, federation, choosing = false, onSignIn = null }) {
    const { t, i18n } = useTranslation();
    const { accounts, chosen } = clientAccounts(server.id);
    const current = accounts.find((account) => account.username === chosen) || null;
    const name = current ? current.displayName || current.username : "";
    const { session, code } = federation;
    const help = session ? t("federation.playingAtHelp", { name: session.displayName || session.username, server: server.name })
        : !accounts.length ? t("federation.clientNoAccount", { server: server.name })
            : code === "accountRefused" ? t("federation.clientAccountRefused", { name, server: server.name })
                : code && !needsFederatedSignIn(code) ? refusalText(t, code, server) : t("federation.clientAccountsHelp", { server: server.name });
    const choices = choosing && accounts.length ? accountChoices(server, t, i18n.language) : null;

    return (
        <Section title={t("gear.peerAccount")} help={help} sense="info">
            <Rows>
                {choices && <SelectRow id="fa-account" label={t("game.account")} value={choices.value} options={choices.options} onChange={choices.onChange} />}
                {onSignIn && <NavRow id="fa-sign-in" icon="bi-person-plus" label={t("federation.clientSignIn")} help={t("federation.clientSignInHelp", { server: server.name })}
                    onOpen={onSignIn} />}
                {current && (
                    <DangerRow id="fa-sign-out" icon="bi-box-arrow-right" label={t("federation.clientSignOut", { name })}
                        question={t("federation.clientSignOutConfirm", { name, server: server.name })} onConfirm={async () => {
                            const { ok, revoked } = await forgetFederationAccount(server.id);
                            toast(ok ? t(revoked ? "federation.clientSignedOut" : "federation.clientSignedOutNotRevoked", { name, server: server.name }) : t("settings.actionFailed"),
                                ok ? "success" : "danger");
                        }} />
                )}
            </Rows>
        </Section>
    );
}
