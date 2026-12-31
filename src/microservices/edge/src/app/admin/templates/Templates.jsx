import React from "react";
import { useTranslation } from "react-i18next";
import { Navigate, Route, Routes, useParams } from "react-router-dom";
import { counted, fact } from "../../libs/format.js";
import SettingsPage, { NotFound, useQueryState, useSettingsNavigation } from "../../settings/SettingsPage.jsx";
import { checkGroup } from "../../bricks/FilterGroups.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Listing, matching } from "../../bricks/Listing.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { hiddenOf, toggleHidden } from "../../globals/filters.js";
import { COMPONENTS, PAGES, TEMPLATES } from "./catalog.jsx";
import GameScreensPage from "./GameScreens.jsx";
import { labelled } from "../../libs/format.js";

// LES MODÈLES DES RÉGLAGES (la dev seulement, capacité `staging` ; catalog.jsx) : la liste des gabarits de page (T…), des
// composants (C…) et des pages des Réglages avec leur gabarit — puis la fiche de chaque code. Ces pages appliquent
// elles-mêmes les gabarits qu'elles montrent : T01 pour l'accueil, T02 pour chaque liste, T03 pour une fiche.
//
//   /admin/templates           les trois listes
//   /admin/templates/gallery   la galerie : l'exemple de chaque composant, à la suite
//   /admin/templates/game      les écrans d'une partie qu'on ne provoque pas à volonté (GameScreens.jsx), `?m=` en choisit un
//   /admin/templates/<code>    la fiche d'un gabarit ou d'un composant
const BASE = "/admin/templates";
const byCode = (code) => TEMPLATES.find((entry) => entry.code === code) || COMPONENTS.find((entry) => entry.code === code) || null;

// Les pages d'un gabarit (ou toutes), cherchées par leur nom ou leur adresse, filtrées par gabarit ; une ligne ouvre la fiche du sien.
function PagesListing({ pages, withTemplates = false }) {
    const { open } = useSettingsNavigation();
    const [read, update] = useQueryState({ pq: "", notemplate: "", pagesPage: "1" });
    const matches = matching(read("pq"));
    const hiddenTemplates = hiddenOf(read("notemplate"));
    const shown = pages.filter((page) => matches(page.name, page.path) && !hiddenTemplates.includes(page.template));

    return (
        <Listing items={shown} search={read("pq")} onSearch={(pq) => update({ pq, pagesPage: null })} placeholder="Rechercher une page…" searchKey="tpl-pages-search"
            found={`${shown.length} pages`} empty="Aucune page." page={read("pagesPage")} onPage={(page) => update({ pagesPage: page })}
            filterCount={hiddenTemplates.length} filters={[
                withTemplates && checkGroup({ key: "templates", title: "Gabarit", help: "Le gabarit que suit chaque page.", id: "tpl-template", hidden: hiddenTemplates,
                    onChange: (value, on) => update({ notemplate: toggleHidden(hiddenTemplates, value, on), pagesPage: null }),
                    choices: TEMPLATES.map((entry) => ({ value: entry.code, label: labelled(entry.code, entry.name) })) }),
            ]}
            render={(page) => <NavRow key={page.path} id={`tpl-page-${page.path}`} label={page.name} help={[page.template, page.path]}
                onOpen={() => open(`${BASE}/${page.template}`, `tpl-page-${page.path}`)} />} />
    );
}

// /admin/templates : les gabarits, les composants, les pages.
function TemplatesPage() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const [read, update] = useQueryState({ q: "", componentsPage: "1" });
    const matches = matching(read("q"));
    const components = COMPONENTS.filter((entry) => matches(entry.code, entry.name, entry.role));
    const pagesOf = (code) => PAGES.filter((page) => page.template === code);

    return (
        <SettingsPage title={t("settings.items.templates.label")}>
            <Section title={t("templates.templatesTitle")} help={t("templates.templatesHelp")}>
                <Rows>
                    {TEMPLATES.map((entry) => (
                        <NavRow key={entry.code} id={`tpl-${entry.code}`} label={labelled(entry.code, entry.name)}
                            help={fact("Pages", counted(t, "pages", pagesOf(entry.code).length))}
                            onOpen={() => open(`${BASE}/${entry.code}`, `tpl-${entry.code}`)} />
                    ))}
                </Rows>
            </Section>
            <Section title={t("templates.componentsTitle")} help={t("templates.componentsHelp")}>
                <Listing items={components} search={read("q")} onSearch={(q) => update({ q, componentsPage: null })} placeholder="Rechercher un composant…" searchKey="tpl-components-search"
                    found={`${components.length} composants`} empty="Aucun composant." page={read("componentsPage")} onPage={(page) => update({ componentsPage: page })}
                    render={(entry) => (
                        <NavRow key={entry.code} id={`tpl-${entry.code}`} label={labelled(entry.code, entry.name)}
                            help={[fact("Fichier", entry.file), fact("Arguments", counted(t, "arguments", entry.args.length))]} onOpen={() => open(`${BASE}/${entry.code}`, `tpl-${entry.code}`)} />
                    )} />
            </Section>
            <Section title={t("templates.pagesTitle")} help={t("templates.pagesHelp")}>
                <PagesListing pages={PAGES} withTemplates />
            </Section>
            <Section title={t("more")} help={t("templates.moreHelp")}>
                <Rows>
                    <NavRow id="tpl-gallery" label={t("templates.galleryTitle")} help={t("templates.galleryHelp")}
                        onOpen={() => open(`${BASE}/gallery`, "tpl-gallery")} />
                    <NavRow id="tpl-game" label={t("templates.gameTitle")} help={t("templates.gameHelp")} onOpen={() => open(`${BASE}/game`, "tpl-game")} />
                </Rows>
            </Section>
        </SettingsPage>
    );
}

// /admin/templates/gallery : LA GALERIE (le porteur, 2026-11-23 : « une page avec tous les exemples des composants
// seulement (avec le nom, id unique et lien vers la fiche) comme ça je pourrais plus facilement te dire ce qu'il faut faire
// et avec quoi ») — chaque composant sous son code et son nom, son exemple vivant, puis le lien vers sa fiche.
function GalleryPage() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const levels = { [BASE]: t("settings.items.templates.label") };

    return (
        <SettingsPage title={t("templates.galleryTitle")} parent={BASE} levels={levels}>
            {COMPONENTS.filter((entry) => entry.example).map((entry) => (
                // Le code en pastille à côté du nom (Section `badge`) : il se distingue des titres des exemples eux-mêmes.
                <Section key={entry.code} title={entry.name} help={entry.role} badge={<span className="badge rounded-pill text-bg-primary">{entry.code}</span>}>
                    {entry.example()}
                    <Rows className="mt-3">
                        <NavRow id={`tpl-gallery-${entry.code}`} label={t("templates.openSheet", { code: entry.code })}
                            onOpen={() => open(`${BASE}/${entry.code}`, `tpl-gallery-${entry.code}`)} />
                    </Rows>
                </Section>
            ))}
        </SettingsPage>
    );
}

// /admin/templates/<code> : la fiche d'un gabarit (sa structure, son exemple, ses pages) ou d'un composant (ses
// arguments, son exemple, les gabarits qui l'utilisent).
function TemplateItemPage() {
    const { t } = useTranslation();
    const { code } = useParams();
    const { open } = useSettingsNavigation();
    const entry = byCode(code);
    const isTemplate = Boolean(entry?.structure);
    const levels = { [BASE]: t("settings.items.templates.label") };

    if (!entry) {
        return <SettingsPage title={code} parent={BASE} levels={levels}><NotFound /></SettingsPage>;
    }
    const usedBy = isTemplate ? [] : TEMPLATES.filter((template) => template.structure.some(([, parts]) => parts.includes(entry.code)));

    return (
        <SettingsPage title={labelled(entry.code, entry.name)} parent={BASE} levels={levels}>
            <Section title={t("details")} help={t("templates.detailsHelp")}>
                <Rows>
                    <InfoRow label="Code" value={entry.code} />
                    <InfoRow label="Nom" value={entry.name} />
                    {entry.file && <InfoRow label="Fichier" value={entry.file} />}
                    <InfoRow label="Rôle" value={entry.role} />
                </Rows>
            </Section>
            {isTemplate ? (
                <Section title={t("templates.structureTitle")} help={t("templates.structureHelp")}>
                    <Rows>
                        {entry.structure.map(([part, parts]) => (
                            <InfoRow key={part} label={part} value={parts} />
                        ))}
                    </Rows>
                </Section>
            ) : (
                <Section title={t("templates.argsTitle")} help={t("templates.argsHelp")}>
                    <Rows>
                        {entry.args.map(([name, type, fallback, role]) => (
                            <InfoRow key={name} label={name} value={[fact("Type", type), fact("Défaut", fallback)]} help={role} />
                        ))}
                    </Rows>
                </Section>
            )}
            {entry.example && (
                <Section title={t("templates.exampleTitle")} help={t("templates.exampleHelp")}>
                    <div>{entry.example()}</div>
                </Section>
            )}
            {isTemplate ? (
                <Section title={t("templates.appliedTitle")} help={t("templates.appliedHelp")}>
                    <PagesListing pages={PAGES.filter((page) => page.template === entry.code)} />
                </Section>
            ) : usedBy.length > 0 && (
                <Section title={t("templates.usedByTitle")} help={t("templates.usedByHelp")}>
                    <Rows>
                        {usedBy.map((template) => (
                            <NavRow key={template.code} id={`tpl-used-${template.code}`} label={labelled(template.code, template.name)}
                                onOpen={() => open(`${BASE}/${template.code}`, `tpl-used-${template.code}`)} />
                        ))}
                    </Rows>
                </Section>
            )}
        </SettingsPage>
    );
}

export function TemplatesRoutes() {
    return (
        <Routes>
            <Route index element={<TemplatesPage />} />
            <Route path="gallery" element={<GalleryPage />} />
            <Route path="game" element={<GameScreensPage />} />
            <Route path=":code" element={<TemplateItemPage />} />
            <Route path="*" element={<Navigate to={BASE} replace />} />
        </Routes>
    );
}
