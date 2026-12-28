// Route : /settings/members/<id> — la page d'un membre.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ButtonSection, saveState, useFormReply } from "../../bricks/ButtonSection.jsx";
import { DangerRow } from "../../bricks/DangerRow.jsx";
import { DangerSection } from "../../bricks/DangerSection.jsx";
import { GuideSection } from "../../bricks/GuideSection.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { SaveSection } from "../../bricks/SaveSection.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SwitchRow } from "../../bricks/SwitchRow.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { useAutoSave } from "../../bricks/use-auto-save.js";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { isAdministrator } from "../../globals/accounts.js";
import { createUser, deleteUser, newMemberLink, resetMember, resetMemberMfa, updateUser } from "../../libs/api.js";
import { useAuth } from "../../libs/data.jsx";
import { counted, dateTime } from "../../libs/format.js";
import { InvitationReveal, useMemberLink } from "../../screens/access/Invitation.jsx";
import { Form, FormButton, formContext, Ruleset, shownProblem as shownProblemOf } from "../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../SettingsPage.jsx";
import { awaiting, day, lockReason, memberName, MemberPending, MEMBERS, MEMBERS_GUIDES, passwordState, ROLE_ADMIN, ROLE_USER, useMember, withoutCode } from "../Members.jsx";
import { CONSOLE_ICON } from "../../globals/icons.js";
import { toast } from "../../shell/Shell.jsx";
import { passwordAccepted, refusalText } from "../../libs/password.js";

// UN MEMBRE (nouveau, ou existant) — le porteur, 2026-11-14 : « username, display name, role et password doivent être
// dans la même section » ; « rôle doit être en switch au lieu de selectbox » : son compte en UN groupe, le rôle en
// interrupteur (administrateur ou non), Enregistrer dans son encadré. Un membre existant a son jeton (une ligne qui ouvre
// sa page), puis « Plus » — « All rétro, streamex et remoteplay doit être un lien dans more qui ouvre la page des "Console
// access", et rajoute aussi un lien pour voir les sauvegardes de l'utilisateur » —, puis sa suppression, dans « Danger » :
// ses sauvegardes partent avec lui (le porteur, 2026-11-14 : « Supprimer » ; le kernel les efface), ce que son aide et sa
// fenêtre de confirmation disent. Un nouveau membre a ces deux lignes grisées : elles s'ouvrent une fois le compte créé (il peut d'ici là tout lancer, ce
// que le serveur donne par défaut). `locked` : pourquoi ce compte ne se gère pas d'ici (root, son propre compte) — la page
// s'ouvre quand même, ses champs et ses gestes grisés, la raison dite dans l'aide du compte et sous la ligne de suppression.
//
// LE MOT DE PASSE, LE MEMBRE LE CHOISIT (chantier 55 ; le porteur : « dans new member, password disabled car on va
// changer de méthode, les nouveaux membres vont rejoindre avec un lien d'invitation ») : sa ligne reste à sa place,
// grisée, et son aide dit où il en est (passwordState). Créé, le membre a un lien : la page le montre jusqu'à « Terminé »
// (InvitationReveal, sans « Partager », comme « Mon QR »), puis s'ouvre sur sa page. Tant qu'il attend, « Plus » lui donne
// un nouveau lien (l'ancien ne vaut plus ; sans confirmation : rien ne se perd) ; une fois rejoint, « Danger » réinitialise
// son mot de passe — la fenêtre de Skeleton, puis le lien.
//
// D'UN MEMBRE EXISTANT, LE RÔLE S'ENREGISTRE AU CHANGEMENT (`#845` ; le porteur, 2026-12-07 : « C'est seulement quand il
// y a un input ou textarea (onInput) qu'on doit rajouter le bouton formulaire ») : son interrupteur part seul, un toast
// le dit (useAutoSave) ; le nom affiché, qui se tape, attend « Enregistrer ». Un nouveau membre, lui, n'existe qu'à
// « Créer » : tout y attend le bouton.
export function MemberForm({ member: given, locked = null }) {
    const { t, i18n } = useTranslation();
    const { open, back } = useSettingsNavigation();
    const navigate = useNavigate();
    const location = useLocation();
    const memberLink = useMemberLink();
    // La réponse du serveur à un geste sur le lien, qui remplace le membre donné par la page.
    const [updated, setUpdated] = useState(null);
    const member = updated || given;
    const editing = Boolean(member);
    const [values, setValues] = useState(() => ({
        username: member?.username || "",
        display_name: member?.display_name || "",
        role_level: String(member?.role_level ?? ROLE_USER),
        // LE MOT DE PASSE OU LE LIEN, AU CHOIX DE L'ADMINISTRATEUR (le porteur, 2026-11-26 : « Il faut que
        // l'administrateur ait le choix. […] Il peut donc donner un mot de passe défaut ou envoyer un lien d'invitation »).
        byLink: true,
        password: "",
    }));
    const [pending, setPending] = useState(false);
    const [linking, setLinking] = useState(false);
    // Le lien qu'on vient de créer, montré une fois : `{code, expires_at, kind}`.
    const [revealed, setRevealed] = useState(null);
    const reply = useFormReply(values);
    const role = useAutoSave({
        saved: { role_level: String(member?.role_level ?? ROLE_USER) }, disabled: !editing || Boolean(locked),
        success: () => t("members.updated", { name: memberName(member) }),
        onSave: async (next) => {
            const answer = await updateUser(member.id, { role_level: parseInt(next.role_level, 10) });

            if (answer.ok && answer.item) {
                setUpdated(answer.item);
            }

            return answer.ok ? answer : { ok: false, detail: refusalText(t, answer) || t("members.saveFailed") };
        },
    });
    const roleLevel = editing ? role.values.role_level : values.role_level;
    const admin = isAdministrator(roleLevel);

    // L'IDENTIFIANT (le porteur, 2026-11-25 : « pas d'espace, minimum 3 characters et max 20 ») : la règle du service des
    // comptes (users_handlers.go, `usernamePattern`), dite dans l'ordre où on la rencontre en tapant.
    const typed = values.username;
    const problems = {
        username: editing ? "" : /\s/.test(typed) ? t("members.usernameNoSpace") : typed.length < 3 ? t("members.usernameMinChars", { min: 3 })
            : typed.length > 20 ? t("members.usernameMaxChars", { max: 20 }) : !/^[A-Za-z0-9._-]+$/.test(typed) ? t("members.usernameChars") : "",
        display_name: values.display_name.length < 3 ? t("members.displayNameMinChars", { min: 3 }) : values.display_name.length > 25 ? t("members.displayNameMaxChars", { max: 25 }) : "",
    };
    // L'erreur d'un champ se montre une fois qu'on y a écrit (un champ vide n'est pas faux, il manque).
    const shownProblem = shownProblemOf(problems);
    const greyed = () => Ruleset.isDisabled(null);
    const form = formContext(values, setValues, {
        username: editing ? greyed : shownProblem("username"),
        display_name: locked ? greyed : shownProblem("display_name"),
        // LE MOT DE PASSE : à la création, l'interrupteur « Par un lien d'invitation » choisit (allumé, le membre le choisit
        // par son lien ; éteint, l'administrateur le donne, à la règle de tout mot de passe) ; d'un membre existant, le
        // champ dit où il en est, désactivé — il se réinitialise par un lien (« Danger »).
        password: () => (editing ? Ruleset.isDisabled(passwordState(t, i18n.language, member))
            : values.byLink ? Ruleset.isDisabled(t("members.passwordByLink")) : null),
    });
    const changed = !editing || values.display_name !== member.display_name;
    const givesPassword = !editing && !values.byLink;
    const invalid = Object.values(problems).some(Boolean) || (givesPassword && !passwordAccepted(values.password));
    // Un nouveau membre : ce qui manque encore, un champ à corriger, ou prêt (`#844`).
    const started = ["username", "display_name", "password"].some((name) => (values[name] || "").trim());
    const createState = pending ? t("submit.state.pending") : !started ? t("submit.memberCreate.idle") : invalid ? t("submit.state.broken") : t("submit.memberCreate.ready");

    const save = async () => {
        role.takeAll();
        reply.clear();
        setPending(true);
        const payload = { display_name: values.display_name, role_level: parseInt(roleLevel, 10) };

        if (!editing) {
            payload.username = values.username.trim();
        }
        if (givesPassword) {
            payload.password = values.password;
        }
        const answer = editing ? await updateUser(member.id, payload) : await createUser(payload);
        setPending(false);

        if (!answer.ok) {
            reply.failed(refusalText(t, answer) || t("members.saveFailed"));

            return;
        }
        toast(t(editing ? "members.updated" : "members.created", { name: values.display_name }), "success");

        // Créé : son lien, tout de suite — il ne se reverra pas.
        if (!editing && answer.item?.invitation?.code) {
            setUpdated(withoutCode(answer.item));
            setRevealed(answer.item.invitation);

            return;
        }
        // La liste se relit en s'ouvrant : elle montre le membre tel qu'enregistré.
        back(MEMBERS);
    };

    const remove = async () => {
        const answer = await deleteUser(member.id);

        if (!answer.ok) {
            toast(answer.detail || t("members.deleteFailed"), "danger");

            return;
        }
        toast(t("members.deleted", { name: memberName(member) }), "success");
        back(MEMBERS);
    };

    // SA DOUBLE AUTHENTIFICATION (chantier 80) : l'imposer, ou l'effacer (téléphone et codes de secours perdus) ; le membre
    // tel que le serveur le rend.
    const [securing, setSecuring] = useState(false);
    const secure = async (call, done) => {
        setSecuring(true);
        const answer = await call();
        setSecuring(false);

        if (!answer.ok) {
            toast(answer.detail || t("settings.actionFailed"), "danger");

            return;
        }
        setUpdated(answer.item);
        toast(t(done, { name: memberName(member) }), "success");
    };

    // LA SUSPENSION (`#852` ; le porteur, 2026-12-07 : « un switch pour activer/desactiver le compte. C'est comme le bloquer
    // sans pour autant le supprimer » ; le 2026-12-08 : dans sa propre section, avec une confirmation, et « compte suspendu
    // quand c'est l'admin qui le fait »). Suspendre demande la fenêtre de Skeleton : ses sessions et ses parties en cours
    // s'arrêtent. Lever la suspension part tout de suite. L'un et l'autre répondent par un toast, comme un interrupteur
    // (`#845`). L'interrupteur suit ce que le serveur rend : annulé, il ne bouge pas.
    const confirm = useConfirm();
    const suspend = async (on) => {
        const answer = await updateUser(member.id, { suspended: on });

        if (!answer.ok) {
            toast(answer.detail || t("settings.saveFailed"), "danger");

            return;
        }
        setUpdated(answer.item);
        toast(t(on ? "members.suspendedToast" : "members.liftedToast", { name: memberName(member) }), "success");
    };
    const askSuspend = (on) => (on
        ? confirm({ title: t("members.suspended"), message: t("members.suspendConfirm", { name: memberName(member) }), confirmLabel: t("members.suspendAction"),
            onConfirm: () => suspend(true) })
        : suspend(false));
    // Ce que dit l'interrupteur sous lui : depuis quand il est suspendu ; désactivé par le membre lui-même (`#853`), que lui
    // seul le réactive.
    const suspendNote = member && [member.suspended_at && t("members.suspendedSince", { at: dateTime(member.suspended_at, i18n.language) }),
        member.deactivated_at && t("members.deactivatedNote", { at: dateTime(member.deactivated_at, i18n.language) })].filter(Boolean).join(" ");

    // Un nouveau lien, ou la réinitialisation : le membre tel que le serveur le rend, et son lien à montrer.
    const link = async (call, done) => {
        setLinking(true);
        const answer = await call(member.id);
        setLinking(false);

        if (!answer.ok || !answer.item?.invitation?.code) {
            toast(answer.detail || t("settings.actionFailed"), "danger");

            return;
        }
        setUpdated(withoutCode(answer.item));
        setRevealed(answer.item.invitation);
        toast(t(done, { name: memberName(answer.item) }), "success");
    };

    // « Terminé » : la page du membre — celle d'un nouveau membre remplace « Nouveau membre » dans l'historique.
    const done = () => {
        setRevealed(null);

        if (!given) {
            navigate(`${MEMBERS}/${member.id}`, { replace: true, state: { ...location.state, member } });
        }
    };

    // LE LIEN EST UNE AUTRE PAGE (`key`) : elle s'ouvre en haut, sur le code QR. Le bouton qui le crée est au bas de la sienne,
    // et la même page gardait son défilement : le titre et le code QR restaient au-dessus de l'écran.
    if (revealed) {
        return (
            <SettingsPage key="invitation" title={memberName(member)} parent={MEMBERS} guides={MEMBERS_GUIDES}>
                <InvitationReveal link={memberLink(revealed.code)} expiresAt={revealed.expires_at} title={t("members.invitationTitle", { name: memberName(member) })} canShare={false}
                    help={t(revealed.kind === "reset" ? "members.invitationResetHelp" : "members.invitationHelp")} validity="members.invitationValidUntil" onDone={done} />
            </SettingsPage>
        );
    }

    const page = (path, key) => () => open(`${MEMBERS}/${member.id}/${path}`, key, { member });

    return (
        <SettingsPage title={editing ? memberName(member) : t("members.create")} parent={MEMBERS}>
            <Form props={{ onSubmit: (event) => {
                event.preventDefault();

                if (changed && !invalid && !pending && !locked) {
                    save();
                }
            } }}>
                <Section title={t("members.accountTitle")} help={locked || t("members.accountHelp")} sense="modify">
                    <Rows>
                        <TextRow id="username" label={t("members.username")} help={t(editing ? "members.usernameFixedHelp" : "members.usernameHelp")} context={form}
                            props={{ "data-key": "mb-username", autoComplete: "off" }} />
                        <TextRow id="display_name" label={t("members.displayName")} help={t("members.displayNameHelp")} context={form} props={{ "data-key": "mb-display_name" }} />
                        <SwitchRow id="mb-admin" label={t("members.roleAdmin")} help={t("members.roleHelp")} checked={admin} disabled={Boolean(locked)}
                            onChange={(on) => (editing ? role.set({ role_level: String(on ? ROLE_ADMIN : ROLE_USER) })
                                : setValues((previous) => ({ ...previous, role_level: String(on ? ROLE_ADMIN : ROLE_USER) })))} />
                        <SwitchRow id="mb-by-link" label={t("members.byLink")} help={t("members.byLinkHelp")}
                            note={t(editing || values.byLink ? "members.byLinkOnly" : "members.byLinkOff")}
                            checked={editing || values.byLink} disabled={editing} onChange={(on) => setValues((previous) => ({ ...previous, byLink: on, password: "" }))} />
                        <TextRow id="password" kind={givesPassword ? "new-password" : "password"} label={t("members.password")} help={t("members.passwordHelp")} context={form}
                            props={{ autoComplete: "new-password", "data-key": "mb-password" }} />
                    </Rows>
                </Section>
                <ButtonSection state={locked || (editing ? saveState(t, { changed: Boolean(changed), broken: Boolean(invalid), pending }) : createState)} reply={reply.view}>
                    <FormButton id="mb-save" label={t(editing ? "settings.save" : "members.createSubmit")} isReplaced={Boolean(changed)} pending={pending}
                        disabled={Boolean(locked) || Boolean(invalid)} />
                </ButtonSection>
            </Form>
            {/* INFOS (le porteur, 2026-11-20 : « une section info avant la section plus pour afficher les infos de la
                connexion et du token ») : son inscription, sa dernière connexion ; son jeton — l'état, l'échéance, ses
                sessions, son dernier usage —, en lecture : chacun gère le sien (Profil › Fédération). */}
            {editing && (
                <Section title={t("details")} help={t("members.detailsHelp")} sense="info">
                    <Rows>
                        <InfoRow icon="bi-person-check" label={t("members.signup")}
                            value={awaiting(member) ? t("members.signupPending") : t("members.signupDoneOn", { at: day(member.password_set_at, i18n.language) })} />
                        <InfoRow icon="bi-box-arrow-in-right" label={t("members.lastLogin")} value={member.last_login ? dateTime(member.last_login, i18n.language) : t("members.tokenNever")} />
                        <InfoRow icon="bi-plug" label={t("members.connectionsLabel")} value={counted(t, "connections", member.connections || 0)} />
                    </Rows>
                </Section>
            )}
            {/* LA DOUBLE AUTHENTIFICATION (chantier 80) : activée ou non, l'imposer. Root et son propre compte : grisé, la
                raison en tête de section, comme le reste de la fiche. */}
            {editing && (
                <SaveSection id="mb-mfa-section" title={t("mfa.memberTitle")} help={locked || t("mfa.memberHelp")} saved={{ required: Boolean(member.mfa_required) }}
                    disabled={Boolean(locked)} success={(values) => t(values.required ? "mfa.requiredToast" : "mfa.freedToast", { name: memberName(member) })}
                    onSave={async (values) => {
                        // AU CHANGEMENT (`#845`) : un toast le dit.
                        const answer = await updateUser(member.id, { mfa_required: values.required });

                        if (answer.ok) {
                            setUpdated(answer.item);
                        }

                        return answer;
                    }}>
                    {(values, set) => (
                        <>
                            <InfoRow icon="bi-shield-lock" label={t("mfa.state")} value={t(member.mfa_enabled ? "mfa.on" : "mfa.off")} />
                            <SwitchRow id="mb-mfa" label={t("mfa.requireMember")} help={t("mfa.requireMemberHelp")} checked={values.required} disabled={Boolean(locked)}
                                onChange={(on) => set({ required: on })} />
                        </>
                    )}
                </SaveSection>
            )}
            {editing && (
                <Section title={t("members.suspendTitle")} help={locked || t("members.suspendSectionHelp")} sense="modify">
                    <Rows>
                        <SwitchRow id="mb-suspended" label={t("members.suspended")} help={t("members.suspendedHelp")} note={suspendNote || null}
                            checked={Boolean(member.suspended_at)} disabled={Boolean(locked)} onChange={askSuspend} />
                    </Rows>
                </Section>
            )}
            <Section title={t("more")} help={t("members.moreHelp")} sense="modify">
                <Rows>
                    <NavRow id="mb-consoles" icon={CONSOLE_ICON} label={t("members.consolesTitle")}
                        help={!editing ? t("members.afterCreate") : isAdministrator(member.role_level) ? t("members.consolesAdmin") : t("members.consolesRowHelp")}
                        disabled={!editing} onOpen={editing ? page("consoles", "mb-consoles") : undefined} />
                    <NavRow id="mb-saves" icon="bi-shield-check" label={t("members.saves")} help={t(editing ? "members.savesRowHelp" : "members.afterCreateSaves")}
                        disabled={!editing} onOpen={editing ? page("saves", "mb-saves") : undefined} />
                    {editing && awaiting(member) && (
                        <NavRow id="mb-new-link" icon="bi-link-45deg" label={t("members.newLink")} help={t("members.newLinkHelp")} opens="action" pending={linking}
                            onOpen={() => link(newMemberLink, "members.newLinkToast")} />
                    )}
                </Rows>
            </Section>
            {editing && (
                <DangerSection>
                    {!awaiting(member) && (
                        <DangerRow id="mb-reset" icon="bi-key" label={t("members.resetTitle")} help={locked || t("members.resetHelp")} disabled={Boolean(locked) || linking}
                            question={t("members.resetConfirm", { name: memberName(member) })} onConfirm={() => link(resetMember, "members.resetToast")} />
                    )}
                    <DangerRow id="mb-mfa-reset" icon="bi-shield-x" label={t("mfa.resetTitle")} help={locked || (member.mfa_enabled ? t("mfa.resetHelp") : t("mfa.resetNothing"))}
                        disabled={Boolean(locked) || !member.mfa_enabled || securing} question={t("mfa.resetConfirm", { name: memberName(member) })}
                        onConfirm={() => secure(() => resetMemberMfa(member.id), "mfa.resetToast")} />
                    <DangerRow id={`mb-del-${member.id}`} label={t("members.deleteTitle")} help={locked || t("members.deleteHelp")} disabled={Boolean(locked)}
                        question={t("members.deleteConfirm", { name: memberName(member) })} onConfirm={remove} />
                </DangerSection>
            )}
            <GuideSection guides={MEMBERS_GUIDES} />
        </SettingsPage>
    );
}

// /settings/members/<id> : la page d'un membre. Root et son propre compte s'ouvrent grisés, et disent pourquoi.
export default function Member() {
    const { t } = useTranslation();
    const { memberId } = useParams();
    const { user } = useAuth();
    const member = useMember(memberId);

    if (!member) {
        return <MemberPending member={member} title={t("settings.items.members.label")} parent={MEMBERS} />;
    }

    return <MemberForm member={member} locked={lockReason(t, member, user)} />;
}
