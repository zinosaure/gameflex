import React from "react";
import { useTranslation } from "react-i18next";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { SelectRow } from "../../../bricks/SelectRow.jsx";
import { FoldedSteps } from "../../../bricks/use-steps.js";

// LES ÉTAPES DE L'INSTALLATION D'UN JEU PC (`#1103` ; le porteur, 2026-12-31 : « ça doit être une option qu'on choisit avant l'installation ») : les
// programmes de sa source (`programs`) à lancer l'un après l'autre (`steps`), une ligne chacun, et une de plus tant qu'il en reste. Un programme n'y est
// qu'une fois : choisir pour une étape celui d'une autre les échange, et pour la ligne de plus, l'envoie à la fin ; « Aucun » retire l'étape.
//
// REPLIÉE, UNE ÉTAPE NE CHANGE PAS À GAUCHE NI À DROITE (FoldedSteps) : un appui de trop sur la croix en retirerait une.
export function Steps({ programs, steps, disabled, onChange }) {
    const { t } = useTranslation();
    const choose = (index, program) => {
        const at = steps.indexOf(program);

        if (!program) {
            onChange(steps.filter((_, other) => other !== index));
        } else if (index === steps.length) {
            onChange([...steps.filter((step) => step !== program), program]);
        } else {
            onChange(steps.map((step, other) => (other === index ? program : other === at ? steps[index] : step)));
        }
    };
    const options = [...programs.map((program) => ({ value: program, label: program })), { value: "", label: t("pcGames.stepNone") }];

    return (
        <Section title={t("pcGames.stepsSection")} help={t("pcGames.stepsSectionHelp")} sense="play" disabled={disabled}>
            <FoldedSteps.Provider value={false}>
                <Rows>
                    {[...steps, ...(steps.length < programs.length || !steps.length ? [""] : [])].map((step, index) => (
                        <SelectRow key={index} id={`pp-step-${index + 1}`} label={t("pcGames.step", { number: index + 1 })} help={step ? null : t("pcGames.stepAdd")}
                            value={step} options={options} disabled={disabled} onChange={(program) => choose(index, program)} />
                    ))}
                </Rows>
            </FoldedSteps.Provider>
        </Section>
    );
}
