import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection } from "../../bricks/ButtonSection.jsx";
import { CodeRow } from "../../bricks/CodeField.jsx";
import { consoleToken, firstLaunch, firstLaunchState, loginCode, returnToAppHome } from "../../libs/api.js";
import { can, capabilities, loadHostCapabilities } from "../../libs/capabilities.js";
import { useAuth } from "../../libs/data.jsx";
import { useScreenInput } from "../../libs/input.js";
import { Form, formContext, FormButton } from "../../ui/Forms.jsx";
import MfaStep from "./MfaStep.jsx";
import ReactivateStep from "./ReactivateStep.jsx";

// LA CONNEXION DU LAUNCHER : une autre origine que la webapp, donc son propre
// jeton (`POST /api/v1/auth/login`, comme profile/auth/AuthContext.jsx). Ses deux champs sont ceux
// de Skeleton, comme la connexion de la webapp (profile/auth/Login.jsx : sans libellé, l'indication
// dans le champ). Son bouton est celui de tout formulaire (FormButton) : « ••• » tant qu'un des deux champs manque.
// UNE CONSOLE REPREND SA DERNIÈRE SESSION (GameFlex OS, chantier 93, puis `#975`) : sa page la demande d'abord à la machine (consoleToken). LE
// PREMIER LANCEMENT NON PLUS NE DEMANDE RIEN (chantier 94) : tant qu'aucun admin n'existe, une page locale entre sur root sans mot de passe, le
// temps de le créer (RootSetup.jsx). Le formulaire ne paraît qu'ensuite. DÉCONNECTÉE, la console garde un lien vers ce que tout le monde y règle :
// ses manettes, son réseau, l'extinction (setup/).
// LE CODE À LA PLACE DU MOT DE PASSE (`#914`) : un lien sous le champ du mot de passe le remplace par les six cases du code de
// la double authentification (CodeRow), même formulaire, même bouton (`POST /api/v1/auth/login/code`). Après trois codes refusés,
// la page revient au nom ; le service compte aussi ces échecs (l'attente d'aujourd'hui, et la fermeture au 20e).

// codeTries — les codes refusés après lesquels la page revient au nom.
const codeTries = 3;

export default function Login() {
    const { t } = useTranslation();
    const { login, adopt, expired } = useAuth();
    const [values, setValues] = useState({ username: "", password: "", code: "" });
    const form = formContext(values, setValues);
    const { username, password } = values;
    const [withCode, setWithCode] = useState(false);
    const [codeFailures, setCodeFailures] = useState(0);
    const secret = withCode ? values.code : password;
    const ready = Boolean(username) && (withCode ? secret.length === 6 : Boolean(secret));
    // UNE SESSION QUI NE VAUT PLUS DIT POURQUOI L'ON EST ICI (`#1020`) : le mot de passe changé ailleurs, un compte
    // déconnecté, un jeton échu. La page revenait à la connexion sans un mot.
    const [error, setError] = useState(expired ? t("common.errorCodes.sessionRefused") : "");
    const [pending, setPending] = useState(false);
    // LA DOUBLE AUTHENTIFICATION (chantier 80) : le bon mot de passe d'un compte qui l'a, ou à qui elle est imposée, rend
    // un second temps au lieu de la session (MfaStep.jsx). UN COMPTE QUE SON MEMBRE A DÉSACTIVÉ (`#853`) : après le mot de
    // passe et le code, la question « Réactiver mon compte ? » (ReactivateStep.jsx).
    const [challenge, setChallenge] = useState(null);
    const [opening, setOpening] = useState(true);

    useEffect(() => {
        let cancelled = false;

        loadHostCapabilities().then(async () => {
            const token = await consoleToken();
            const first = token ? null : await firstLaunchState();
            const session = token ? { access_token: token } : first?.item?.open ? (await firstLaunch()).item : null;

            if (cancelled) {
                return;
            }

            if (session?.access_token) {
                adopt(session);
            } else {
                setOpening(false);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [adopt]);

    useScreenInput({});

    const switchMode = () => {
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

    if (opening) {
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
            <form onSubmit={submit}>
                <h1>GameFlex</h1>
                <p>{t("login.help")}</p>
                <Form.Text name="username" context={form}
                    props={{ "data-nav": true, "data-key": "login-user", autoComplete: "username", placeholder: t("login.username"), "aria-label": t("login.username") }} />
                {withCode ? (
                    <CodeRow id="login-code" name="code" label={t("login.code")} context={form} />
                ) : (
                    <Form.Password name="password" context={form}
                        props={{ "data-nav": true, "data-key": "login-password", autoComplete: "current-password", placeholder: t("login.password"), "aria-label": t("login.password") }} />
                )}
                <button type="button" className="gf-link" data-nav data-key="login-mode" onClick={switchMode}>{t(withCode ? "login.withPassword" : "login.withCode")}</button>
                {/* Le refus, sans encadré (plus d'alerte, le porteur, 2026-11-16), dans le texte du bouton : la croix rouge, puis la
                    raison (`#917`). */}
                <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.login.ready") : t(withCode ? "submit.loginCode.idle" : "submit.login.idle")}
                    reply={error ? { tone: "failed", text: error } : null}>
                    <FormButton id="login-submit" label={t("login.submit")} isReplaced={Boolean(username || secret)} pending={pending} disabled={!ready} />
                </ButtonSection>
                {can("consoleWindow") && <button type="button" className="gf-link" data-nav data-key="login-machine" onClick={() => returnToAppHome(capabilities())}>{t("login.machine")}</button>}
            </form>
        </main>
    );
}
