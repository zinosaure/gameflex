import React from "react";
import { Section } from "./Section.jsx";
import { EXTERNAL } from "../libs/links.js";

// UNE SECTION DE TEXTE (le porteur, 2026-11-16 : « les lignes de bon à savoir peuvent être que du texte avec titres.
// Comme pour Guide » ; « Et pour les guides. Enleve l'icône link et enleve les puces. Juste titre et texte aussi. Pas de
// différence avec bon à savoir, juste que le titre est un lien ») : le titre du groupe et son icône, puis chaque élément,
// son titre en gras et son texte dessous, au bord gauche. Un élément qui a `href` a son titre en lien (un guide,
// `GuideSection`) ; les autres sont du texte (« Bon à savoir »). `items` : [{ key, title, text, href }].
export function TextSection({ title, icon, help = null, items }) {
    return (
        <Section title={title} help={help} badge={<i className={`bi ${icon}`} aria-hidden="true"></i>}>
            <div>
                {items.map((item) => (
                    <div key={item.key} className="gf-item">
                        {item.href ? <a href={item.href} {...EXTERNAL} data-nav data-key={item.key}>{item.title}</a> : <b>{item.title}</b>}
                        <span>{item.text}</span>
                    </div>
                ))}
            </div>
        </Section>
    );
}
