import React, { useEffect, useRef } from "react";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { focusElement, useScreenInput } from "../../libs/input.js";
import { firstCommand } from "../../settings/SettingsPage.jsx";
import { Page } from "../../shell/Page.jsx";
import { usePadReach } from "../../ui/Forms.jsx";

// UNE PAGE DE L'ENGRENAGE, d'un jeu (GameSettings.jsx) ou d'une console Remote Play (Platforms.jsx) : le cadre de toute page
// ouverte (shell/Page.jsx), et SA BANDE PORTE SON IMAGE à la place d'une icône. `pages` : [{ id, label }], celles de l'engrenage,
// l'index de la bande ; `page` : celle qu'on lit. `light` : la commande où rendre la lumière, au retour d'une autre page.
export function GearPage({ band, tab, pages, page, onPage, light = null, onBack, children }) {
    const box = useRef(null);

    usePadReach(box);
    useScreenInput({ back: onBack });

    useEffect(() => {
        const wanted = light && box.current.querySelector(`[data-key="${CSS.escape(light)}"]`);

        focusElement(wanted || firstCommand(box.current) || document.querySelector('[data-key="sp-back"]'), true, !wanted);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <Page band={{ tone: "green", ...band }} title={pages.find((entry) => entry.id === page)?.label} tab={tab} onBack={onBack} boxRef={box}
            index={(
                <Rows>
                    {pages.map((entry) => <NavRow key={entry.id} id={`i-${entry.id}`} label={entry.label} current={entry.id === page} opens="action"
                        onOpen={() => entry.id !== page && onPage(entry.id)} />)}
                </Rows>
            )}>
            {children}
        </Page>
    );
}
