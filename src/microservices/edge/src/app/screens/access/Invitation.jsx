import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invitationQR } from "../../libs/api.js";
import { can, useData } from "../../libs/data.jsx";
import { CopyField } from "../../bricks/CopyField.jsx";
import { Note } from "../../bricks/Note.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { dateTime } from "../../libs/format.js";
import { FormButton, FormButtons } from "../../ui/Forms.jsx";

// LE LIEN D'UN COMPTE ET SON QR (chantier 55) : la page /auth/join/<code> qu'un membre ouvre pour choisir son mot de passe.
// Les invitations de serveur en lien et en QR (chantier 33) sont parties avec le chantier 107 (le porteur, 2026-12-17 :
// « Seul par code appairage ou par otp (authentificator) sera proposé »). En direction C (bricks/) : la révélation est UN
// groupe (Section), son titre compris — la page qui la montre la pose telle quelle, sans groupe autour.


// L'adresse publique de ce serveur : celle que l'hôte déclare (la LAN du téléphone), sinon celle de la page.
export const useShareOrigin = () => {
    const { capabilities } = useData();

    return capabilities.shareOrigin || location.origin;
};

// LE LIEN D'UN COMPTE (chantier 55) : la page /auth/join/<code>, qu'une personne ouvre dans son navigateur — sur l'adresse
// publique de ce serveur.
export const useMemberLink = () => {
    const origin = useShareOrigin();

    return (code) => `${origin}/auth/join/${code}`;
};

// LE LIEN D'UN COMPTE CRÉÉ (05-jeton-mon-qr des modèles) : son groupe, titré — son QR (dessiné par le kernel), sa date
// limite ; « Le lien », à copier ; puis « Plus » : le QR se télécharge (pas dans l'application, qui a son propre
// partage), Terminé la referme. Ces gestes n'agissent sur aucun champ : des LIGNES, pas des boutons (le porteur,
// 2026-11-13 : « Les boutons orphelins […] ne doivent pas être des boutons mais des liens »). Pas de Partager : le lien
// d'un compte ne se partage pas au hasard (le porteur, 2026-11-14 : « il faut retirer le lien "share" c'est trop
// risqué »). `help` et `validity` : comment il sert, et combien de temps il vaut (une clé, qui reçoit `at`).
export function InvitationReveal({ link, expiresAt, title, onDone, help, validity }) {
    const { t, i18n } = useTranslation();
    const [image, setImage] = useState(null);
    // Dans l'application (son propre partage) : la révélation n'y propose pas le téléchargement du QR.
    const { capabilities } = useData();
    const inApp = can(capabilities, "appHome") || can(capabilities, "appHomeLink");

    useEffect(() => {
        let url = null;
        let cancelled = false;
        invitationQR(link).then((blob) => {
            if (!cancelled && blob) {
                url = URL.createObjectURL(blob);
                setImage({ url, blob });
            } else if (!cancelled) {
                setImage(false);
            }
        });

        return () => {
            cancelled = true;

            if (url) {
                URL.revokeObjectURL(url);
            }
        };
    }, [link]);

    const download = () => {
        const anchor = document.createElement("a");
        anchor.href = image.url;
        anchor.download = "gameflex-invitation.png";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
    };

    return (
        <>
            <Section title={title} help={help} sense="modify">
                <div className="text-center">
                    {image === false ? <Note>{t("invitations.qrUnavailable")}</Note> : image
                        ? <img src={image.url} alt={t("invitations.qrAlt")} className="rounded img-fluid bg-white p-2" width="240" height="240" />
                        : <span className="spinner-border" role="status"></span>}
                </div>
                {/* Sa validité, en ligne atténuée sous le code — plus une alerte (le porteur, 2026-11-16). */}
                <Note>{t(validity, { at: dateTime(expiresAt, i18n.language, "") })}</Note>
            </Section>
            <Section title={t("invitations.linkTitle")} help={t("invitations.linkSectionHelp")} sense="modify">
                <Rows>
                    <CopyField id="iv-link" label={t("invitations.linkLabel")} help={t("invitations.linkHelp")} value={link} />
                </Rows>
            </Section>
            <Section title={t("more")} help={t("invitations.moreHelp")} sense="modify">
                <div className="gf-gestures">
                    <FormButtons>
                        {!inApp && <FormButton id="iv-download" type="button" kind="other" label={t("invitations.download")} isReplaced disabled={!image} onClick={download} />}
                        {onDone && <FormButton id="iv-done" type="button" label={t("invitations.done")} isReplaced onClick={onDone} />}
                    </FormButtons>
                </div>
            </Section>
        </>
    );
}
