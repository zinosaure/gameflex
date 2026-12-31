// Route : /admin/pairing-code — « Rajouter une fédération » : le code d'un autre serveur, le jumelage (chantier 107,
// GameFlex EX). Le client de la fédération n'en a pas : il rajoute des comptes fédérés (account/PairingCode.jsx).
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection, useFormReply } from "../bricks/ButtonSection.jsx";
import { CodeRow } from "../bricks/CodeField.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { ADDRESS_START, typedAddress, withAddress } from "../libs/address.js";
import { rescanServer, twinServer } from "../libs/api.js";
import { useData } from "../libs/data.jsx";
import { focusElement } from "../libs/input.js";
import { useShareOrigin } from "../screens/access/Invitation.jsx";
import { LocalServersSection, pairingRefusal } from "../screens/access/Pairing.jsx";
import { Form, FormButton, formContext } from "../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { FEDERATION_GUIDES } from "../account/GameflexFe.jsx";
import { LIST } from "./Federation.jsx";
import { toast } from "../shell/Toasts.jsx";

// LE JUMELAGE NE SE FAIT QUE PAR CODE (chantier 107 ; le porteur, 2026-12-16 : « On fait le jumelage qu'une seule fois et
// les 2 serveurs se partagent les contenus ») : ni QR code ni jeton. LE LISTING D'ABORD, les serveurs du réseau local en
// mode appairage (chantier 60), puis l'adresse, toujours tapable, et le code. Le kernel échange le code avec notre moitié
// du jumelage et notre adresse (celle que la page partage, useShareOrigin) ; l'autre serveur nous range, et nous le
// rangeons sous le nom qu'il se donne (chantier 106 : sa ligne Nom, sur sa page, le change). Rien de tapé, rien de
// changé (CODE_CONVENTIONS.md, `isReplaced`).
export default function AddServer() {
    const { t } = useTranslation();
    const self = useShareOrigin();
    const { refreshExchanges } = useData();
    const { back } = useSettingsNavigation();
    const [values, setValues] = useState({ address: ADDRESS_START, code: "" });
    const reply = useFormReply(values);
    const [pending, setPending] = useState(false);
    const form = formContext(values, withAddress("address", setValues));
    const address = typedAddress(values.address);
    const set = (patch) => setValues((previous) => ({ ...previous, ...patch }));
    const ready = Boolean(address) && values.code.length === 6;
    const isReplaced = Boolean(address || values.code);

    // Le serveur jumelé : son identifiant ; un refus se dit dans la section du bouton.
    const join = async () => {
        const twinned = await twinServer(address, values.code, self);

        if (!twinned.ok) {
            reply.failed(pairingRefusal(t, twinned.errorCode));
        }

        return twinned.ok ? twinned.data?.id : null;
    };

    const save = async () => {
        reply.clear();
        setPending(true);
        const id = await join();

        if (!id) {
            setPending(false);

            return;
        }

        await rescanServer(id);
        await refreshExchanges();
        setPending(false);
        toast(t("fed.twinned"), "success");
        back(LIST);
    };

    return (
        <SettingsPage title={t("settings.items.fedPairingCode.label")} parent={LIST} guides={FEDERATION_GUIDES}>
            {/* La liste du sujet `discovery` : choisir un serveur remplit l'adresse, puis met le curseur dans le champ du
                code (le porteur, 2026-11-26). */}
            <LocalServersSection onChoose={(server) => {
                set({ address: server.link });
                requestAnimationFrame(() => focusElement(document.querySelector("[data-key=\"fd-code\"]")));
            }} />
            <Form props={{ onSubmit: (event) => {
                event.preventDefault();

                if (ready && !pending) {
                    save();
                }
            } }}>
                <Section title={t("pairing.modeTitle")} help={t("fed.twinHelp")} sense="modify">
                    <Rows>
                        <TextRow id="address" context={form} label={t("pairing.urlLabel")} help={t("pairing.urlHelp")}
                            props={{ placeholder: "https://gameflex.example.org", "data-key": "fd-address", inputMode: "url", autoComplete: "off", autoCapitalize: "none" }} />
                        <CodeRow id="fd-code" name="code" context={form} label={t("pairing.codeLabel")} help={t("pairing.codeHelp")} />
                    </Rows>
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.serverJoin.ready") : t("submit.serverJoin.idleCode")} reply={reply.view}>
                    <FormButton id="fd-save" label={t("settings.save")} isReplaced={isReplaced} pending={pending} disabled={!ready} />
                </ButtonSection>
            </Form>
        </SettingsPage>
    );
}
