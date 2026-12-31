// UNE LISTE ÉCARTÉE, gardée dans l'adresse (`?nostatus=crashes,untested`) : ses valeurs ; et la même après une case cochée ou
// décochée, prête pour l'adresse (null : plus rien d'écarté).
export const hiddenOf = (value) => String(value || "").split(",").filter(Boolean);

// `value` : une valeur, ou plusieurs d'un coup (la case « Tout » d'un groupe, checkGroup).
export const toggleHidden = (hidden, value, on) => {
    const values = [].concat(value);
    const next = on ? hidden.filter((item) => !values.includes(item)) : [...new Set([...hidden, ...values])];

    return next.join(",") || null;
};
