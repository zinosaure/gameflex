// Route : /desktop/phone — CONFIGURER GAMEFLEX OS DEPUIS UN TÉLÉPHONE (chantier 105 ; le porteur, 2026-12-10 : « Tout
// ce que fait la page d'accueil de l'OS, l'APK le fait pour lui »). À la télé, le QR qui mène l'application Android à
// cette machine (son adresse au réseau, `pairUrl`) ; partout, les téléphones appairés, chacun oubliable après
// confirmation (cmd/desktop/pairing.go). GameFlex OS seulement (`kiosk`). LE DESSIN DU QR EST CELUI D'« INVITER »
// (Invite.jsx), L'ADRESSE EN TEXTE (le porteur, 2026-12-10 : « surtout pas avec le bouton "copy" qui ne sert à rien » —
// copier, à la télé, ne mène nulle part). Quand rien n'est branché, la fenêtre de l'OS dessine ce QR par-dessus toute page
// (window/main.js).
//
// SE RETIRER SOI-MÊME NE SE FAIT PAS D'ICI (le porteur : « dans téléphone appairés on ne doit pas pouvoir se retirer
// soi-même. Pour se retirer soi-même on doit faire "oublier cette machine", lien qui existe déjà ») : la console marque
// le téléphone qui demande (`self`, la clé de sa requête) ; sa ligne n'a pas de geste, son aide dit où l'oublier.
import React from "react";
import { useTranslation } from "react-i18next";
import { qrImage } from "../../libs/share-link.js";
import { day } from "../../libs/format.js";
import { EmptyRow } from "../../bricks/EmptyRow.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Note } from "../../bricks/Note.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { toast } from "../../shell/Shell.jsx";
import { AT_MACHINE, call, DesktopPage, useDesktopState } from "./Shared.jsx";

// LE QR DE L'APPAIRAGE : l'adresse de la console au réseau ; sans réseau, ce qu'il faut faire d'abord. UN SEUL TÉLÉPHONE
// PAR DÉMARRAGE (#958, pairing.go) : une fois appairé (`pairedNow`), plus de QR, la page dit de redémarrer la machine.
function PairSection() {
    const { t } = useTranslation();
    const { state } = useDesktopState();

    return (
        <Section title={t("desktop.pair")} help={t("desktop.pairHelp")} sense="info">
            {state.pairedNow ? <Note className="mt-0">{t("desktop.pairClosed", { name: state.pairedNow })}</Note>
                : !state.pairUrl ? <Note className="mt-0">{t("desktop.pairNoNetwork")}</Note> : (
                <Rows>
                    <div className="list-group-item gf-row">
                        <div className="bg-white rounded-4 p-3 mx-auto gf-qr"><img className="d-block w-100" src={qrImage(state.pairUrl)} alt="" /></div>
                    </div>
                    <InfoRow icon="bi-link-45deg" label={t("desktop.address")} value={state.pairUrl} />
                </Rows>
            )}
        </Section>
    );
}

export default function Phone() {
    const { t, i18n } = useTranslation();
    const { state, setState } = useDesktopState();
    const confirm = useConfirm();
    const phones = state.phones || [];
    const forget = (phone) => confirm({ title: t("desktop.phoneForget"), message: t("desktop.phoneForgetMessage", { name: phone.name }),
        onConfirm: async () => {
            const answer = await call(`/phones/${encodeURIComponent(phone.id)}`, "DELETE");

            if (answer.ok) {
                setState(answer);
            }
            toast(answer.ok ? t("desktop.phoneForgotten") : t("settings.actionFailed"), answer.ok ? "success" : "danger");
        } });

    return (
        <DesktopPage title={t("desktop.phones")}>
            <Section title={t("desktop.phones")} help={t("desktop.phonesHelp")} sense="modify">
                <Rows>
                    {phones.length === 0 ? <EmptyRow icon="bi-phone" text={t("desktop.phonesEmpty")} /> : phones.map((phone) => (phone.self ? (
                        <InfoRow key={phone.id} icon="bi-phone" label={phone.name} value={t("desktop.phoneSelf")}
                            help={t("desktop.phoneSelfHelp", { date: day(phone.paired, i18n.language) })} />
                    ) : (
                        <NavRow key={phone.id} id={`dc-phone-${phone.id}`} icon="bi-phone" label={phone.name}
                            help={t("desktop.phonePaired", { date: day(phone.paired, i18n.language) })} opens="confirm" onOpen={() => forget(phone)} />
                    )))}
                </Rows>
            </Section>
            {/* Le listing d'abord (le porteur, 2026-12-10), puis l'appairage. */}
            {AT_MACHINE && <PairSection />}
        </DesktopPage>
    );
}
