import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { createUser } from "../../libs/api.js";
import { useAuth } from "../../libs/data.jsx";
import { focusElement, useScreenInput } from "../../libs/input.js";
import { passwordAccepted, refusalText } from "../../libs/password.js";
import { lastTabPath } from "../../libs/tabs.js";
import { Form, formContext, FormButton, FormButtons, NewPassword, Ruleset } from "../../ui/Forms.jsx";

// LE COMPTE ROOT NE FAIT QUE CRÉER L'ADMIN (chantier 94 ; le porteur : « le compte par défaut ne pourra lancer aucun jeu.
// Et la seule chose qu'il pourra faire c'est de créer un compte admin ») : entré au premier lancement (d'une page locale,
// sans mot de passe) ou avec son mot de passe (d'ici, pour récupérer), root ne voit que cette page — le service des
// comptes et le kernel lui refusent le reste.
//
// LA MISE EN PAGE EST CELLE DE LA CONNEXION ET DU LIEN D'UN COMPTE (Login.jsx, Join.jsx, `.login`) : « GameFlex », ce
// qu'il y a à faire, le nom, le mot de passe et sa jauge (NewPassword : la règle du service des comptes), sa
// confirmation, puis le bouton (« ••• » tant que ce n'est pas valable) ; à sa gauche, se déconnecter (FormButtons). Créé, l'admin est
// connecté : c'est avec lui qu'on joue et qu'on règle tout.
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

    useEffect(() => {
        focusElement(document.querySelector('[data-key="root-username"]'), true);
    }, []);

    useScreenInput({});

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

        if (session.ok) {
            navigate(lastTabPath(), { replace: true });
        } else {
            setRefusal(t("rootSetup.signInFailed"));
        }
    };

    return (
        <main className="login">
            <form className="d-flex flex-column gap-3" onSubmit={submit}>
                <h1 className="mb-0 fw-bold">GameFlex</h1>
                <div>
                    <h2 className="h4 mb-1">{t("rootSetup.title")}</h2>
                    <p className="text-body-secondary mb-0">{t("rootSetup.help")}</p>
                </div>
                <Form.Text name="username" context={form}
                    props={{ "data-nav": true, "data-key": "root-username", autoComplete: "username", placeholder: t("rootSetup.username"), "aria-label": t("rootSetup.username") }} />
                <NewPassword name="password" context={form}
                    props={{ "data-nav": true, "data-key": "root-password", autoComplete: "new-password", placeholder: t("rootSetup.password"), "aria-label": t("rootSetup.password") }} />
                <Form.Password name="confirm" context={form}
                    props={{ "data-nav": true, "data-key": "root-confirm", autoComplete: "new-password", placeholder: t("rootSetup.confirm"), "aria-label": t("rootSetup.confirm") }} />
                {refusal && <p className="small text-danger mb-0" role="alert">{refusal}</p>}
                <FormButtons split="25/75">
                    <FormButton bare id="root-signout" type="button" kind="other" label={t("rootSetup.signOut")} isReplaced onClick={logout} />
                    <FormButton bare id="root-submit" label={t("rootSetup.submit")} isReplaced={Boolean(username || values.password || values.confirm)} pending={pending}
                        disabled={!ready} />
                </FormButtons>
            </form>
        </main>
    );
}
