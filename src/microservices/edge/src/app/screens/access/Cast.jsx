import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { ButtonSection } from "../../bricks/ButtonSection.jsx";
import { castErrorKey, castSender } from "../../engine/stream/onscreen/cast.js";
import { focusElement, useScreenInput } from "../../libs/input.js";
import { FormButton, FormButtons } from "../../ui/Forms.jsx";

// ENVOYER UNE PARTIE AU TÉLÉVISEUR DEPUIS CHROME (#124 ; le porteur, 2026-11-26 : « un autre chemin si tu peux. Comme
// ouvrir un navigateur Chrome et faire le cast ») — /cast/<partie>?application=<récepteur>, PUBLIQUE. La fenêtre du PC
// (Electron) n'a aucun envoyeur Cast : son lien `gameflex://cast` ouvre cette page dans le navigateur du système
// (window/main.js), où le SDK de Chrome caste. Le sélecteur de TV demande un geste : un bouton, rien d'autre.
//
// LA MISE EN PAGE EST CELLE DE LA CONNEXION (Login.jsx, `.login`) : « GameFlex », ce qu'est la page, puis sa section de bouton, qui
// dit où l'on en est ; pendant l'envoi, « Arrêter » à côté.
export default function Cast() {
    const { t } = useTranslation();
    const { sessionId } = useParams();
    const application = new URLSearchParams(window.location.search).get("application") || "";
    // Le filtre de l'image d'un jeu rétro sur la fenêtre qui envoie (#929), que la TV reprend.
    const filter = new URLSearchParams(window.location.search).get("filter") || null;
    const sender = castSender(false);
    const [casting, setCasting] = useState(sender.casting());
    const [failed, setFailed] = useState("");

    useEffect(() => {
        focusElement(document.querySelector('[data-key="cast-choose"]'), true);
    }, []);

    useScreenInput({});

    const choose = async () => {
        setFailed("");
        try {
            await sender.start(application, sessionId, filter);
            setCasting(true);
        } catch (error) {
            setFailed(error.cancelled ? "" : t(castErrorKey(error)));
        }
    };

    const stop = () => {
        sender.stop();
        setCasting(false);
    };

    return (
        <main className="login">
            <form onSubmit={(event) => {
                event.preventDefault();
                choose();
            }}>
                <h1>GameFlex</h1>
                <h2>{t("castPage.title")}</h2>
                <ButtonSection state={t(casting ? "castPage.casting" : "castPage.help")} reply={failed ? { tone: "failed", text: failed } : null}>
                    {casting ? (
                        <FormButtons split="25/75">
                            <FormButton id="cast-stop" type="button" kind="danger" label={t("castPage.stop")} isReplaced onClick={stop} />
                            <FormButton id="cast-choose" label={t("castPage.choose")} isReplaced />
                        </FormButtons>
                    ) : <FormButton id="cast-choose" label={t("castPage.choose")} isReplaced />}
                </ButtonSection>
            </form>
        </main>
    );
}
