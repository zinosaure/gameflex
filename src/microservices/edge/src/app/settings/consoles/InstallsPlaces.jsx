// LES EMPLACEMENTS OÙ INSTALLER (chantier 99), le même choix pour un jeu PC (sa pré-installation, Réglages › PC)
// et pour Steam (sa première configuration, puis Réglages › PC › Steam). Le porteur, 2026-12-06 : « juste avant d'installer
// le jeu, une étape qui demande où installer le jeu (avec les infos sur la taille du disque etc.) ».
//   - le dossier de ce serveur (« Principal », `disk` vide), puis chaque disque interne branché ;
//   - le choix : un sélecteur, toujours — le porteur : « on ne peut pas savoir le nombre de disques qu'un utilisateur
//     peut avoir. Il se peut qu'il en ait 100 ou même 1000 » ; un emplacement où le jeu est déjà installé le dit
//     (`taken`), et se choisit pour le réinstaller ;
//   - sous le choix, les informations de l'emplacement choisi seul (« quand on choisit l'emplacement dans le selectbox
//     qu'on peut voir les informations du disque ») : sa capacité, la place libre sur la place totale.
import React from "react";
import { useTranslation } from "react-i18next";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { SelectRow } from "../../bricks/SelectRow.jsx";
import { formatSize } from "../../libs/format.js";

// Le nom d'un emplacement : « Principal » pour ce serveur, le nom du disque sinon.
export const placeName = (t, disk) => (disk ? disk : t("installsPlace.server"));

// Le choix de l'emplacement. `places` : [{ disk, freeBytes, totalBytes }] (le kernel) ; `taken` : ceux où le jeu est
// déjà installé ; `disabled` (son Ruleset, par SelectRow) : grisé, sa raison dans `help`.
export function PlaceChoice({ id, places, value, onChange, taken = [], disabled = false, help = null }) {
    const { t } = useTranslation();

    return (
        <SelectRow id={id} label={t("installsPlace.disk")} help={help} value={value} onChange={onChange} disabled={disabled}
            options={places.map((place) => ({ value: place.disk,
                label: taken.includes(place.disk) ? t("installsPlace.takenOption", { name: placeName(t, place.disk) }) : placeName(t, place.disk) }))} />
    );
}

// Les informations de l'emplacement choisi, une seule ligne (le porteur, 2026-12-06 : « une seule ligne "capacité" avec
// (free space)/(capacité maximale) ») ; « - » quand elle ne se lit pas.
export function PlaceSpace({ places, value }) {
    const { t } = useTranslation();
    const place = places.find((other) => other.disk === value);

    if (!place) {
        return null;
    }

    return (
        <InfoRow icon="bi-hdd" label={t("installsPlace.capacity")}
            value={place.totalBytes > 0 ? t("installsPlace.space", { free: formatSize(place.freeBytes), total: formatSize(place.totalBytes) }) : "-"} />
    );
}
