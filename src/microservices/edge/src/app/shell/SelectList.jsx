import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Listing, useListSearch } from "../bricks/Listing.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { can } from "../libs/capabilities.js";
import { chooseOption, focusElement, SELECT_EVENT, useGone } from "../libs/input.js";
import { ButtonPlace } from "../libs/ui.js";
import { Sheet } from "./Sheet.jsx";

// LA LISTE D'UN SÉLECTEUR DU NAVIGATEUR (`#1035` ; le porteur, 2026-12-28 : « sur OS, les selectbox ne fonctionnent pas. On ne
// voit pas la liste déroulante ») : la feuille du bas, qui liste les options d'un `<select>`, celui en service coché et en
// lumière. NOS CHOIX LONGS S'OUVRENT À LEUR PLACE (SelectRow) : il ne reste ici que les sélecteurs que Skeleton dessine — la
// page d'une liste, l'année et le mois d'un calendrier — et le protocole d'une adresse.
//
// QUI L'OUVRE. À la manette, à la télécommande et au clavier (A, Entrée), partout : le navigateur n'ouvre sa liste qu'au
// doigt et à la souris (libs/input.js, `activate`). Au doigt et à la souris, GameFlex OS seulement : une seule fenêtre a droit
// à l'écran, et la liste du système, une fenêtre de plus, n'y paraît pas. Ailleurs, celle du système marche, et reste.
// Gauche et droite changent toujours l'option sans l'ouvrir.
//
// UNE OPTION SE TOUCHE : le sélecteur la prend comme au doigt (`chooseOption`), la feuille s'en va, la lumière revient sur le
// sélecteur. B la referme sans rien changer. Le groupe d'une option (`<optgroup>`) se lit sous elle ; au-delà de dix, on
// cherche et on feuillette (Listing), depuis la page de l'option en service.
const PAGE_SIZE = 10;

const optionsOf = (select) => Array.from(select.options).map((option, index) => ({
    index, label: option.label, group: option.parentElement.tagName === "OPTGROUP" ? option.parentElement.label : null,
    disabled: option.disabled || Boolean(option.parentElement.disabled),
}));

export function SelectList() {
    const [select, setSelect] = useState(null);

    useEffect(() => {
        // Une liste ouverte, le sélecteur de sa propre pagination ne l'ouvre pas : gauche et droite y changent la page.
        const open = (element) => setSelect((current) => current || element);
        const onAsk = (event) => open(event.detail);
        const onPress = (event) => {
            const pressed = can("consoleWindow") && event.target.closest?.("select");

            if (pressed && !pressed.disabled) {
                event.preventDefault();
                pressed.focus({ preventScroll: true });
                open(pressed);
            }
        };
        window.addEventListener(SELECT_EVENT, onAsk);
        document.addEventListener("mousedown", onPress, true);

        return () => {
            window.removeEventListener(SELECT_EVENT, onAsk);
            document.removeEventListener("mousedown", onPress, true);
        };
    }, []);

    return select && (
        <ButtonPlace.Provider value={select.closest("[data-button-place]")?.dataset.buttonPlace || "screens"}>
            <OptionsSheet select={select} onClose={() => setSelect(null)} />
        </ButtonPlace.Provider>
    );
}

function OptionsSheet({ select, onClose }) {
    const { t } = useTranslation();
    const [options] = useState(() => optionsOf(select));
    const [current] = useState(select.selectedIndex);
    const [page, setPage] = useState(Math.floor(Math.max(0, current) / PAGE_SIZE) + 1);
    const { search, onSearch, found } = useListSearch(options, (option) => `${option.label} ${option.group || ""}`);
    useGone(select, onClose);

    const label = select.getAttribute("aria-label") || select.labels?.[0]?.textContent || t("form.choose");
    const row = (option, close) => (
        <NavRow key={option.index} id={`sl-${option.index}`} label={option.label} help={option.group} checked={option.index === current} disabled={option.disabled} opens="action"
            onOpen={() => {
                if (option.index !== current) {
                    chooseOption(select, option.index);
                }
                close();
            }} />
    );

    return (
        <Sheet title={label} focusKey={`sl-${current}`} input={{ typeTo: () => document.querySelector('[data-key="sl-search"]') }} onClose={() => {
            onClose();
            requestAnimationFrame(() => focusElement(select));
        }}>
            {(close) => (options.length > PAGE_SIZE ? (
                <Listing items={found} overall={options.length} search={search} onSearch={onSearch} placeholder={t("brand.search")} searchKey="sl-search" pageSize={PAGE_SIZE} page={page}
                    onPage={setPage} render={(option) => row(option, close)} />
            ) : <Rows>{options.map((option) => row(option, close))}</Rows>)}
        </Sheet>
    );
}
