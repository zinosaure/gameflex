// Route : /admin/members/<id> — la page d'un membre.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ButtonSection, saveState, useFormReply } from "../../bricks/ButtonSection.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { SaveSection } from "../../bricks/SaveSection.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SwitchRow } from "../../bricks/SwitchRow.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { useAutoSave } from "../../bricks/use-auto-save.js";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { isAdministrator } from "../../globals/accounts.js";
import { createUser, updateUser } from "../../libs/api.js";
import { useAuth } from "../../libs/data.jsx";
import { counted, dateTime } from "../../libs/format.js";
import { Form, FormButton, formContext, Ruleset, shownProblem as shownProblemOf } from "../../ui/Forms.jsx";
import SettingsPage, { openPath, useSettingsNavigation } from "../../settings/SettingsPage.jsx";
import { awaiting, day, handInvitation, invitationPath, lockReason, memberName, MemberPending, MEMBERS, MEMBERS_GUIDES, passwordState, ROLE_ADMIN, ROLE_USER,
    useMember } from "../Members.jsx";
import { toast } from "../../shell/Toasts.jsx";
import { passwordAccepted, refusalText } from "../../libs/password.js";

// UN MEMBRE (nouveau, ou existant) — le porteur, 2026-11-14 : « username, display name, role et password doivent être
// dans la même section » ; « rôle doit être en switch au lieu de selectbox » : son compte en UN groupe, le rôle en
// interrupteur (administrateur ou non), Enregistrer dans son encadré ; puis, d'un membre existant, ce qu'on en sait, sa double
// authentification et sa suspension. SES AUTRES GESTES SONT SOUS SA LIGNE DANS LA LISTE (Members.jsx, MemberLinks ; le porteur,
// 2026-12-29) : ses consoles, ses sauvegardes, son lien, le supprimer. `locked` : pourquoi ce compte ne se gère pas d'ici (root, son
// propre compte) — la page s'ouvre quand même, grisée, la raison dite dans l'aide du compte.
//
// LE MOT DE PASSE, LE MEMBRE LE CHOISIT (chantier 55 ; le porteur : « dans new member, password disabled car on va
// changer de méthode, les nouveaux membres vont rejoindre avec un lien d'invitation ») : sa ligne reste à sa place,
// grisée, et son aide dit où il en est (passwordState). Créé, le membre a un lien, montré sur sa page (Invitation.jsx).
//
// SON COMPTE EST UN FORMULAIRE : le nom affiché et le rôle attendent « Enregistrer » ensemble (le porteur, 2026-12-30 : « quand je
// change le rôle du membre ne propose pas le bouton Enregistrer »). Sa double authentification et sa suspension, chacune sa section
// sans bouton, partent au changement.
export function MemberForm({ member: given, locked = null }) {
    const { t, i18n } = useTranslation();
    const { back } = useSettingsNavigation();
    const navigate = useNavigate();
    const location = useLocation();
    // La réponse du serveur à un geste, qui remplace le membre donné par la page.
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
    const reply = useFormReply(values);
    const admin = isAdministrator(values.role_level);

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
    const changed = !editing || values.display_name !== member.display_name || values.role_level !== String(member.role_level);
    const givesPassword = !editing && !values.byLink;
    const invalid = Object.values(problems).some(Boolean) || (givesPassword && !passwordAccepted(values.password));
    // Un nouveau membre : ce qui manque encore, un champ à corriger, ou prêt (`#844`).
    const started = ["username", "display_name", "password"].some((name) => (values[name] || "").trim());
    const createState = pending ? t("submit.state.pending") : !started ? t("submit.memberCreate.idle") : invalid ? t("submit.state.broken") : t("submit.memberCreate.ready");

    const save = async () => {
        reply.clear();
        setPending(true);
        const payload = { display_name: values.display_name, role_level: parseInt(values.role_level, 10) };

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

        // Créé : son lien, tout de suite, à la place du formulaire.
        if (!editing && answer.item?.invitation?.code) {
            handInvitation(answer.item);
            navigate(invitationPath(answer.item), { replace: true, state: location.state });

            return;
        }
        // La liste se relit en s'ouvrant : elle montre le membre tel qu'enregistré.
        back(MEMBERS);
    };

    // LA SUSPENSION (`#852` ; le porteur, 2026-12-07 : « un switch pour activer/desactiver le compte. C'est comme le bloquer
    // sans pour autant le supprimer » ; le 2026-12-08 : dans sa propre section, avec une confirmation, et « compte suspendu
    // quand c'est l'admin qui le fait »). Suspendre demande la fenêtre de Skeleton : ses sessions et ses parties en cours
    // s'arrêtent, et la question répondue, elle part sans décompte. La lever attend le sien (`#1093`). L'un et l'autre répondent par un
    // toast, comme un interrupteur (`#845`). À la question annulée, l'interrupteur ne bouge pas.
    const confirm = useConfirm();
    const suspension = useAutoSave({
        saved: { on: Boolean(member?.suspended_at) },
        success: ({ on }) => t(on ? "members.suspendedToast" : "members.liftedToast", { name: memberName(member) }),
        onSave: async ({ on }) => {
            const answer = await updateUser(member.id, { suspended: on });
            answer.ok && setUpdated(answer.item);

            return answer;
        },
    });
    const askSuspend = (on) => (on
        ? confirm({ title: t("members.suspended"), message: t("members.suspendConfirm", { name: memberName(member) }), confirmLabel: t("members.suspendAction"),
            onConfirm: () => suspension.now({ on: true }) })
        : suspension.set({ on: false }));
    // Ce que dit l'interrupteur sous lui : depuis quand il est suspendu ; désactivé par le membre lui-même (`#853`), que lui
    // seul le réactive.
    const suspendNote = member && [member.suspended_at && t("members.suspendedSince", { at: dateTime(member.suspended_at, i18n.language) }),
        member.deactivated_at && t("members.deactivatedNote", { at: dateTime(member.deactivated_at, i18n.language) })].filter(Boolean).join(" ");

    return (
        <SettingsPage title={editing ? memberName(member) : t("members.create")} parent={editing ? openPath(MEMBERS, member.id) : MEMBERS} guides={MEMBERS_GUIDES}>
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
                            onChange={(on) => setValues((previous) => ({ ...previous, role_level: String(on ? ROLE_ADMIN : ROLE_USER) }))} />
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
                        <InfoRow label={t("members.signup")}
                            value={awaiting(member) ? t("members.signupPending") : t("members.signupDoneOn", { at: day(member.password_set_at, i18n.language) })} />
                        <InfoRow label={t("members.lastLogin")} value={member.last_login ? dateTime(member.last_login, i18n.language) : t("members.tokenNever")} />
                        <InfoRow label={t("members.connectionsLabel")} value={counted(t, "connections", member.connections || 0)} />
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
                            <InfoRow label={t("mfa.state")} value={t(member.mfa_enabled ? "mfa.on" : "mfa.off")} />
                            <SwitchRow id="mb-mfa" label={t("mfa.requireMember")} help={t("mfa.requireMemberHelp")} checked={values.required} disabled={Boolean(locked)}
                                onChange={(on) => set({ required: on })} />
                        </>
                    )}
                </SaveSection>
            )}
            {editing && (
                <Section title={t("members.suspendTitle")} help={locked || t("members.suspendSectionHelp")} sense="modify">
                    <Rows auto>
                        <SwitchRow id="mb-suspended" label={t("members.suspended")} help={t("members.suspendedHelp")} note={suspendNote || null}
                            checked={suspension.values.on} disabled={Boolean(locked)} onChange={askSuspend} />
                    </Rows>
                </Section>
            )}
        </SettingsPage>
    );
}

// /admin/members/<id> : la page d'un membre. Root et son propre compte s'ouvrent grisés, et disent pourquoi.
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
