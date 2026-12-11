import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ButtonSection } from "../../bricks/ButtonSection.jsx";
import { PageHeader } from "../../bricks/PageHeader.jsx";
import { createUser, returnToAppHome } from "../../libs/api.js";
import { brandName, capabilities } from "../../libs/capabilities.js";
import { useAuth } from "../../libs/data.jsx";
import { useScreenInput } from "../../libs/input.js";
import { ButtonPlace } from "../../libs/ui.js";
import { passwordAccepted, refusalText } from "../../libs/password.js";
import { lastTabPath } from "../../libs/tabs.js";
import { Form, formContext, FormButton, NewPassword, Ruleset } from "../../ui/Forms.jsx";

// OUVERTE DEPUIS LA PAGE D'UNE MACHINE GAMEFLEX OS, SUR UN TÉLÉPHONE (`#952` ; le porteur, 2026-12-10 : « sur MB du coup, il
// faut seulement faire créer l'administrateur […] pas de possibilité d'ouvrir Gameflex OS sur téléphone ») : la page de
// l'OS le dit dans l'adresse (`?return=app`) ; créé, l'administrateur n'entre pas dans GameFlex, le téléphone revient à
// la page de l'OS (MainActivity, `osReturnOrigin`). À la télé, il entre dans GameFlex : on y joue.
export const RETURN_TO_APP = "return=app";

// LE COMPTE ROOT NE FAIT QUE CRÉER L'ADMIN (chantier 94 ; le porteur : « le compte par défaut ne pourra lancer aucun jeu.
// Et la seule chose qu'il pourra faire c'est de créer un compte admin ») : entré au premier lancement (d'une page locale,
// sans mot de passe) ou avec son mot de passe (d'ici, pour récupérer), root ne voit que cette page — le service des
// comptes et le kernel lui refusent le reste.
//
// LA MISE EN PAGE EST CELLE DE LA CONNEXION ET DU LIEN D'UN COMPTE (Login.jsx, Join.jsx, `.login`) : « GameFlex », ce
// qu'il y a à faire, le nom, le mot de passe et sa jauge (NewPassword : la règle du service des comptes), sa
// confirmation, puis le bouton (« ••• » tant que ce n'est pas valable). Créé, l'admin est connecté : c'est avec lui qu'on
// joue et qu'on règle tout.
//
// LE RETOUR EN HAUT, COMME DANS LES RÉGLAGES (`#953` ; le porteur, 2026-12-10 : « retire le bouton retour dans le
// FormButton et met le bouton retour en haut comme pour les pages settings. D'ailleurs le bouton retour ne fonctionnait
// pas ») : c'était « Se déconnecter », qui au premier lancement reconnecte root aussitôt — la page restait. Dans une
// application (la fenêtre de la machine, le téléphone), il revient à son accueil ; dans un navigateur, il déconnecte —
// root entré par son mot de passe, pour récupérer, en sort.
export default function RootSetup() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { login, logout } = useAuth();
    const [values, setValues] = useState({ username: "", password: "", confirm: "" });
    const [pending, setPending] = useState(false);
    const [refusal, setRefusal] = useState("");
    const form = formContext(values, setValues, {
        confirm: (data) => (data.confirm && data.confirm !== data.password ? Ruleset.isInvalid(t("settings.passwordMismatch")) : null),
    });
    const username = values.username.trim();
    const ready = Boolean(username) && passwordAccepted(values.password) && values.confirm === values.password;

    const host = capabilities();
    const appHome = Boolean(host.appHome || host.appHomeLink);
    const back = () => (appHome ? returnToAppHome(host) : logout());
    // LE FIL D'ARIANE DES PAGES DE CONFIGURATION (#960 ; le porteur, 2026-12-10, sur la capture de cette page : « Juste
    // rajoute la fil d'Ariane sur toutes les pages du config. Ça doit être GameFlex OS / ... ») : dans une application,
    // son accueil — l'accueil de GameFlex OS d'où le téléphone ou la télé l'a ouverte —, nommé comme elle, et qui y
    // ramène comme le retour. Dans un navigateur, il n'y a pas de page au-dessus : pas de fil.
    const trail = appHome ? [{ label: brandName(host.edition), to: "/", onOpen: back }] : [];

    useScreenInput({ back });

    const submit = async (event) => {
        event.preventDefault();

        if (!ready || pending) {
            return;
        }
        setPending(true);
        setRefusal("");
        const created = await createUser({ username, display_name: username, password: values.password, role_level: 1 });

        if (!created.ok) {
            setPending(false);
            setRefusal(refusalText(t, created) || t("rootSetup.failed"));

            return;
        }
        const session = await login(username, values.password);
        setPending(false);

        if (session.ok && appHome && window.location.search.includes(RETURN_TO_APP)) {
            returnToAppHome(host);
        } else if (session.ok) {
            navigate(lastTabPath(), { replace: true });
        } else {
            setRefusal(t("rootSetup.signInFailed"));
        }
    };

    return (
        <main className="login">
            <form className="d-flex flex-column gap-3" onSubmit={submit}>
                {/* Le rond du retour aux couleurs des Réglages (primary), comme leurs pages ; le titre de la page à côté de
                    lui, comme elles (#959 ; le porteur, 2026-12-10, la capture de cette page : « GameFlex » barré). */}
                <ButtonPlace.Provider value="settings">
                    <PageHeader title={t("rootSetup.title")} onBack={back} trail={trail} />
                </ButtonPlace.Provider>
                <p className="text-body-secondary mb-0">{t("rootSetup.help")}</p>
                <Form.Text name="username" context={form}
                    props={{ "data-nav": true, "data-key": "root-username", autoComplete: "username", placeholder: t("rootSetup.username"), "aria-label": t("rootSetup.username") }} />
                <NewPassword name="password" context={form}
                    props={{ "data-nav": true, "data-key": "root-password", autoComplete: "new-password", placeholder: t("rootSetup.password"), "aria-label": t("rootSetup.password") }} />
                <Form.Password name="confirm" context={form}
                    props={{ "data-nav": true, "data-key": "root-confirm", autoComplete: "new-password", placeholder: t("rootSetup.confirm"), "aria-label": t("rootSetup.confirm") }} />
                <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.rootSetup.ready") : t("submit.rootSetup.idle")}
                    reply={refusal ? { tone: "failed", text: refusal } : null}>
                    <FormButton id="root-submit" label={t("rootSetup.submit")} isReplaced={Boolean(username || values.password || values.confirm)} pending={pending}
                        disabled={!ready} />
                </ButtonSection>
            </form>
        </main>
    );
}
