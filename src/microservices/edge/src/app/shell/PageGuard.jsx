import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection } from "../bricks/ButtonSection.jsx";
import { reportLaunchFailure } from "../libs/api.js";
import { can, useData } from "../libs/data.jsx";
import { focusElement, useScreenInput } from "../libs/input.js";
import { goToPath } from "../libs/server-route.js";
import { FormButton, FormButtons } from "../ui/Forms.jsx";

// UNE PAGE QUI CASSE NE LAISSE PLUS UN ÉCRAN NOIR (`#1025`) : une erreur dans le dessin d'une page défaisait toute
// l'application, sans un mot ni un bouton — à la manette ou au téléviseur, il n'y avait plus qu'à éteindre. La garde
// (l'« error boundary » de React, une classe : React n'a pas d'autre forme) met à sa place ce qu'on peut faire : recharger,
// signaler l'erreur à l'administrateur (la même route qu'un lancement manqué, `#191`), ou revenir à l'accueil. Changer
// d'adresse (`at` : le Retour du navigateur) la relève. `home` : l'accueil des pages de la machine (`/setup`), sans
// compte ni données : rien ne s'y signale.
export class PageGuard extends React.Component {
    constructor(props) {
        super(props);
        this.state = { error: null, where: "" };
    }

    static getDerivedStateFromError(error) {
        return { error };
    }

    componentDidCatch(error, info) {
        this.setState({ where: info?.componentStack || "" });
    }

    componentDidUpdate(previous) {
        if (this.state.error && previous.at !== this.props.at) {
            this.setState({ error: null, where: "" });
        }
    }

    render() {
        return this.state.error ? <Crashed error={this.state.error} where={this.state.where} home={this.props.home} /> : this.props.children;
    }
}

// La mise en page de la connexion (`.login`), comme « GameFlex ne répond pas » (screens/access/Unreachable.jsx).
function Crashed({ error, where, home = null }) {
    const { t } = useTranslation();
    const data = useData();
    const [report, setReport] = useState("");
    const reports = Boolean(data) && can(data.capabilities, "reports");
    const leave = () => (home ? window.location.assign(home) : goToPath("", "/live"));

    useScreenInput({ back: leave });
    useEffect(() => {
        focusElement(document.querySelector('[data-key="crash-reload"]'), true);
    }, []);

    const send = async () => {
        setReport("sending");
        const detail = { error: String(error?.stack || error).slice(0, 4000), where: where.slice(0, 2000) };
        const answer = await reportLaunchFailure({ context: `page (${window.location.pathname})`, steps: [], detail });
        setReport(answer.ok ? "sent" : "failed");
    };
    const reply = report === "sent" ? { tone: "success", text: t("play.reported") } : report === "failed" ? { tone: "failed", text: t("play.reportFailed") } : null;

    return (
        <main className="login">
            <form onSubmit={(event) => event.preventDefault()}>
                <h1>GameFlex</h1>
                <p>{t("crash.title")}</p>
                <ButtonSection state={t("crash.state")} reply={reply}>
                    <FormButtons split="50/50">
                        <FormButton id="crash-report" type="button" kind="other" label={t("play.report")} isReplaced={reports} pending={report === "sending"}
                            disabled={report === "sent"} onClick={send} />
                        <FormButton id="crash-reload" type="button" label={t("crash.reload")} isReplaced onClick={() => window.location.reload()} />
                    </FormButtons>
                </ButtonSection>
                <button type="button" className="gf-link" data-nav data-key="crash-home" onClick={leave}>{t("crash.home")}</button>
            </form>
        </main>
    );
}
