// L'AUDIT ESLINT D'EDGE (le porteur, 2026-11-30 : « tu as fait du eslint ? Normalement moi je mettais les paramètres
// de react sur une nouvelle ligne quand il y avait trop et que ça dépasse les 200 column »), lancé par
// tools/audit/eslint.sh dans un conteneur jetable — rien sur l'hôte, rien dans package.json.
//
// Les règles recommandées d'eslint, celles de React et des hooks, plus deux de CODE_CONVENTIONS.md : des accolades
// sur tout `if`/`else`/`for`/`while`, et pas une ligne au-delà de 200 colonnes (au-delà, les propriétés d'un
// composant passent à la ligne). Une erreur fait échouer l'audit ; un avertissement se lit.
import js from "@eslint/js";
import react from "eslint-plugin-react";
import hooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default [
    js.configs.recommended,
    {
        files: ["**/*.{js,jsx}"],
        plugins: { react, "react-hooks": hooks },
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: { ...globals.browser, ...globals.node },
            parserOptions: { ecmaFeatures: { jsx: true } },
        },
        settings: { react: { version: "18.2" } },
        rules: {
            ...react.configs.recommended.rules,
            ...hooks.configs.recommended.rules,
            // Le transform JSX CLASSIQUE (webpack.config.js) : `react/react-in-jsx-scope`, des recommandées, reste en
            // erreur — un fichier à JSX sans `import React` plante à l'exécution, pas à la compilation.
            "react/prop-types": "off",
            "react/display-name": "off",
            curly: ["error", "all"],
            // Écarter des clés en les nommant (`const { scheme, host, port, ...rest } = values`) n'est pas un oubli.
            "no-unused-vars": ["error", { ignoreRestSiblings: true }],
            "max-len": ["error", { code: 200, tabWidth: 4, ignoreUrls: true, ignoreRegExpLiterals: true }],
        },
    },
    {
        // LES DESSINS DES CONSOLES : du balisage SVG, une chaîne de gabarit par forme. La couper changerait le dessin, ou le
        // recollerait morceau par morceau ; la largeur ne s'y applique pas (le seul fichier dans ce cas, 2026-11-30).
        files: ["app/libs/visuals.js"],
        rules: { "max-len": "off" },
    },
];
