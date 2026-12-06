import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { firstLaunch, firstLaunchState } from "../../libs/api.js";
import { loadHostCapabilities } from "../../libs/capabilities.js";
import { useAuth } from "../../libs/data.jsx";
import { focusElement, useScreenInput } from "../../libs/input.js";
import { Form, formContext, FormButton } from "../../ui/Forms.jsx";
import MfaStep from "./MfaStep.jsx";

// LA CONNEXION DU LAUNCHER : une autre origine que la webapp, donc son propre
// jeton (`POST /api/v1/auth/login`, comme profile/auth/AuthContext.jsx). Ses deux champs sont ceux
// de Skeleton, comme la connexion de la webapp (profile/auth/Login.jsx : sans libellé, l'indication
// dans le champ). Son bouton est celui de tout formulaire (FormButton) : « ••• » tant qu'un des deux champs manque.
// UNE CONSOLE NE DEMANDE RIEN (GameFlex OS, chantier 93) : quand l'hôte le déclare (`ownerSignIn`), la page de la machine
// prend le jeton du propriétaire (GET /api/v1/device/token). LE PREMIER LANCEMENT NON PLUS (chantier 94) : tant qu'aucun
// admin n'existe, une page locale entre sur root sans mot de passe, le temps de le créer (RootSetup.jsx). Le formulaire
// ne paraît qu'ensuite.

export default function Login() {
    const { t } = useTranslation();
    const { login, adopt } = useAuth();
    const [values, setValues] = useState({ username: "", password: "" });
    const form = formContext(values, setValues);
    const { username, password } = values;
    const [error, setError] = useState("");
    const [pending, setPending] = useState(false);
    // LA DOUBLE AUTHENTIFICATION (chantier 80) : le bon mot de passe d'un compte qui l'a, ou à qui elle est imposée, rend
    // un second temps au lieu de la session (MfaStep.jsx).
    const [challenge, setChallenge] = useState(null);
    const [owner, setOwner] = useState(true);

    useEffect(() => {
        let cancelled = false;

        loadHostCapabilities().then(async (capabilities) => {
            const answer = capabilities.ownerSignIn ? await fetch("/api/v1/device/token", { cache: "no-store" }).catch(() => null) : null;
            const token = answer?.ok ? (await answer.json())?.token : null;
            const first = token ? null : await firstLaunchState();
            const session = token ? { access_token: token } : first?.item?.open ? (await firstLaunch()).item : null;

            if (cancelled) {
                return;
            }

            if (session?.access_token) {
                adopt(session);
            } else {
                setOwner(false);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [adopt]);

    useEffect(() => {
        if (!owner) {
            focusElement(document.querySelector('[data-key="login-user"]'), true);
        }
    }, [owner]);

    useScreenInput({});

    const submit = async (event) => {
        event.preventDefault();
        setPending(true);
        setError("");
        const result = await login(username, password);
        setPending(false);

        if (result.ok && result.item?.mfa) {
            setChallenge(result.item);
        } else if (!result.ok) {
            setError(result.status === 0 ? t("login.unreachable") : result.status === 403 && result.detail ? result.detail : t("login.refused"));
        }
    };

    if (owner) {
        return <main className="login" />;
    }

    if (challenge) {
        return (
            <main className="login">
                <MfaStep challenge={challenge} onSession={adopt} onCancel={(reason) => {
                    setChallenge(null);
                    setValues({ ...values, password: "" });
                    setError(reason);
                }} />
            </main>
        );
    }

    return (
        <main className="login">
            <form className="d-flex flex-column gap-3" onSubmit={submit}>
                <h1 className="mb-0 fw-bold">GameFlex</h1>
                <p className="text-body-secondary mb-2">{t("login.help")}</p>
                <Form.Text name="username" context={form}
                    props={{ "data-nav": true, "data-key": "login-user", autoComplete: "username", placeholder: t("login.username"), "aria-label": t("login.username") }} />
                <Form.Password name="password" context={form}
                    props={{ "data-nav": true, "data-key": "login-password", autoComplete: "current-password", placeholder: t("login.password"), "aria-label": t("login.password") }} />
                {/* Le refus, en une ligne de la couleur d'une erreur, sans encadré (plus d'alerte, le porteur, 2026-11-16). */}
                {error && <p className="small text-danger mb-0" role="alert">{error}</p>}
                <FormButton id="login-submit" label={t("login.submit")} isReplaced={Boolean(username || password)} pending={pending} disabled={!username || !password} />
            </form>
        </main>
    );
}
