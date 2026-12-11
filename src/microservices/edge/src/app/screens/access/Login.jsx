import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection } from "../../bricks/ButtonSection.jsx";
import { firstLaunch, firstLaunchState, loginCode } from "../../libs/api.js";
import { loadHostCapabilities } from "../../libs/capabilities.js";
import { useAuth } from "../../libs/data.jsx";
import { useScreenInput } from "../../libs/input.js";
import { Form, formContext, FormButton } from "../../ui/Forms.jsx";
import MfaStep from "./MfaStep.jsx";
import ReactivateStep from "./ReactivateStep.jsx";

// LA CONNEXION DU LAUNCHER : une autre origine que la webapp, donc son propre
// jeton (`POST /api/v1/auth/login`, comme profile/auth/AuthContext.jsx). Ses deux champs sont ceux
// de Skeleton, comme la connexion de la webapp (profile/auth/Login.jsx : sans libellé, l'indication
// dans le champ). Son bouton est celui de tout formulaire (FormButton) : « ••• » tant qu'un des deux champs manque.
// UNE CONSOLE NE DEMANDE RIEN (GameFlex OS, chantier 93) : quand l'hôte le déclare (`ownerSignIn`), la page de la machine
// prend le jeton du propriétaire (GET /api/v1/device/token). LE PREMIER LANCEMENT NON PLUS (chantier 94) : tant qu'aucun
// admin n'existe, une page locale entre sur root sans mot de passe, le temps de le créer (RootSetup.jsx). Le formulaire
// ne paraît qu'ensuite.
// LE CODE À LA PLACE DU MOT DE PASSE (`#914`) : un lien sous le champ du mot de passe le remplace par celui du code de
// la double authentification, même formulaire, même bouton (`POST /api/v1/auth/login/code`). Après trois codes refusés,
// la page revient au nom ; le service compte aussi ces échecs (l'attente d'aujourd'hui, et la fermeture au 20e).

// codeTries — les codes refusés après lesquels la page revient au nom.
const codeTries = 3;

export default function Login() {
    const { t } = useTranslation();
    const { login, adopt } = useAuth();
    const [values, setValues] = useState({ username: "", password: "", code: "" });
    const form = formContext(values, setValues);
    const { username, password } = values;
    const [withCode, setWithCode] = useState(false);
    const [codeFailures, setCodeFailures] = useState(0);
    const secret = withCode ? values.code.trim() : password;
    const [error, setError] = useState("");
    const [pending, setPending] = useState(false);
    // LA DOUBLE AUTHENTIFICATION (chantier 80) : le bon mot de passe d'un compte qui l'a, ou à qui elle est imposée, rend
    // un second temps au lieu de la session (MfaStep.jsx). UN COMPTE QUE SON MEMBRE A DÉSACTIVÉ (`#853`) : après le mot de
    // passe et le code, la question « Réactiver mon compte ? » (ReactivateStep.jsx).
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

    useScreenInput({});

    const switchMode = (event) => {
        event.preventDefault();
        setWithCode(!withCode);
        setCodeFailures(0);
        setValues({ ...values, password: "", code: "" });
        setError("");
    };

    const submitCode = async () => {
        const result = await loginCode(username, secret);
        setPending(false);

        if (result.ok && result.item?.reactivate) {
            setChallenge(result.item);
        } else if (result.ok && result.item?.access_token) {
            adopt(result.item);
        } else if (result.status === 0) {
            setError(t("login.unreachable"));
        } else if (result.status === 429) {
            setError(t("mfa.tooMany"));
        } else if (result.status === 403 && result.detail) {
            setError(result.detail);
        } else if (codeFailures + 1 >= codeTries) {
            setCodeFailures(0);
            setValues({ ...values, username: "", code: "" });
            setError(t("login.codeRestart"));
        } else {
            setCodeFailures(codeFailures + 1);
            setValues({ ...values, code: "" });
            setError(t("login.codeRefused"));
        }
    };

    const submit = async (event) => {
        event.preventDefault();
        setPending(true);
        setError("");
        if (withCode) {
            await submitCode();

            return;
        }
        const result = await login(username, password);
        setPending(false);

        if (result.ok && (result.item?.mfa || result.item?.reactivate)) {
            setChallenge(result.item);
        } else if (!result.ok) {
            setError(result.status === 0 ? t("login.unreachable") : result.status === 403 && result.detail ? result.detail : t("login.refused"));
        }
    };

    if (owner) {
        return <main className="login" />;
    }

    if (challenge) {
        const cancel = (reason) => {
            setChallenge(null);
            setValues({ ...values, password: "" });
            setError(reason);
        };

        return (
            <main className="login">
                {challenge.reactivate ? <ReactivateStep challenge={challenge} onSession={adopt} onCancel={cancel} />
                    : <MfaStep challenge={challenge} onSession={adopt} onNext={setChallenge} onCancel={cancel} />}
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
                {withCode ? (
                    <Form.Text name="code" context={form}
                        props={{ "data-nav": true, "data-key": "login-code", autoComplete: "one-time-code", inputMode: "numeric", placeholder: t("login.code"), "aria-label": t("login.code") }} />
                ) : (
                    <Form.Password name="password" context={form}
                        props={{ "data-nav": true, "data-key": "login-password", autoComplete: "current-password", placeholder: t("login.password"), "aria-label": t("login.password") }} />
                )}
                <a href="#" role="button" className="small align-self-start" data-nav data-key="login-mode" onClick={switchMode}>
                    {t(withCode ? "login.withPassword" : "login.withCode")}
                </a>
                {/* Le refus, sans encadré (plus d'alerte, le porteur, 2026-11-16), dans le texte du bouton : la croix rouge, puis la
                    raison (`#917`). */}
                <ButtonSection state={pending ? t("submit.state.pending") : username && secret ? t("submit.login.ready") : t(withCode ? "submit.loginCode.idle" : "submit.login.idle")}
                    reply={error ? { tone: "failed", text: error } : null}>
                    <FormButton id="login-submit" label={t("login.submit")} isReplaced={Boolean(username || secret)} pending={pending} disabled={!username || !secret} />
                </ButtonSection>
            </form>
        </main>
    );
}
