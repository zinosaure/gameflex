import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection } from "../../bricks/ButtonSection.jsx";
import { useAuth } from "../../libs/data.jsx";
import { focusElement, useScreenInput } from "../../libs/input.js";
import { FormButton } from "../../ui/Forms.jsx";

// LE SERVEUR PRINCIPAL NE RÉPOND PAS QUAND LA PAGE S'OUVRE (`#1020`) : il redémarre après une mise à jour, il est éteint, ou cet
// appareil n'a plus de réseau. La page effaçait la session et demandait le mot de passe. Désormais elle le dit, garde la
// session, et redemande d'elle-même (AuthProvider, libs/data.jsx) ; le bouton redemande tout de suite. La mise en page
// est celle de la connexion (Login.jsx, `.login`), sa ligne d'état dit ce qui se passe (ButtonSection).
export default function Unreachable() {
    const { t } = useTranslation();
    const { retry } = useAuth();
    const [asking, setAsking] = useState(false);

    useScreenInput({});
    // La lumière sur le bouton, à l'ouverture et quand il revient après un essai.
    useEffect(() => {
        if (!asking) {
            focusElement(document.querySelector('[data-key="unreachable-retry"]'), true);
        }
    }, [asking]);

    const submit = async (event) => {
        event.preventDefault();
        setAsking(true);
        await retry();
        setAsking(false);
    };

    return (
        <main className="login">
            <form onSubmit={submit}>
                <h1>GameFlex</h1>
                <p>{t("unreachable.title")}</p>
                <ButtonSection state={t(asking ? "unreachable.asking" : "unreachable.state")}>
                    <FormButton id="unreachable-retry" label={t("unreachable.retry")} isReplaced pending={asking} />
                </ButtonSection>
            </form>
        </main>
    );
}
