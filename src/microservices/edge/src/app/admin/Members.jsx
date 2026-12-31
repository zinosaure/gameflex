// Route : /admin/members (la liste, `Members`) ; ce fichier tient aussi ce que les pages de settings/members/
// partagent. LES MEMBRES (admin/Members.jsx et api/users.js de la webapp ; 24-membres et 25-membre des modèles) : la
// liste paginée par le serveur, cherchée par nom, filtrée dans sa fenêtre (/admin/members, `?q=&admins=&players=&
// token=&page=&open=`) ; UN MEMBRE S'OUVRE SUR PLACE, SUR SES GESTES (MemberLinks, BandRow ; le porteur, 2026-12-29) : le
// modifier (/admin/members/<id>, son compte), ses consoles (…/<id>/consoles), ses sauvegardes (…/<id>/saves), ses données
// d'utilisation (…/<id>/usage), son lien, puis le supprimer ; on en crée un (/admin/members/new), en bas de la liste, dans
// « Plus ». SON MOT DE PASSE, IL LE CHOISIT (chantier 55) : l'administrateur reçoit un lien à lui envoyer, montré une fois
// (…/<id>/invitation), à la création, puis par « Nouveau lien » tant qu'il attend, par « Réinitialiser le mot de passe » une
// fois qu'il a rejoint. SON JETON N'EST PLUS ICI (le porteur,
// 2026-11-20 : « L'admin peut contrôler les accès aux consoles. C'est pour cette raison que ça ne sert à rien l'accès au
// token ») : chacun gère ses connexions dans Mon compte › GameFlex FE (chantier 90, puis 107 :
// account/GameflexFe.jsx). Root et son propre compte ne se gèrent pas ici : leurs pages s'ouvrent grisées, et
// disent pourquoi.

import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router-dom";
import { AccountName } from "../bricks/AccountName.jsx";
import { BandRow } from "../bricks/BandRow.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { Listing } from "../bricks/Listing.jsx";
import { Loading } from "../bricks/Loading.jsx";
import { MultiSelectRow } from "../bricks/MultiSelectRow.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { PlaceholderRow } from "../bricks/PlaceholderRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { SaveSection } from "../bricks/SaveSection.jsx";
import { Section } from "../bricks/Section.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";
import { atUsername, isAdministrator } from "../globals/accounts.js";
import { deleteUser, fetchMfaPolicy, listUsers, newMemberLink, resetMember, resetMemberMfa, setMfaPolicy } from "../libs/api.js";
import { useAuth, useData } from "../libs/data.jsx";
import { counted, dateTime, day } from "../libs/format.js";
import { toast } from "../shell/Toasts.jsx";
import SettingsPage, { NotFound, useOpenRow, useQueryState, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { pill } from "../bricks/Pill.jsx";

export const ROLE_ROOT = 0;
export const ROLE_ADMIN = 1;
export const ROLE_USER = 2;
export const PAGE_SIZE = 10;
export const GRANT_ALL = "*";
export const GRANT_RETRO = "retro";
export const MEMBERS = "/admin/members";
// Le guide des membres, en bas de chacune de leurs pages : créer un compte, et le garder sûr.
export const MEMBERS_GUIDES = [["install", "6-sign-in"], ["remoteAccess", "keep-it-safe"]];

export { day };

// LE MOT DE PASSE D'UN MEMBRE, CE QU'IL EN EST (chantier 55) : l'aide de sa ligne « Mot de passe », la même sur les deux
// pages — un nouveau membre le choisira par son lien ; un membre l'a choisi tel jour, ou l'attend, avec son lien (jusqu'à
// quand, créé par qui) ou sans lien valable.
export const awaiting = (member) => !member.password_set_at;

// LA LIGNE D'UN MEMBRE (le porteur, 2026-11-20 : « @username • signup (in)completed • token (de)activated ») : son
// identifiant, où en est son inscription, et si son jeton vaut.
// « @identifiant • inscription en attente », sinon « @identifiant • jeton activé / désactivé » (un listing : « a • b »).
// Suspendu par un administrateur (`#852`), ou désactivé par lui-même (`#853`) : c'est ce que dit sa ligne, avant le reste.
export const memberSummary = (t, member) => [atUsername(member.username), member.suspended_at ? pill(t("members.stateSuspended"), "danger")
    : member.deactivated_at ? pill(t("members.stateDeactivated"), "warning") : awaiting(member) ? pill(t("members.passwordPending"), "warning")
        : member.connections ? pill(counted(t, "connections", member.connections), "success") : pill(t("members.noConnectionShort"), "secondary")];
export const passwordState = (t, language, member) => {
    if (!member) {
        return t("members.passwordByLink");
    }

    if (!awaiting(member)) {
        return t("members.passwordChosen", { at: day(member.password_set_at, language) });
    }
    const link = member.invitation;

    return link
        ? [t("members.passwordPending"), t("members.passwordLink", { at: dateTime(link.expires_at, language), by: link.created_by ? atUsername(link.created_by) : "—" })]
        : [t("members.passwordPending"), t("members.passwordNoLink")];
};

// LE LIEN QU'ON VIENT DE CRÉER, remis à la page qui le montre (members/Invitation.jsx) : il ne passe ni par l'adresse ni par l'historique, et ne
// se reprend qu'une fois. La page rend `null` quand il n'y en a pas (rechargée) : il ne se revoit pas.
let handed = null;
export const handInvitation = (member) => {
    handed = { member: { ...member, invitation: undefined }, invitation: member.invitation };
};
export const takeInvitation = (memberId) => {
    const found = handed && String(handed.member.id) === memberId ? handed : null;
    handed = null;

    return found;
};
export const invitationPath = (member) => `${MEMBERS}/${member.id}/invitation`;

// Les droits du compte en cases du formulaire, et retour (« * » quand tout est coché).
export const grantsToForm = (grants, streamexIds, remoteplayIds) => {
    const granted = grants || [];
    const all = granted.includes(GRANT_ALL);

    return {
        retro: all || granted.includes(GRANT_RETRO),
        streamex: all ? streamexIds : streamexIds.filter((id) => granted.includes(id)),
        remoteplay: all ? remoteplayIds : remoteplayIds.filter((id) => granted.includes(id)),
    };
};
export const formToGrants = (values, streamexIds,
    remoteplayIds) => (values.retro && streamexIds.every((id) => values.streamex.includes(id)) && remoteplayIds.every((id) => values.remoteplay.includes(id))
    ? [GRANT_ALL]
    : [...(values.retro ? [GRANT_RETRO] : []), ...streamexIds.filter((id) => values.streamex.includes(id)), ...remoteplayIds.filter((id) => values.remoteplay.includes(id))]);

// UN MEMBRE PAR SON IDENTIFIANT, pour une page ouverte par un lien direct ou relue : la route des comptes ne se
// cherche pas par identifiant (username, display_name, role_level seulement) ; ses pages vont dans l'ordre
// des identifiants, 100 par 100 — on s'arrête à la page qui le dépasse.
export async function findMember(id) {
    const wanted = Number(id);

    for (let page = 1; page < 1000; page += 1) {
        const answer = await listUsers({ page, itemsPerPage: 100 });
        const items = answer.ok ? answer.items || [] : [];
        const found = items.find((member) => member.id === wanted);

        if (found || !answer.ok || items.length < 100 || items[items.length - 1].id > wanted) {
            return found || null;
        }
    }

    return null;
}

// Le nom d'un membre, partout où il se dit (son titre, le fil d'Ariane, une confirmation).
export const memberName = (member) => member.display_name || member.username;

// Pourquoi ce compte ne se gère pas d'ici (root, son propre compte), ou rien. LA RAISON EST L'AIDE DU PREMIER GROUPE
// de la page grisée (le compte, le détail du jeton, le rétro) — plus une alerte en tête (le porteur, 2026-11-16 :
// « retirer les alerts »).
export const lockReason = (t, member, user) => (member.role_level === ROLE_ROOT ? t("members.rootLocked") : member.id === user?.id ? t("members.ownLocked") : null);

// UN MEMBRE D'UNE PAGE (la sienne, celles de son jeton, de ses consoles, de ses sauvegardes) : celui que la page d'avant a
// passé, aussitôt, puis relu — la page de son jeton, ouverte de la sienne, a pu le changer, et le retour ne rapporte que
// l'état d'avant ; un lien direct ou un rechargement n'a que la relecture. `undefined` tant qu'il se lit, `false`
// introuvable.
export function useMember(memberId) {
    const location = useLocation();
    const passed = location.state?.member;
    const [member, setMember] = useState(() => (passed && String(passed.id) === memberId ? passed : undefined));

    useEffect(() => {
        let cancelled = false;
        findMember(memberId).then((found) => !cancelled && setMember((current) => found || (current === undefined ? false : current)));

        return () => {
            cancelled = true;
        };
    }, [memberId]);

    return member;
}

// Ce qu'une page d'un membre montre tant qu'il se lit (un mot seul, sans titre : rien encore n'en mérite un), ou
// quand il n'existe plus.
export function MemberPending({ member, title, parent }) {

    return (
        <SettingsPage title={title} parent={parent} guides={MEMBERS_GUIDES}>
            {member === undefined ? <Section><Loading /></Section> : <NotFound />}
        </SettingsPage>
    );
}

// Une page d'un membre (ses consoles, ses sauvegardes), ouverte de sa ligne : B y ramène, et le fil d'Ariane le nomme, même par un lien
// direct. `render(member, locked)` : son contenu. `under` : la page d'un membre dont celle-ci dépend
// (`["usage", son titre]` : ses parties, sous ses données d'utilisation), qui devient le retour.
export function MemberSubPage({ title, render, needs = () => true, under = null }) {
    const { t } = useTranslation();
    const { memberId } = useParams();
    const { user } = useAuth();
    const member = useMember(memberId);
    const own = `${MEMBERS}/${memberId}`;
    const parent = under ? `${own}/${under[0]}` : own;

    if (!member || !needs(member)) {
        return <MemberPending member={member} title={title} parent={parent} />;
    }

    return (
        <SettingsPage title={title} parent={parent} levels={under ? { [own]: memberName(member), [parent]: under[1] } : { [own]: memberName(member) }}>
            {render(member, lockReason(t, member, user))}
            <GuideSection guides={MEMBERS_GUIDES} />
        </SettingsPage>
    );
}

// LES GESTES D'UN MEMBRE, SOUS SA LIGNE (BandRow ; le porteur, 2026-12-29) : le modifier, ses consoles, ses sauvegardes, ses données
// d'utilisation, son lien tant qu'il attend ; puis ce qui ne se défait pas. Root et son propre compte ne se gèrent pas d'ici : ce qui les
// changerait est grisé, sa raison dessous. SON MOT DE PASSE (chantier 55) : un nouveau lien tant qu'il attend (l'ancien ne vaut plus ; sans
// question : rien ne se perd) ; une fois rejoint, le réinitialiser. SA DOUBLE AUTHENTIFICATION (chantier 80) : l'effacer, téléphone et
// codes de secours perdus.
function MemberLinks({ member, onChanged, onRemoved }) {
    const { t } = useTranslation();
    const { user } = useAuth();
    const { open } = useSettingsNavigation();
    const [running, setRunning] = useState(null);
    const locked = lockReason(t, member, user);
    const page = (path, key) => () => open(`${MEMBERS}/${member.id}${path}`, key, { member });

    const act = async (gesture, call) => {
        setRunning(gesture);
        const answer = await call(member.id);
        setRunning(null);

        return answer;
    };
    const link = async (gesture, call, done) => {
        const answer = await act(gesture, call);

        if (!answer.ok || !answer.item?.invitation?.code) {
            toast(answer.detail || t("settings.actionFailed"), "danger");

            return;
        }
        toast(t(done, { name: memberName(answer.item) }), "success");
        handInvitation(answer.item);
        // Réinitialisé, il attend : c'est cette ligne qui l'aura au retour.
        open(invitationPath(member), "mb-new-link");
    };
    const forgetMfa = async () => {
        const answer = await act("mb-mfa-reset", resetMemberMfa);

        toast(answer.ok ? t("mfa.resetToast", { name: memberName(member) }) : answer.detail || t("settings.actionFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            onChanged(answer.item);
        }
    };
    const remove = async () => {
        const answer = await act("mb-delete", deleteUser);

        toast(answer.ok ? t("members.deleted", { name: memberName(member) }) : answer.detail || t("members.deleteFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            onRemoved();
        }
    };

    return (
        <>
            <NavRow id="mb-edit" label={t("edit")} help={locked || t("members.editHelp")} onOpen={page("", "mb-edit")} />
            <NavRow id="mb-consoles" label={t("members.consolesTitle")} help={t(isAdministrator(member.role_level) ? "members.consolesAdmin" : "members.consolesRowHelp")}
                onOpen={page("/consoles", "mb-consoles")} />
            <NavRow id="mb-saves" label={t("members.saves")} help={t("members.savesRowHelp")} onOpen={page("/saves", "mb-saves")} />
            <NavRow id="mb-usage" label={t("usage.memberTitle")} help={t("usage.memberRowHelp")} onOpen={page("/usage", "mb-usage")} />
            {awaiting(member) ? (
                <NavRow id="mb-new-link" label={t("members.newLink")} help={t("members.newLinkHelp")} opens="action" icon="bi-link-45deg" pending={running === "mb-new-link"}
                    onOpen={() => link("mb-new-link", newMemberLink, "members.newLinkToast")} />
            ) : (
                <DangerRow id="mb-reset" opens="confirm" label={t("members.resetTitle")} help={locked || t("members.resetHelp")} disabled={Boolean(locked)} pending={running === "mb-reset-ask"}
                    question={t("members.resetConfirm", { name: memberName(member) })} onConfirm={() => link("mb-reset-ask", resetMember, "members.resetToast")} />
            )}
            <DangerRow id="mb-mfa-reset" opens="confirm" label={t("mfa.resetTitle")} help={locked || t(member.mfa_enabled ? "mfa.resetHelp" : "mfa.resetNothing")}
                disabled={Boolean(locked) || !member.mfa_enabled} pending={running === "mb-mfa-reset"} question={t("mfa.resetConfirm", { name: memberName(member) })} onConfirm={forgetMfa} />
            <DangerRow id="mb-delete" label={t("members.deleteTitle")} help={locked || t("members.deleteHelp")} disabled={Boolean(locked)} pending={running === "mb-delete"}
                question={t("members.deleteConfirm", { name: memberName(member) })} onConfirm={remove} />
        </>
    );
}

// CE QU'UN COMPTE PEUT LANCER, écrit UNE fois pour un membre et pour un accès délivré (chantier 66 ; le porteur, 2026-11-19 : « un
// interrupteur pour tous les rétros, chaque console streamex et remoteplay PS4 et PS5 (comme dans Settings/membres/accès aux consoles) ») :
// tout le rétro d'un interrupteur ; les consoles récentes et les consoles Remote Play, plusieurs à la fois (MultiSelectRow ; le porteur,
// 2026-12-29). AU CHANGEMENT, AVEC UN TOAST (`#845`) : les autres consoles partent telles qu'elles sont enregistrées (`save(grants)` →
// {ok, detail}). `all` : tout allumé et grisé (un administrateur) ; `locked` : la raison d'une page grisée.
export function ConsoleGrantsSection({ id, grants, all = false, locked = null, help, save }) {
    const { t } = useTranslation();
    const { consoles } = useData();
    const streamex = (consoles || []).filter((entry) => entry.method === "streamex");
    const remoteplay = (consoles || []).filter((entry) => entry.method === "remoteplay");
    const ids = (entries) => entries.map((entry) => entry.id);
    const [savedGrants, setSavedGrants] = useState(all ? [GRANT_ALL] : grants);
    const greyed = all || Boolean(locked) || consoles === null;

    const saveGrants = async (values) => {
        const asked = formToGrants(values, ids(streamex), ids(remoteplay));
        const answer = await save(asked);

        if (answer.ok) {
            setSavedGrants(asked);
        }

        return answer;
    };
    const several = (kind, entries, label, rowHelp, values, set) => entries.length > 0 && (
        <MultiSelectRow id={`${id}-${kind}`} label={label} help={rowHelp} options={entries.map((entry) => ({ value: entry.id, label: entry.name }))} value={values[kind]}
            none={t("filters.noneFeminine")}
            disabled={greyed} onChange={(next) => set({ [kind]: next })} />
    );

    return (
        <SaveSection id={`${id}-grants`} title={t("catalog.filters.consoles")} help={[locked, help].filter(Boolean).join(" ")} saved={grantsToForm(savedGrants, ids(streamex), ids(remoteplay))}
            disabled={greyed} onSave={saveGrants}>
            {(values, set) => (
                <>
                    <SwitchRow id={`${id}-retro-on`} label={t("members.consolesRetro")} help={t("members.consolesRetroHelp")} checked={values.retro} disabled={greyed}
                        onChange={(retro) => set({ retro })} />
                    {several("streamex", streamex, t("tab.streamex"), t("members.consolesStreamexHelp"), values, set)}
                    {several("remoteplay", remoteplay, t("tab.remoteplay"), t("members.consolesRemoteplayHelp"), values, set)}
                </>
            )}
        </SaveSection>
    );
}

// Route : /admin/members — LA LISTE (24-membres, 41-membres des modèles) : « Les membres » — Listing (bricks/), que le SERVEUR feuillette
// (`total`) : la recherche et son filtre accolé, le nombre trouvé, les membres de la page, leur pagination ; le temps
// d'une lecture, autant de lignes fantômes que de membres montrés (une page à la première) ; puis « Plus » : « Nouveau
// membre » (le porteur, 2026-11-14 : « le bouton "new member" doit être dans section more, plus bas. Et enlever la section
// filtre. »). Une ligne : son nom, le badge vert d'un administrateur, « @identifiant » dessous — sans le rôle ; elle s'ouvre sur ses gestes.
//
// SES FILTRES, sous la recherche (Listing ; le porteur : « Puis on doit avoir la possibilité de trier par token enabled et par
// utilisateur qui ont validé leur invitation. ») : les deux rôles (les administrateurs, root compris ; les joueurs), le jeton activé —
// chacun s'applique aussitôt et va dans l'adresse ; rien de coché veut dire tous, des rôles cochés s'additionnent, le jeton
// restreint encore, et « Invitation validée » aussi : ceux qui ont choisi leur mot de passe par leur lien (chantier 55,
// `password_set_at`, que le serveur cherche).
export default function Members() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const { row, turn, close } = useOpenRow();
    // IMPOSÉE À TOUT LE SERVEUR (chantier 80) : un serveur seulement — le téléphone répond 404, et la section n'existe
    // pas chez lui (une capacité de l'hôte, la seule exception à « désactivé plutôt que caché »).
    const [policy, setPolicy] = useState(null);
    useEffect(() => {
        fetchMfaPolicy().then((answer) => setPolicy(answer.ok ? Boolean(answer.item?.required_all) : null));
    }, []);
    const changePolicy = async ({ all }) => {
        const answer = await setMfaPolicy(all);

        if (answer.ok) {
            setPolicy(Boolean(answer.item?.required_all));
        }

        return answer;
    };
    const [read, update] = useQueryState();
    const search = read("q") || "";
    const filters = { admins: read("admins") === "1", players: read("players") === "1", token: read("token") === "1", invited: read("invited") === "1" };
    const page = Math.max(1, Number(read("page")) || 1);
    const [items, setItems] = useState([]);
    const [count, setCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const filterKey = `${search}|${filters.admins}|${filters.players}|${filters.token}|${filters.invited}`;
    const lastFilter = useRef(null);
    const request = useRef(0);
    const setPage = (next) => turn(next > 1 ? next : null);

    // La recherche du serveur : un groupe par champ cherché, chacun avec le filtre de rôle et celui de l'invitation
    // (`password_set_at` connu) ; le jeton à part (`tokenEnabled`), le serveur le joint à ses comptes.
    // `quiet` : relue après un geste, sans les lignes fantômes.
    const fetchPage = async (target, quiet = false) => {
        const ticket = ++request.current;
        setLoading(!quiet);
        const needle = search.trim();
        const levels = [...(filters.admins ? [ROLE_ROOT, ROLE_ADMIN] : []), ...(filters.players ? [ROLE_USER] : [])];
        const level = levels.length > 0 && levels.length < 3 ? { role_level: { in: levels } } : null;
        const restrict = level || filters.invited ? { ...level, ...(filters.invited ? { password_set_at: { not_null: true } } : null) } : null;
        const groups = needle ? [{ username: { like: needle }, ...restrict }, { display_name: { like: needle }, ...restrict }] : restrict ? [restrict] : [];
        const answer = await listUsers({ page: target, itemsPerPage: PAGE_SIZE, search: groups.length ? JSON.stringify(groups) : "", tokenEnabled: filters.token });

        if (ticket !== request.current) {
            return;
        }
        setLoading(false);

        if (answer.ok) {
            const total = answer.pagination?.count ?? (answer.items || []).length;
            setItems(answer.items || []);
            setCount(total);

            // Une page de l'adresse au-delà de la dernière (un membre supprimé depuis) : la dernière.
            if (!(answer.items || []).length && target > 1 && total > 0) {
                setPage(Math.ceil(total / PAGE_SIZE));
            }
        } else {
            toast(answer.detail || t("settings.loadFailed"), "danger");
        }
    };

    // Une lettre tapée ou un filtre posé relit un instant après ; une page, aussitôt.
    useEffect(() => {
        const delay = lastFilter.current === null || lastFilter.current === filterKey ? 0 : 300;
        lastFilter.current = filterKey;
        const timer = setTimeout(() => fetchPage(page), delay);

        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filterKey, page]);

    const active = Object.values(filters).filter(Boolean).length;
    // Un filtre, plusieurs choix à la fois ; aucun, tous les membres.
    const filterOf = (key, names, label, help) => (
        <MultiSelectRow id={`mf-${key}`} label={label} help={help} none={t("filters.all")} value={names.filter((name) => filters[name])}
            options={names.map((name) => ({ value: name, label: t(`members.filters.${name}`), help: t(`members.filters.${name}Help`) }))}
            onChange={(next) => update({ ...Object.fromEntries(names.map((name) => [name, next.includes(name) ? 1 : null])), page: null })} />
    );
    // Un membre changé reprend sa ligne ; supprimé, il la quitte, et la page se complète.
    const changed = (member) => setItems((current) => current.map((one) => (one.id === member.id ? member : one)));
    const removed = (member) => {
        close();
        setItems((current) => current.filter((one) => one.id !== member.id));
        fetchPage(page, true);
    };

    return (
        <SettingsPage title={t("settings.items.members.label")}>
            <Section title={t("members.listTitle")} help={t("members.listHelp")} sense="info">
                <Listing items={items} total={count} loading={loading} pageSize={PAGE_SIZE} page={page} onPage={setPage}
                    search={search} onSearch={(q) => update({ q: q || null, page: null })} placeholder={t("members.searchPlaceholder")} searchKey="mb-search"
                    filterCount={active} filters={[
                        { key: "roles", rows: filterOf("roles", ["admins", "players"], t("members.filterRoles"), t("members.filterRolesHelp")) },
                        { key: "account", rows: filterOf("account", ["token", "invited"], t("members.accountTitle"), t("members.filterAccountHelp")) },
                    ]}
                    found={t("members.found", { count })} empty={t(active > 0 ? "members.noMatch" : "members.empty")} noMatch={t("members.noMatch")} placeholderRow={() => <PlaceholderRow />}
                    render={(member) => (
                        <BandRow key={member.id} id={`mb-${member.id}`} label={<AccountName name={memberName(member)} admin={isAdministrator(member.role_level)} />}
                            help={memberSummary(t, member)} {...row(member.id)}>
                            <MemberLinks member={member} onChanged={changed} onRemoved={() => removed(member)} />
                        </BandRow>
                    )} />
            </Section>
            {policy !== null && (
                <SaveSection id="mb-mfa" title={t("mfa.serverTitle")} help={t("mfa.serverHelp")} saved={{ all: policy }} onSave={changePolicy}
                    success={({ all }) => t(all ? "mfa.allRequiredToast" : "mfa.allFreedToast")}>
                    {(values, set) => <SwitchRow id="mb-mfa-all" label={t("mfa.requireAll")} help={t("mfa.requireAllHelp")} checked={values.all} onChange={(all) => set({ all })} />}
                </SaveSection>
            )}
            <Section title={t("more")} help={t("members.createSectionHelp")} sense="add">
                <Rows>
                    <NavRow id="mb-create" label={t("members.create")} help={t("members.createHelp")} onOpen={() => open(`${MEMBERS}/new`, "mb-create")} />
                </Rows>
            </Section>
            <GuideSection guides={MEMBERS_GUIDES} />
        </SettingsPage>
    );
}
