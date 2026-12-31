import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ADDRESS_START, typedAddress, withAddress } from "../../libs/address.js";
import { useAuth, useData } from "../../libs/data.jsx";
import { forgetFederationAccount, typeFederationCode } from "../../libs/federation.js";
import { serverOnly } from "../../libs/format.js";
import { pairingRefusal } from "./Pairing.jsx";
import { Form, formContext, FormButton, PadReach } from "../../ui/Forms.jsx";
import { ButtonSection, useFormReply } from "../../bricks/ButtonSection.jsx";
import { CodeRow } from "../../bricks/CodeField.jsx";
import { DangerRow } from "../../bricks/DangerRow.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { toast } from "../../shell/Toasts.jsx";

// NOTRE COMPTE CHEZ UN SERVEUR FÉDÉRÉ (shared/FederatedAccountPanel.jsx de la webapp) : s'y connecter une fois, le voir,
// l'oublier ; ou pourquoi on n'y est pas. En direction C (bricks/) : chacun est UN groupe (Section), son titre compris —
// la page ou le panneau qui le montre le pose tel quel, sans groupe autour.

// Le message d'un refus, avec le nom du serveur ; un code inconnu : « ne répond pas ».
export const refusalText = (t, code, server) => t(`federation.errors.${code === "serverUnreachable" ? "peerUnreachable" : code}`, {
    server: server.name,
    defaultValue: t("federation.errors.peerUnreachable", { server: server.name }),
});

// LE FORMULAIRE (chantier 107 ; le porteur, 2026-12-17 : « lien du serveur, […] username et code à 6 chiffres », puis le
// 2026-12-23 : seul le code de « Fédérer mon compte » reste) — l'adresse du serveur, tapée pour un compte qui n'est pas
// encore dans ma liste, montrée sinon ; le nom du compte de là-bas (le code ne vaut que pour lui) ; les six chiffres.
// UNE ENTRÉE PAR COMPTE FÉDÉRÉ (le porteur, 2026-12-23) : se reconnecter à une entrée de ma liste garde SON compte — son
// nom se montre, il ne se tape pas ; un autre compte du même serveur se rajoute (« Rajouter un compte fédéré »). Ni OTP,
// ni durée : la connexion dure jusqu'à sa révocation. Son bouton suit, dans sa propre section (ButtonSection, `#844`).
// PadReach mène la manette jusqu'aux contrôles que Skeleton dessine seul.
//
// `send(code, nom, adresse)` → `{ ok, code, name }` : qui fait l'échange — notre kernel (typeFederationCode) par défaut.
// `onSignedIn` : après une réussite. UN COMPTE QUI N'EST PAS ENCORE DANS MA LISTE (`server.link` vide : « Rajouter un
// compte fédéré ») : son adresse se tape ; `title` et `help` disent alors ce qu'on ajoute. LE NOM DU COMPTE EST CELUI D'ICI, à corriger s'il est
// autre là-bas (le porteur, 2026-12-30 : « tu mets le même username du user actuellement. Pour éviter de retaper une valeur déjà connue ») ; sur
// un appareil sans compte, GameFlex FE, celui du serveur déjà rejoint.
const ACCOUNT_REFUSALS = { pairingClosed: "pairing.errors.accountPairingClosed", pairingOtherKind: "pairing.errors.accountPairingOtherKind" };

export function FederatedTokenForm({ server, refused = false, send = null, onSignedIn = null, title = null, help = null }) {
    const { t } = useTranslation();
    const { user } = useAuth();
    const { servers } = useData();
    const blank = { username: user?.username || servers[0]?.account || "", code: "", link: ADDRESS_START };
    const [values, setValues] = useState(blank);
    const [pending, setPending] = useState(false);
    const form = formContext(values, withAddress("link", setValues));
    const reply = useFormReply(values);
    const typed = values.code || "";
    const typesLink = !server.link;
    const link = typedAddress(values.link);
    const named = typesLink && link ? { ...server, name: link } : server;
    // LE COMPTE DE L'ENTRÉE, quand on s'y reconnecte : le sien, jamais un autre.
    const fixed = server.account || "";
    const username = fixed || (values.username || "").trim();
    const located = !typesLink || Boolean(link);
    // Le bouton : quand il s'allume.
    const ready = located && typed.length === 6 && Boolean(username);

    const submit = async () => {
        reply.clear();
        setPending(true);
        const result = send ? await send(typed, username, link) : await typeFederationCode(server.id, typed, username);
        setPending(false);

        // LA RÉUSSITE SE DIT AUSSI (le porteur, 2026-11-26 : « j'ai rajouté mon jeton pour me connecter sur un serveur fédéré
        // et ça n'a rien affiché comme message de réussite ») : un toast vert, le formulaire laissant place au compte (`#917` ;
        // le porteur, 2026-12-09 : « Toast aussi avec état si réussit ») ; un refus, sous le bouton.
        if (result.ok) {
            setValues(blank);
            toast(t("federation.signedIn", { server: result.name || named.name }), "success");
            onSignedIn?.(result);
        } else if (result.code === "otherAccount") {
            reply.failed(t("pairing.errors.otherAccount", { server: named.name, account: fixed }));
        } else if (ACCOUNT_REFUSALS[result.code]) {
            // Le code d'un compte : là-bas, c'est « Fédérer mon compte » qu'il faut ouvrir — y compris quand le serveur
            // attend celui d'un serveur (`#159`).
            reply.failed(t(ACCOUNT_REFUSALS[result.code], { server: named.name }));
        } else {
            reply.failed(pairingRefusal(t, result.code, named.name));
        }
    };

    return (
        <PadReach>
            <Form props={{ onSubmit: (event) => {
                event.preventDefault();

                if (ready && !pending) {
                    submit();
                }
            } }}>
                <Section title={title || t("federation.tokenTitle", { server: server.name })}
                    help={help || t(refused ? "federation.tokenRefusedHelp" : "federation.tokenHelp", { server: server.name })} sense="modify">
                    <Rows>
                        {typesLink ? (
                            <TextRow id="link" context={form} label={t("pairing.urlLabel")} help={t("myFed.addLinkHelp")}
                                props={{ placeholder: "https://gameflex.example.org", "data-key": "fa-link", inputMode: "url", autoComplete: "off", autoCapitalize: "none", spellCheck: false }} />
                        ) : <InfoRow label={t("pairing.urlLabel")} value={server.link} />}
                        {fixed ? <InfoRow label={t("pairing.usernameLabel")} value={fixed} /> : (
                            <TextRow id="username" label={t("pairing.usernameLabel")} help={t("pairing.usernameHelp", { server: server.name })} context={form}
                                props={{ "data-key": "fa-username", autoComplete: "username", autoCapitalize: "none", spellCheck: false, maxLength: 64 }} />
                        )}
                        <CodeRow id="fa-field" name="code" label={t("pairing.sixDigitsLabel")} help={t("pairing.accountCodeHelp", { server: named.name })} context={form} />
                    </Rows>
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.federatedSignIn.ready", { server: named.name })
                    : !located ? t("myFed.addIdleLink") : t(fixed ? "submit.federatedSignIn.idleCodeOnly" : "submit.federatedSignIn.idleCode")}
                    reply={reply.view}>
                    <FormButton id="fa-use" label={t("pairing.codeUse")} isReplaced={ready} pending={pending} />
                </ButtonSection>
            </Form>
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
        <Section title={t("federation.playingAtTitle", { server: server.name })} help={t("federation.playingAtHelp", { name: account.displayName || account.username, server: serverOnly(server) })}
            sense="info">
            <Rows>
                <DangerRow id="fa-forget" label={t("federation.tokenForget")} question={t("federation.tokenForgetConfirm", { server: server.name })}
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
