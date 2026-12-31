import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { fact } from "../../libs/format.js";
import { AccountName } from "../../bricks/AccountName.jsx";
import { ActionButton } from "../../bricks/ActionButton.jsx";
import { AddressRow } from "../../bricks/AddressRow.jsx";
import { Avatar } from "../../bricks/Avatar.jsx";
import { BlockRow } from "../../bricks/BlockRow.jsx";
import { BandRow } from "../../bricks/BandRow.jsx";
import { ButtonSection, saveState } from "../../bricks/ButtonSection.jsx";
import { SaveCard } from "../../bricks/Cards.jsx";
import { CheckRow } from "../../bricks/CheckRow.jsx";
import { CodeCells, CodeField, CodeShown } from "../../bricks/CodeField.jsx";
import { Columns } from "../../bricks/Columns.jsx";
import { CopyField } from "../../bricks/CopyField.jsx";
import { CountRow } from "../../bricks/CountRow.jsx";
import { DangerRow } from "../../bricks/DangerRow.jsx";
import { DangerSection } from "../../bricks/DangerSection.jsx";
import { DateRangeRow } from "../../bricks/DateRangeRow.jsx";
import { DownloadRow } from "../../bricks/DownloadRow.jsx";
import { EmptyRow } from "../../bricks/EmptyRow.jsx";
import { EmptyState } from "../../bricks/EmptyState.jsx";
import { Figures } from "../../bricks/Figures.jsx";
import { FileRow } from "../../bricks/FileRow.jsx";
import { FilterGroups, checkGroup } from "../../bricks/FilterGroups.jsx";
import { GameFacts } from "../../bricks/GameFacts.jsx";
import { GestureRow } from "../../bricks/GestureRow.jsx";
import { GuideSection } from "../../bricks/GuideSection.jsx";
import { FieldButton } from "../../bricks/FieldButton.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { ItemRow } from "../../bricks/ItemRow.jsx";
import { Listing, matching } from "../../bricks/Listing.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import { LogRow } from "../../bricks/LogRow.jsx";
import { MultiSelectRow } from "../../bricks/MultiSelectRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Note } from "../../bricks/Note.jsx";
import { PersonRow } from "../../bricks/PersonRow.jsx";
import { PlaceholderRow } from "../../bricks/PlaceholderRow.jsx";
import { QrCode } from "../../bricks/QrCode.jsx";
import { RadioRow } from "../../bricks/RadioRow.jsx";
import { RangeRow } from "../../bricks/RangeRow.jsx";
import { RequestRow } from "../../bricks/RecentNotices.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { SearchChips } from "../../bricks/SearchChips.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SelectRow } from "../../bricks/SelectRow.jsx";
import { ShareRow } from "../../bricks/ShareRow.jsx";
import { Slides } from "../../bricks/Slides.jsx";
import { SplitRow } from "../../bricks/SplitRow.jsx";
import { SwitchRow } from "../../bricks/SwitchRow.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { TextSection } from "../../bricks/TextSection.jsx";
import { Thumb } from "../../bricks/Thumb.jsx";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { toast } from "../../shell/Toasts.jsx";
import { formContext, FormButton } from "../../ui/Forms.jsx";

// LE CATALOGUE DES MODÈLES (le porteur, 2026-11-23 : « Fais en sorte que toutes les pages admin suivent un template très
// strict […] dans le dev tu crées des pages templates avec les composants pour qu'on valide le design ensemble et après on
// dit où les appliquer. Si possible tu donnes à chaque composant un nom et code unique pour se repérer et rajoute un
// tableau pour savoir où le template est appliqué dans les settings. Liste aussi les arguments. ») — un outil de la dev
// (capacité `staging`), écrit en français : chaque COMPOSANT (C…) et chaque GABARIT DE PAGE (T…) a son code, son rôle, ses
// arguments et un exemple vivant ; PAGES dit quel gabarit chaque page des réglages applique. Leurs règles sont dans bricks/README.md.
//
// Un argument : [nom, type, défaut, rôle]. Les codes ne changent jamais : on s'y réfère dans les échanges.

const noop = () => {};

function SwitchExample({ auto = false }) {
    const [on, setOn] = useState(true);

    return <Rows auto={auto}><SwitchRow id="tpl-switch" label="Afficher les consoles sans jeu" help="Elles sont masquées par défaut." checked={on} onChange={setOn} /></Rows>;
}

function RangeExample() {
    const [value, setValue] = useState(100);

    return <Rows><RangeRow id="tpl-range" label="Taille minimum (Mo)" help="Seulement les jeux d'au moins cette taille ; 0 : tous." value={value} min={0} max={1000} step={10}
        onChange={setValue} /></Rows>;
}

function CountExample() {
    const [value, setValue] = useState(2);

    return <Rows><CountRow id="tpl-count" label="Manettes" help="Combien de joueurs, avec lui." value={value} min={1} max={8} onChange={setValue} /></Rows>;
}

function SelectExample({ auto = false }) {
    const [value, setValue] = useState("auto");

    return (
        <Rows auto={auto}>
            <SelectRow id="tpl-select" label="Débit" help="Auto suit le réseau du moment." value={value} onChange={setValue}
                options={[{ value: "auto", label: "Auto" }, { value: "4000", label: "4 Mbps" }, { value: "8000", label: "8 Mbps" }]} />
        </Rows>
    );
}

function RadioExample() {
    const [value, setValue] = useState("a");

    return (
        <Rows>
            <RadioRow id="tpl-radio" label="Source" value={value} onChange={setValue}
                options={[{ value: "a", label: "Gamebox", help: [fact("Type", "Disque interne"), fact("Taille", "1.2 GB")] },
                    { value: "b", label: "kDrive", help: [fact("Type", "kDrive"), fact("Taille", "1.2 GB")] }]} />
        </Rows>
    );
}

function CheckExample() {
    const [on, setOn] = useState(true);

    return <Rows><CheckRow id="tpl-check" label="Mes sauvegardes" help="Elles se lisent et se reprennent là-bas." checked={on} onChange={setOn} /></Rows>;
}

function RangeOfDaysExample() {
    const [[from, to], setPeriod] = useState(["", ""]);

    return <Rows><DateRangeRow id="tpl-period" from={from} to={to} onChange={(start, end) => setPeriod([start, end])} /></Rows>;
}

function CodeExample() {
    const [code, setCode] = useState("");

    return (
        <Rows>
            <BlockRow><CodeCells value="482913" label="482913" /></BlockRow>
            <BlockRow><CodeField id="tpl-code" length={4} value={code} label="Code PIN" secret onChange={setCode} /></BlockRow>
            <CodeShown id="tpl-code-shown" label="Mon code PIN" value="4829" />
        </Rows>
    );
}

function AskExample() {
    const confirm = useConfirm();

    return (
        <Rows>
            <NavRow id="tpl-ask" label="Poser une question" opens="confirm" onOpen={() => confirm({
                title: "Supprimer la sauvegarde ?", message: "Les backups restent.", confirmLabel: "Supprimer", danger: true, onConfirm: noop })} />
            <NavRow id="tpl-toast" label="Montrer un avis" opens="action" onOpen={() => toast("Réglages enregistrés.", "success")} />
        </Rows>
    );
}

function FormExample() {
    const { t } = useTranslation();
    const [name, setName] = useState("");

    return (
        <form onSubmit={(event) => event.preventDefault()}>
            <Section help="Le dossier doit contenir un dossier « roms », rangé par console.">
                <Rows>
                    <TextRow id="tpl-name" label="Nom" help="Le nom affiché pour cette connexion." value={name} onChange={setName} />
                </Rows>
            </Section>
            <ButtonSection state={saveState(t, { changed: name.trim() !== "" })}>
                <FormButton id="tpl-save" label="Enregistrer" isReplaced={name.trim() !== ""} />
            </ButtonSection>
        </form>
    );
}

function MultiExample() {
    const [value, setValue] = useState(["ps3", "ps4", "switch", "xbox"]);
    const names = { ps3: "PlayStation 3", ps4: "PlayStation 4", ps5: "PlayStation 5", switch: "Nintendo Switch", xbox: "Xbox" };

    return <Rows><MultiSelectRow id="tpl-multi" label="Consoles récentes" help="Celles que ce membre peut lancer." none="Aucune" value={value} onChange={setValue}
        options={Object.keys(names).map((id) => ({ value: id, label: names[id] }))} /></Rows>;
}

function BandExample() {
    const [open, setOpen] = useState(null);

    return (
        <Rows>
            {["Alex", "Léa"].map((name) => (
                <BandRow key={name} id={`tpl-band-${name}`} label={name} help={["Joueur", "3 connexions"]} open={open === name} onToggle={() => setOpen(open === name ? null : name)}>
                    <NavRow id="tpl-band-edit" label="Modifier" help="Son nom, son rôle, sa connexion." onOpen={noop} />
                    <NavRow id="tpl-band-saves" label="Ses sauvegardes" onOpen={noop} />
                    <DangerRow id="tpl-band-delete" label="Supprimer le membre" question="Supprimer ce membre ?" onConfirm={noop} />
                </BandRow>
            ))}
        </Rows>
    );
}

function AddonExample() {
    const [value, setValue] = useState("");

    return (
        <Rows>
            <TextRow id="tpl-addon" label="Adresse IP" help="L'adresse de la console sur votre réseau, ou laissez la recherche la trouver." value={value} onChange={setValue}
                props={{ placeholder: "192.168.x.x" }} addon={<FieldButton id="tpl-addon-search" label="Rechercher" kind="main" onClick={noop} />} />
        </Rows>
    );
}

function AddressExample() {
    const [values, setValues] = useState({ "tpl-host": "", "tpl-port": "" });
    const [scheme, setScheme] = useState("smb");

    return (
        <Rows>
            <AddressRow id="tpl-host" portId="tpl-port" label="Adresse" help="Le nom ou l'adresse IP du serveur ; le port, à droite, s'il n'est pas celui par défaut."
                context={formContext(values, setValues)} schemes={["smb", "webdav"]} scheme={scheme} onScheme={setScheme} portLabel="Port" portPlaceholder="445" />
        </Rows>
    );
}

function FileExample() {
    const [values, setValues] = useState({});

    return <Rows><FileRow id="tpl-file" label="Image" help="Une image de votre appareil." upload={{ context: formContext(values, setValues) }} /></Rows>;
}

const DAYS = [["lun.", "lundi", 40], ["mar.", "mardi", 95], ["mer.", "mercredi", 0], ["jeu.", "jeudi", 60], ["ven.", "vendredi", 120], ["sam.", "samedi", 175], ["dim.", "dimanche", 150]];
const LIST_ITEMS = [
    { id: "gbc", name: "Game Boy / Game Boy Color", kind: "Retrogaming", games: 494 },
    { id: "n64", name: "Nintendo 64", kind: "Retrogaming", games: 23 },
    { id: "ps5", name: "PlayStation 5", kind: "Streamex", games: 5 },
];

function ListingExample() {
    const [search, setSearch] = useState("");
    const [hidden, setHidden] = useState([]);
    const shown = LIST_ITEMS.filter((item) => matching(search)(item.name) && !hidden.includes(item.kind));

    return (
        <Listing items={shown} search={search} onSearch={setSearch} placeholder="Rechercher une console…" searchKey="tpl-search" found={`${shown.length} consoles`} empty="Aucune console."
            filterCount={hidden.length} filters={[checkGroup({ key: "kinds", title: "Type", help: "Le genre de chaque console.", id: "tpl-kind", hidden,
                onChange: (value, on) => setHidden(on ? hidden.filter((entry) => entry !== value) : [...hidden, value]),
                choices: [{ value: "Retrogaming", label: "Retrogaming" }, { value: "Streamex", label: "Streamex" }] })]}
            render={(item) => (
                <NavRow key={item.id} id={`tpl-row-${item.id}`}
                    label={item.name} checked help={[fact("Type", item.kind), fact("Nombre de jeux", `${item.games} JEUX`)]} onOpen={noop} />
            )} />
    );
}

// LES COMPOSANTS. `example` : ce qu'il donne, vivant (une fonction : chaque rendu le reconstruit).
export const COMPONENTS = [
    {
        code: "C01", name: "SettingsPage", file: "settings/SettingsPage.jsx",
        role: "La page des réglages : sa bande (le retour, son nom, ses pages voisines), son fil d'Ariane, son titre, puis ses sections. Toute page des réglages en est une.",
        args: [["title", "texte", "—", "Le titre de la page."], ["lead", "texte", "l'aide de son entrée", "Une phrase sous le titre : ce que la page permet."],
            ["parent", "chemin", "sa liste", "Où mène Retour quand on arrive par un lien direct : la liste de sa racine (/account, /admin) s'il n'est pas dit."],
            ["levels", "{ chemin: nom }", "{}", "Les noms du fil d'Ariane qu'une adresse ne dit pas."], ["enter", "fonction", "null", "Le geste du bouton A de la manette sur la page."],
                ["children", "sections", "—", "Le corps : des Section."]],
    },
    {
        code: "C02", name: "Section", file: "bricks/Section.jsx",
        role: "Une section : son titre et son trait de couleur, sa description, puis son contenu. Pas de boîte. La couleur dit ce que la section fait.",
        args: [["title", "texte", "null", "Le titre (« Détails », « Plus », « Danger », « Guide »…)."], ["help", "texte", "null", "Sa description, toujours : une phrase qui ne change pas."],
            ["sense", "modify | add | play | info | danger | optional", "celui de la page", "Ce qu'elle fait, donc sa couleur (globals/sections.js)."],
            ["disabled", "booléen", "false", "Grisée : ce qu'elle règle ne vaut pas dans le choix du moment."],
            ["badge", "élément", "null", "Ce qui suit le titre (l'icône du Guide)."], ["children", "élément", "—", "Rows, Listing, un formulaire…"]],
        example: () => <Section title="Détails" help="Ce que GameFlex sait de cette console."><Rows><InfoRow label="Console" value="PlayStation 5" /></Rows></Section>,
    },
    {
        code: "C03", name: "Rows", file: "bricks/Rows.jsx",
        role: "Les lignes d'une section, l'une sous l'autre : un trait entre deux lignes, jamais entre deux réglages. Celles qui ouvrent une page viennent en dernier. "
            + "Une ligne est toujours dans un Rows.",
        args: [["children", "lignes", "—", "NavRow, InfoRow, SwitchRow…"],
            ["auto", "booléen", "false", "Ses réglages s'enregistrent au changement, hors d'une SaveSection : chacun le dit par un éclair après son nom."],
            ["className", "classes", "\"\"", "Rarement : un écart vertical."]],
        example: () => <Rows><InfoRow label="Console" value="Nintendo 64" /><InfoRow label="Taille" value="12.0 MB" /></Rows>,
    },
    {
        code: "C04", name: "NavRow", file: "bricks/NavRow.jsx",
        role: "La ligne qui fait quelque chose, dit à son bord droit : ouvrir une page (le chevron), poser une question (?), supprimer (la poubelle), montrer un renseignement (i), "
            + "mener ailleurs (la flèche qui sort), télécharger ; ou agir sur place, l'icône de ce geste. Seul dans sa section, un geste est un bouton (C48). Toute la ligne se touche. "
            + "Pas d'icône devant elle.",
        args: [["id", "texte", "—", "La clé de la ligne (la lumière de la manette y revient)."],
            ["label", "texte", "—", "Le nom de la ligne."], ["help", "texte ou liste", "null", "Ce qu'elle fait : une phrase, ou des fact()."],
            ["value", "texte ou fact", "null", "La valeur, sous le nom, en couleur ; jamais au bord droit, qui n'a que l'icône."],
            ["state", "success | danger | warning…", "celle d'un choix", "L'état que dit la valeur."],
            ["lead", "élément", "null", "Une image : une pochette, une vignette, un avatar."],
            ["opens", "page | confirm | delete | info | link | download | action", "page", "Ce que la ligne fait : dit au bord droit."],
            ["icon", "bi-…", "null", "L'icône d'un geste sur place (`action`)."],
                ["checked", "booléen", "false", "La validation verte à côté du titre : ce qui est en service, activé, déjà ici."],
                ["obsolete", "booléen", "false", "Une ancienne version : toute la ligne grisée."],
                ["blocked", "warning | danger", "null", "Une action qui ne peut pas se faire : orange (il lui manque quelque chose), rouge (impossible)."],
            ["pending", "booléen", "false", "Le geste est en cours : la roue au bord droit, la ligne ne se touche plus."], ["disabled", "booléen", "false", "Grisée ; sa raison va dans help."],
            ["danger", "booléen", "false", "Le titre en rouge (ligne de Danger)."], ["progress", "0-100 | -1", "null", "Un téléchargement suivi depuis la ligne."],
            ["separator", "texte | null", "SUBTITLES", "Tous les sous-titres sur une ligne, joints par lui."], ["noKey", "booléen", "SUBTITLES", "Les valeurs seules, sans leur clé."],
                ["onOpen", "fonction", "—", "Le geste."]],
        example: () => (
            <Rows>
                <NavRow id="tpl-nav-confirm" label="Relire" help="Relit le partage pour y trouver les jeux ajoutés ou retirés." opens="confirm" onOpen={noop} />
                <NavRow id="tpl-nav-pending" label="Backup" help="Une copie mise de côté, dans vos backups." pending opens="confirm" onOpen={noop} />
                <NavRow id="tpl-nav-delete" label="Retirer cette image" help="Le jeu reprend celle de sa fiche." opens="delete" onOpen={noop} />
                <NavRow id="tpl-nav-page" label="Jeux" help={[fact("Nombre de jeux", "494 JEUX"), fact("Type", "Bibliothèque")]} onOpen={noop} />
                <NavRow id="tpl-nav-off" label="Voir sa fiche dans la bibliothèque" help="Aucun jeu d'ici ne porte cette sauvegarde." disabled onOpen={noop} />
            </Rows>
        ),
    },
    {
        code: "C05", name: "InfoRow", file: "bricks/InfoRow.jsx",
        role: "Un renseignement : son nom, sa valeur dessous, en couleur, puis une précision. Aucun geste. Sans valeur, il n'apparaît pas.",
        args: [["label", "texte", "—", "Son nom (« Console », « Taille »)."],
            ["value", "texte, élément, fact ou liste", "—", "La valeur."], ["state", "success | danger | warning…", "celle d'un choix", "L'état qu'elle dit."],
            ["help", "texte", "null", "Une précision sous la valeur."], ["lead", "élément", "null", "Une image (un avatar)."]],
        example: () => (
            <Rows>
                <InfoRow label="Console" value="PlayStation 4" />
                <InfoRow label="Provenance" value="Gamebox" />
                <InfoRow label="Dossier" value="/mnt/gamebox/roms/ps4/Kingdom Hearts III" />
            </Rows>
        ),
    },
    {
        code: "C06", name: "SplitRow", file: "bricks/SplitRow.jsx",
        role: "Une ligne et un bouton carré à son bord droit (reprendre une partie et l'arrêter, un téléchargement et l'annuler).",
        args: [["id", "texte", "—", "La clé de la ligne."], ["label", "texte", "—", "Le titre."], ["help", "texte ou liste", "null", "Les sous-titres."], ["lead", "élément", "null", "Une jaquette."],
            ["onOpen", "fonction", "—", "Le geste de la ligne."], ["action", "{ id, kind, icon, label, disabled, pending, onClick }", "—", "Le bouton : une icône, jamais un texte."]],
        example: () => (
            <Rows>
                <SplitRow id="tpl-split" label="New Super Mario Bros. Wii" help={[fact("Durée", "00:00:43"), fact("Temps pour revenir", "04:43")]} onOpen={noop}
                    action={{ id: "tpl-split-stop", kind: "danger", icon: "bi-power", label: "Arrêter", onClick: noop }} />
            </Rows>
        ),
    },
    {
        code: "C07", name: "SwitchRow", file: "bricks/SwitchRow.jsx",
        role: "Un réglage oui ou non : un choix de deux valeurs, « Activé » et « Désactivé », replié sur sa ligne comme SelectRow ; à droite, l'icône d'un interrupteur, colorée quand il est "
            + "allumé. Un éclair après son nom quand il s'enregistre seul ; dans un formulaire à bouton, il l'attend.",
        args: [["id", "texte", "—", "La clé."], ["label", "texte", "—", "Ce qu'il active."], ["help", "texte", "null", "Ce que ça change ; ne change jamais."],
            ["note", "texte", "null", "Ce qui dépend de son état, dessous."],
            ["checked", "booléen", "—", "Son état."],
            ["disabled", "booléen", "false", "Grisé."], ["onChange", "fonction(on)", "—", "Le basculement."]],
        example: () => <SwitchExample />,
    },
    {
        code: "C08", name: "SelectRow", file: "bricks/SelectRow.jsx (DropRow.jsx)",
        role: "Une valeur parmi plusieurs, deux ou cent. COMME TOUT RÉGLAGE, il est replié sur sa ligne : son nom, sa valeur en couleur dessous, son aide, et à droite l'icône de ce qu'il est, "
            + "ici le rond d'un seul choix. Il faut l'ouvrir pour le changer : il prend le fond d'une ligne ouverte, un rond par valeur avec son explication. Au-delà de douze, une recherche. "
            + "Jamais de valeurs côte à côte.",
        args: [["id", "texte", "—", "La clé ; celle d'une valeur est `<id>-<valeur>`."], ["label", "texte", "—", "Le réglage."], ["help", "texte", "null", "Ce qu'il fait ; ne change jamais."],
            ["note", "texte", "null", "Ce qui change avec la valeur, sous la ligne."], ["value", "texte", "—", "La valeur choisie."],
            ["options", "[{ value, label, help, sample, disabled }]", "—", "Les valeurs, ou des groupes [{ label, options }] ; `sample`, ce que donne une valeur, dessiné devant elle."],
            ["onChange", "fonction(value)", "—", "Le choix."], ["disabled", "booléen", "false", "Grisé."],
            ["addon", "élément", "null", "Le bouton du champ, dessous (FieldButton)."]],
        example: () => <SelectExample />,
    },
    {
        code: "C09", name: "RangeRow", file: "bricks/RangeRow.jsx",
        role: "Une grandeur, repliée sur sa ligne, des curseurs à droite : ouverte, sa glissière. Fermée, le doigt qui fait défiler la page ne la tire pas.",
        args: [["id", "texte", "—", "La clé ; celle de la piste est `<id>-track`."], ["label", "texte", "—", "Le réglage."], ["help / note", "texte", "null", "Comme SelectRow."],
            ["value", "nombre", "—", "La valeur."], ["min / max", "nombre", "—", "Ses bouts."], ["step", "nombre", "1", "Le pas."],
            ["text", "texte", "le nombre et son unité", "La valeur en mots, ou avec son signe."], ["unit", "texte", "\"\"", "L'unité : la valeur s'écrit aussi, au bout de la piste."],
            ["bounds", "[texte, texte]", "null", "Ce que disent ses deux bouts."], ["onChange", "fonction(value)", "—", "Le réglage."]],
        example: () => <RangeExample />,
    },
    {
        code: "C49", name: "CountRow", file: "bricks/CountRow.jsx",
        role: "Un petit nombre, un de plus ou de moins, replié sur sa ligne, « ± » à droite : ouvert, « − 2 + ». Une grandeur (une opacité, une taille) est une glissière (C09).",
        args: [["id", "texte", "—", "La clé ; celle du compteur est `<id>-count`."], ["label", "texte", "—", "Le réglage."], ["help / note", "texte", "null", "Comme SelectRow."],
            ["value", "nombre", "—", "Le nombre."],
            ["min / max", "nombre", "0 / —", "Ses bouts : le bouton qui n'y mène plus à rien est grisé."], ["text", "texte", "le nombre", "La valeur en mots (« Sans limite »)."],
            ["disabled", "booléen", "false", "Grisé."], ["onChange", "fonction(nombre)", "—", "Le changement."]],
        example: () => <CountExample />,
    },
    {
        code: "C10", name: "TextRow", file: "bricks/TextRow.jsx",
        role: "Un champ de saisie d'un formulaire (texte, nombre, mot de passe, adresse).",
        args: [["id", "texte", "—", "Le nom du champ."], ["label", "texte", "—", "Ce qu'on saisit."], ["help", "texte ou liste", "null", "Comment le remplir."],
            ["value", "texte", "\"\"", "La valeur (sans context)."], ["onChange", "fonction(value)", "—", "La saisie."],
            ["context", "formContext", "null", "Le formulaire Skeleton qui le valide."], ["kind", "text | number | password…", "text", "La sorte de champ."],
                ["addon", "élément", "null", "Son bouton, dessous (FieldButton)."], ["props", "objet", "{}", "Le placeholder, data-key…"]],
        example: () => <FormExample />,
    },
    {
        code: "C11", name: "RadioRow", file: "bricks/RadioRow.jsx",
        role: "Une valeur parmi plusieurs, à découvert : seulement quand le choix fait toute sa section (d'où récupérer un jeu). Ailleurs, SelectRow.",
        args: [["id", "texte", "—", "La clé ; celle d'une valeur est `<id>-<rang>`."], ["label", "texte", "null", "Son nom, pour un lecteur d'écran."], ["value", "texte", "—", "La valeur choisie."],
            ["options", "[{ value, label, help }]", "—", "Les valeurs ; help suit les règles des sous-titres."], ["onChange", "fonction(value)", "—", "Le choix."]],
        example: () => <RadioExample />,
    },
    {
        code: "C12", name: "ButtonSection + FormButton", file: "bricks/ButtonSection.jsx, ui/Forms.jsx",
        role: "Le bouton d'un formulaire dans sa propre section, après celle des champs, sans titre ni description : son état (saveState, ou celui du geste), "
            + "ou à sa place ce que le bouton a répondu, dans la couleur de la réponse ; puis le bouton, « ••• » et rouge tant que rien n'a changé.",
        args: [["state", "texte", "—", "L'état : saveState(t, { changed, broken, pending }), ou celui du geste."],
            ["reply", "{ tone, text, lines } | null", "null", "La réponse du bouton, à la place de l'état : useFormReply(valeurs).view (tone « success », « failed », "
                + "« warning » ou « info » ; lines, des puces sous le texte)."],
            ["children", "FormButton | FormButtons", "—", "Le bouton, ou deux côte à côte."],
            ["id (FormButton)", "texte", "—", "La clé du bouton."], ["label (FormButton)", "texte", "—", "« Enregistrer », « Ajouter »…"],
            ["isReplaced (FormButton)", "booléen", "—", "Quelque chose a changé : le bouton s'allume."], ["pending (FormButton)", "booléen", "false", "L'envoi est en cours."],
            ["disabled (FormButton)", "booléen", "false", "Un champ refuse sa valeur."], ["type (FormButton)", "submit | button", "submit", "Le geste du formulaire."]],
        example: () => <FormExample />,
    },
    {
        code: "C13", name: "DownloadRow", file: "bricks/DownloadRow.jsx",
        role: "Un téléchargement en cours : son nom, sa part et « Annuler » sur une ligne, sa barre, puis son étape et « reçu sur total ». Le même partout.",
        args: [["entry", "{ state, phase, received, total, position, downloadId, kind }", "—", "Où il en est (la file des jeux, ou un transfert du navigateur)."], ["id", "texte", "—", "La clé."],
            ["label", "texte", "—", "Ce qui se télécharge."],
            ["help", "texte", "null", "Remplace le sous-titre."], ["onCancel", "fonction", "null", "Un transfert du navigateur : son annulation à lui."]],
        example: () => <Rows><DownloadRow id="tpl-download" label="Télécharger" entry={{ state: "running", phase: "download", received: 48 * 1024 * 1024, total: 120 * 1024 * 1024 }}
            onCancel={noop} /></Rows>,
    },
    {
        code: "C14", name: "DangerSection / DangerRow", file: "bricks/",
        role: "Ce qui ne revient pas (supprimer, oublier, réinitialiser) : une ligne rouge, en bas de la page ou d'une ligne ouverte, confirmée au bas de l'écran.",
        args: [["id", "texte", "—", "La clé."], ["label", "texte", "—", "« Supprimer »…"], ["help", "texte", "null", "Ce qui part, ce qui reste."],
            ["question", "texte", "—", "La question."], ["confirmLabel", "texte", "label", "Le bouton de la feuille."],
            ["disabled", "booléen", "false", "Grisé (sa raison dans help)."], ["pending", "booléen", "false", "Le geste confirmé est en cours."],
            ["opens", "delete | confirm", "delete", "La poubelle de ce qui retire quelque chose ; « ? » pour ce qui remet à zéro ou arrête."],
                ["onConfirm", "fonction", "—", "Le geste."]],
        example: () => <DangerSection id="tpl-danger" label="Supprimer" help="Sa sauvegarde part ; les backups restent." question="Supprimer la sauvegarde de « Tekken 8 » ?" onConfirm={noop} />,
    },
    {
        code: "C15", name: "Listing", file: "bricks/Listing.jsx",
        role: "TOUTE liste : la recherche et ses filtres qui se déplient dessous (au-delà d'une page seulement), « N trouvés », les lignes, la pagination (10 par page), les lignes fantômes.",
        args: [["items", "liste", "—", "Ce qui est montré (déjà filtré)."], ["render", "fonction(item)", "—", "La ligne d'un élément (BandRow, NavRow, ItemRow)."],
            ["opened", "fonction(item)", "null", "La ligne ouverte : la liste s'ouvre sur sa page."],
            ["search", "texte", "\"\"", "La recherche (dans l'adresse)."], ["onSearch", "fonction(q)", "null", "Sans elle, pas de recherche."],
            ["placeholder", "texte", "\"\"", "« Rechercher… »."], ["found", "texte", "null", "« 24 consoles »."], ["empty", "texte", "null", "Rien à montrer."],
                ["filters", "[groupe]", "null", "Les groupes de filtres (C16) ; aucun, pas de bouton."], ["filterCount", "nombre", "0", "Combien de filtres sont posés (la pastille)."],
            ["head", "élément", "null", "Une ligne en tête (rare : préférer « Plus »)."], ["page", "nombre", "null", "La page (dans l'adresse)."], ["onPage", "fonction", "null", "Changer de page."],
                ["pageSize", "nombre", "10", "Lignes par page."], ["loading", "booléen", "false", "Les fantômes."], ["placeholderRow", "fonction", "null", "La forme d'un fantôme (C21)."],
                ["searchKey", "texte", "sc-search", "La clé de la recherche."], ["under", "élément", "null", "Sous le champ (les pastilles, C34)."],
                ["over", "élément", "null", "Au-dessus du champ : ce qui décide de la recherche (le choix Jeux ou Réglages de la loupe)."]],
        example: () => <ListingExample />,
    },
    {
        code: "C16", name: "FilterGroups (checkGroup, statusGroup, sizeGroup)", file: "bricks/",
        role: "Les filtres d'une liste, sous sa recherche. Un choix multiple, tout coché au départ, se construit avec checkGroup ; "
            + "un groupe d'un seul choix n'existe pas.",
        args: [["groups", "[{ key, title, help, rows }]", "—", "Les groupes (FilterGroups)."],
            ["checkGroup({ key, title, id, choices, hidden, onChange })", "groupe", "—", "Un choix multiple (C35) ; décocher écarte."],
            ["statusGroup({ t, id, hidden, onChange })", "groupe", "—", "Les statuts d'un jeu."],
                ["sizeGroup({ t, id, minSize, onMinSize, heaviest, onHeaviest })", "groupe", "—", "La taille minimum et « les plus lourds d'abord »."],
            ["hiddenOf(texte) / toggleHidden(liste, valeur, on)", "aide", "—", "La liste écartée, dans l'adresse (?nostatus=a,b)."]],
        example: () => <FilterGroups groups={[checkGroup({ key: "kinds", title: "Type", help: "Le genre de chaque console.", id: "tpl-fg", hidden: [], onChange: noop,
            choices: [{ value: "r", label: "Retrogaming" }, { value: "s", label: "Streamex" }] })]} />,
    },
    {
        code: "C17", name: "GameFacts", file: "bricks/GameFacts.jsx",
        role: "Les informations d'un jeu (ou d'une sauvegarde) : les mêmes lignes, dans le même ordre, dans toute fiche.",
        args: [["facts", "{ console, origin, here, status, statusNote, onStatus, series, players, gameId, engine, date, sizeBytes }", "{}",
            "Ce que la page sait (onStatus : la ligne Statut ouvre sa page)."],
            ["metadata", "fiche | undefined", "null", "La fiche du jeu (undefined : elle se lit)."],
            ["refusal", "texte", "null", "Pourquoi la fiche ne se lit pas."], ["sources", "[{ label, href }]", "[]", "D'où vient la fiche."],
                ["children", "lignes", "null", "Des lignes en tête (pourquoi le jeu ne partirait pas)."]],
        example: () => <Section title="Détails" help="Ce que GameFlex sait de ce jeu."
            ><GameFacts facts={{ console: "PlayStation 5", origin: "Gamebox", status: "playable", gameId: "PPSA10594", sizeBytes: 230 * 1024 * 1024 }}
            metadata={{ releaseDate: "2024", publishers: ["Bandai Namco"], genres: ["Combat"] }} /></Section>,
    },
    {
        code: "C18", name: "Sous-titres (fact, counted, subtitleLines)", file: "globals/subtitles.jsx, libs/format.js",
        role: "Ce qu'on sait d'une ligne, sous son nom : des renseignements joints par « • » (fact : seule la valeur se montre), un compte avec son unité (counted). "
            + "Deux au plus quand la ligne ouvre une page ; une phrase garde sa ligne.",
        args: [["fact(clé, valeur)", "info", "—", "Une information ; rien si la valeur est vide."], ["counted(t, unité, nombre)", "texte", "—", "« 999 JEUX » (units.*)."],
            ["subtitleLines(items, max)", "lignes", "Infinity", "Le rendu commun."], ["MAX_FACTS", "nombre", "2", "Pour une ligne qui ouvre une page."]],
        example: () => <Rows><NavRow id="tpl-sub" label="Nintendo 64" help={[fact("Type", "Retrogaming"), fact("Nombre de jeux", "23 JEUX")]} onOpen={noop} /></Rows>,
    },
    {
        code: "C19", name: "EmptyRow / EmptyState", file: "bricks/",
        role: "Rien à montrer : une icône et le message, sur la couleur de la section (EmptyRow dans des Rows, EmptyState seul).",
        args: [["icon", "bi-…", "bi-inbox", "L'icône."], ["text", "texte", "—", "« Aucun serveur fédéré. »"]],
        example: () => <><Rows><EmptyRow icon="bi-inbox" text="Aucun serveur fédéré." /></Rows><EmptyState icon="bi-sd-card" text="Aucune sauvegarde." /></>,
    },
    {
        code: "C20", name: "PlaceholderRow", file: "bricks/PlaceholderRow.jsx",
        role: "La ligne fantôme pendant une lecture, de la forme des vraies lignes.",
        args: [["lead", "cover | thumb | avatar | null", "null", "La forme de l'image en tête."], ["help", "booléen", "true", "Un sous-titre fantôme."]],
        example: () => <Rows><PlaceholderRow /><PlaceholderRow lead="cover" /></Rows>,
    },
    {
        code: "C21", name: "Note / Loading", file: "bricks/",
        role: "Une phrase atténuée DANS une section (une raison, un renvoi) ; Loading : des lignes fantômes. Jamais un geste en cours : il va sur sa ligne (pending).",
        args: [["children", "texte", "—", "La phrase (Note)."], ["bad", "booléen", "false", "Un refus, en rouge (Note)."], ["rows", "nombre", "3", "Combien de lignes fantômes (Loading)."]],
        example: () => <Section title="Informations" help="La fiche du jeu, à corriger."><Loading /><Note>La fiche vient de libretro-database.</Note></Section>,
    },
    {
        code: "C22", name: "GuideSection", file: "bricks/GuideSection.jsx",
        role: "« Guide » en bas de page : les liens vers la documentation de GameFlex.",
        args: [["guides", "[[clé, ancre]]", "—", "Les guides et leur partie (libs/links.js)."]],
        example: () => <GuideSection guides={[["storage", "games-on-a-network-share"]]} />,
    },
    {
        code: "C24", name: "TextSection (Bon à savoir)", file: "bricks/",
        role: "Des renseignements titrés sans geste, en bas d'une page d'ajout.",
        args: [["title", "texte", "—", "« Bon à savoir »."], ["icon", "bi-…", "—", "L'icône du titre."], ["items", "[{ key, title, text, href }]", "—", "Les textes (un lien si href)."]],
        example: () => <TextSection title="Bon à savoir" help="Ce qu'il faut savoir avant d'agir."
            icon="bi-info-circle" items={[{ key: "a", title: "Vos sauvegardes", text: "Elles restent sur ce serveur." }]} />,
    },
    {
        code: "C26", name: "FieldButton", file: "bricks/FieldButton.jsx",
        role: "Le bouton d'un champ (chercher, copier, détecter), passé en `addon` de TextRow ou SelectRow : sous le champ, sur toute sa largeur, son texte, jamais une icône.",
        args: [["id", "texte", "—", "La clé."], ["label", "texte", "—", "Ce qu'il fait, écrit dessus."],
            ["kind", "main | other | danger…", "other", "La sorte du bouton (libs/ui.js)."],
            ["disabled", "booléen", "false", "Grisé."], ["onClick", "fonction", "—", "Le geste."]],
        example: () => <AddonExample />,
    },
    {
        code: "C27", name: "AddressRow", file: "bricks/AddressRow.jsx",
        role: "Une adresse réseau sur une ligne : [protocole | serveur] puis [port], chaque champ avec sa règle (un formulaire Skeleton).",
        args: [["id", "texte", "—", "Le champ du serveur."], ["portId", "texte", "—", "Le champ du port."], ["label", "texte", "—", "« Adresse »."], ["help", "texte", "null", "Comment la remplir."],
            ["context", "formContext", "—", "Le formulaire."],
            ["schemes", "[texte]", "—", "Les protocoles ; un seul : une étiquette."], ["scheme", "texte", "—", "Le protocole choisi."], ["onScheme", "fonction", "—", "Le choix du protocole."],
                ["portLabel", "texte", "—", "« Port »."], ["portPlaceholder", "texte", "\"\"", "Le port par défaut."]],
        example: () => <AddressExample />,
    },
    {
        code: "C28", name: "CopyField", file: "bricks/CopyField.jsx",
        role: "Une valeur à recopier : le champ en lecture seule, en chasse fixe, et « Copier » dessous (un jeton, une adresse).",
        args: [["id", "texte", "—", "La clé."], ["label", "texte", "null", "Ce que c'est."], ["help", "texte", "null", "À quoi ça sert."], ["value", "texte", "—", "La valeur."]],
        example: () => <Rows><CopyField id="tpl-copy" label="Adresse du serveur" value="https://gameflex.example.org" /></Rows>,
    },
    {
        code: "C29", name: "FileRow", file: "bricks/FileRow.jsx",
        role: "Choisir un fichier de l'appareil (une image, un QR) : le champ de fichier de Skeleton.",
        args: [["id", "texte", "—", "La clé."], ["label", "texte", "—", "Ce qu'on choisit."], ["help", "texte", "null", "Comment."],
            ["upload", "{ context }", "—", "Le formulaire qui reçoit le fichier."],
            ["accept", "type MIME", "image/*", "Les fichiers acceptés."], ["maxFileSize", "octets | null", "16 Mo", "La taille au plus."]],
        example: () => <FileExample />,
    },
    {
        code: "C30", name: "Avatar / AccountName / AdminMark", file: "bricks/",
        role: "Un compte : ses initiales dans un rond (Avatar, en `lead` d'une ligne), son nom suivi de la marque d'administrateur (AccountName, AdminMark).",
        args: [["Avatar.name", "texte", "—", "Le nom, dont les initiales."], ["AccountName.name / admin", "texte / booléen", "— / false", "Le nom ; la marque s'il administre."],
            ["AdminMark.label", "texte", "—", "Ce que dit la marque."]],
        example: () => <Rows><NavRow id="tpl-member" lead={<Avatar name="Gino Dupont" />} label={<AccountName name="Gino" admin />} help={[fact("Nom d'utilisateur", "@gino"), fact("Jeton", "Activé")]}
            onOpen={noop} /></Rows>,
    },
    {
        code: "C31", name: "Thumb", file: "bricks/Thumb.jsx",
        role: "Une vignette 4:3 en tête d'une ligne (une image proposée, un état sauvegardé) ; sans image, l'icône d'une image.",
        args: [["url", "adresse", "null", "L'image."], ["fit", "contain | cover", "contain", "Comment elle remplit la vignette."]],
        example: () => <Rows><NavRow id="tpl-thumb" lead={<Thumb />} label="Emplacement 1" help={fact("Date", "13 nov. 2026, 02:20")} onOpen={noop} /></Rows>,
    },
    {
        code: "C33", name: "BlockRow", file: "bricks/BlockRow.jsx",
        role: "Une ligne libre, pour ce qu'aucune autre ne fait (un QR code, un code en cases).",
        args: [["children", "élément", "—", "Le contenu."]],
        example: () => <Rows><BlockRow><span className="small">Un contenu libre : à n&apos;utiliser que quand aucune autre ligne ne convient.</span></BlockRow></Rows>,
    },
    {
        code: "C34", name: "SearchChips", file: "bricks/SearchChips.jsx",
        role: "Les pastilles sous un champ de recherche vide (`under` de Listing) : un toucher ou A en remplit le champ ; avec `onRemove`, chacune "
            + "sa croix. La recherche (screens/search/Search.jsx) : les recherches récentes de la sorte choisie, cinq au plus.",
        args: [["id", "texte", "—", "La clé de chaque pastille (`<id>-<n>`, sa croix `<id>-x-<n>`)."], ["title", "texte", "—", "« Recherches récentes »."],
            ["action", "élément", "null", "Au bord droit du titre (« Tout effacer »)."], ["chips", "[texte]", "—", "Les pastilles."], ["onPick", "fonction(texte)", "—", "Remplir le champ."],
            ["onRemove", "fonction(texte)", "null", "Sans elle, pas de croix."], ["removeLabel", "fonction(texte)", "null", "Le nom de la croix, pour un lecteur d'écran."]],
        example: () => (
            <Rows><BlockRow>
                <SearchChips id="tpl-recent" title="Recherches récentes" chips={["manette", "vpn"]} onPick={noop} onRemove={noop} removeLabel={(text) => `Retirer « ${text} »`} />
            </BlockRow></Rows>
        ),
    },
    {
        code: "C35", name: "MultiSelectRow", file: "bricks/MultiSelectRow.jsx (DropRow.jsx)",
        role: "Plusieurs valeurs à la fois, repliées sur leur ligne comme SelectRow : les choisies sous son nom (« Valeur 1, valeur 2, +4 autres »), une case à droite ; ouvert, "
            + "une case par valeur, « Tout » en tête à partir de trois. Cocher ne replie pas.",
        args: [["id", "texte", "—", "La clé ; celle d'une case est `<id>-<valeur>`, `<id>-all` pour « Tout »."], ["label", "texte", "—", "Le réglage."],
            ["help / note", "texte", "null", "Comme SelectRow."],
            ["value", "[valeur]", "—", "Les valeurs choisies."], ["options", "[{ value, label, help, disabled }]", "—", "Les valeurs."],
            ["onChange", "fonction([valeur])", "—", "Les nouvelles, dans l'ordre des options."],
            ["all", "booléen", "true", "Faux quand on ne peut pas tout prendre ou tout laisser."], ["none", "texte", "« Aucun »", "Le mot d'un choix vide."]],
        example: () => <MultiExample />,
    },
    {
        code: "C36", name: "BandRow", file: "bricks/BandRow.jsx",
        role: "Un élément d'une liste qui s'ouvre sur place, comme une bande : ce qu'on en sait que sa ligne ne dit pas (InfoRow), ses gestes (NavRow), puis ce qui détruit (DangerRow). "
            + "Une seule ouverte à la fois, dans l'adresse (useOpenRow). Plus de boutons sous une ligne, plus de page qui ne porte que des liens.",
        args: [["id, label, value, help, lead", "", "", "Comme NavRow."], ["open", "booléen", "—", "Ouverte."], ["onToggle", "fonction", "—", "L'ouvrir ou la refermer."],
            ["tone", "teinte", "celle de la section", "Sa couleur, ouverte."], ["children", "lignes", "—", "Ce qu'elle contient."]],
        example: () => <BandExample />,
    },
    {
        code: "C37", name: "ItemRow / PersonRow", file: "bricks/",
        role: "Un élément d'une liste qui se lit sans geste (une partie d'hier) : son nom d'abord, ce qu'on en sait dessous. PersonRow : quelqu'un, son avatar devant.",
        args: [["label", "texte", "—", "Son nom."], ["value", "texte, fact ou liste", "null", "Ce qu'on en sait."],
            ["state", "success | danger | warning…", "la couleur du texte", "L'état qu'il dit."],
            ["help", "texte", "null", "Une précision."], ["lead", "élément", "null", "Une image."],
            ["name / icon (PersonRow)", "texte / bi-…", "\"\" / bi-controller", "Le nom, ou l'icône d'une place libre."]],
        example: () => <Rows><ItemRow label="Super Mario 64" value={["Nintendo 64", "1 h 20", "hier, 21:04"]} /><PersonRow name="Léa" value="Joueur 2" /></Rows>,
    },
    {
        code: "C38", name: "CheckRow", file: "bricks/CheckRow.jsx",
        role: "Une case d'une pile : plusieurs choses à la fois. Dans la liste d'un MultiSelectRow, ou à découvert quand la pile fait toute la feuille.",
        args: [["id", "texte", "—", "La clé."], ["label", "texte", "—", "Ce qu'elle coche."], ["help", "texte", "null", "Ce que ça entraîne."],
            ["checked / partial", "booléen", "— / false", "Cochée, ou à moitié."],
            ["child", "booléen", "false", "Une de celles qu'une autre tient, en retrait."], ["disabled", "booléen", "false", "Grisée."], ["onChange", "fonction(on)", "—", "Le changement."]],
        example: () => <CheckExample />,
    },
    {
        code: "C39", name: "DateRangeRow / Calendar", file: "bricks/",
        role: "Une période, repliée sur sa ligne, un calendrier à droite : les plus demandées, ou deux dates touchées. Calendar seul pour un jour (la sortie d'un jeu).",
        args: [["id", "texte", "—", "La clé."], ["from / to", "AAAA-MM-JJ", "—", "Le début et la fin, vides pour tout."], ["onChange", "fonction(from, to)", "—", "Le choix."],
            ["single / years (Calendar)", "booléen", "false", "Un seul jour ; une liste des années à côté du mois."]],
        example: () => <RangeOfDaysExample />,
    },
    {
        code: "C40", name: "CodeCells / CodeField / CodeRow / CodeShown", file: "bricks/CodeField.jsx",
        role: "Un code à chiffres, toujours en cases : montré (CodeCells), écrit (CodeField ; seul sur son écran, le dernier chiffre l'envoie), parmi d'autres champs (CodeRow), le sien "
            + "derrière un œil (CodeShown).",
        args: [["value", "texte", "\"\"", "Le code."], ["length", "nombre", "6", "Combien de cases."], ["secret", "booléen", "false", "Des points à la place des chiffres."],
            ["refused", "booléen", "false", "Le dernier essai, en rouge."],
            ["onChange / onDone", "fonction(code)", "— / null", "Un chiffre de plus ; le code entier."]],
        example: () => <CodeExample />,
    },
    {
        code: "C41", name: "Slides + GameCard / SaveCard", file: "bricks/Slides.jsx, bricks/Cards.jsx",
        role: "Ce qui a une image défile : une carte est une image, son texte dessus ; un long bouton de chaque côté, pas de repère de page. Une sauvegarde dit le temps de jeu, puis sa date.",
        args: [["kind (Slides)", "game | save | live", "game", "La sorte des cartes, donc combien se voient à la fois."], ["children (Slides)", "cartes", "—", "GameCard, SaveCard…"],
            ["slot (SaveCard)", "nombre", "null", "Son numéro ; 0, celle faite en partant."], ["state (SaveCard)", "sauvegarde", "null", "La sauvegarde ; nulle, un emplacement libre."],
            ["onOpen", "fonction", "—", "Le geste."]],
        example: () => (
            <Slides kind="save">
                {[1, 2, 3, 4, 5].map((slot) => (
                    <SaveCard key={slot} id={`tpl-save-${slot}`} slot={slot} title={slot < 4 ? "1 h 20" : null} detail={slot < 4 ? "13 nov. 2026, 02:20" : null} onOpen={noop} />
                ))}
            </Slides>
        ),
    },
    {
        code: "C42", name: "Figures / Columns / ShareRow", file: "bricks/",
        role: "Des nombres : les plus grands d'abord, trois au plus (Figures) ; leur dessin dans le temps, une colonne par jour, semaine ou mois, et le même en tableau (Columns) ; la "
            + "part de chacun (ShareRow).",
        args: [["figures (Figures)", "[{ label, value }]", "—", "Les nombres."], ["columns (Columns)", "[{ key, name, long, value, told }]", "—", "Les colonnes (libs/usage-columns.js)."],
            ["ticks / top (Columns)", "[{ at, label }] / nombre", "—", "Les traits qui mesurent ; le haut du graphique."], ["share (ShareRow)", "0 à 1", "—", "La longueur de sa barre."]],
        example: () => (
            <>
                <Figures figures={[{ label: "Temps de jeu", value: "10 h 40" }, { label: "Parties", value: "14" }, { label: "Jeux", value: "5" }]} />
                <Columns id="tpl-columns" top={180} ticks={[{ at: 0, label: "0" }, { at: 0.5, label: "1 h 30" }, { at: 1, label: "3 h" }]}
                    columns={DAYS.map(([name, long, value]) => ({ key: long, name, long, value, told: `${value} min` }))} />
                <Rows><ShareRow label="Nintendo 64" value="6 h 10" share={1} help="8 parties" /><ShareRow label="PlayStation 5" value="4 h 30" share={0.73} help="6 parties" /></Rows>
            </>
        ),
    },
    {
        code: "C43", name: "LogRow", file: "bricks/LogRow.jsx",
        role: "Une ligne de journal : son heure, sa gravité, qui a sa couleur et son mot, puis son message.",
        args: [["time", "texte", "null", "L'heure."], ["level", "INFO | WARN | ERROR…", "\"\"", "Le niveau tel que le journal l'écrit."],
            ["name", "texte", "—", "Le même, dans la langue de la page."], ["text", "texte", "—", "Le message."]],
        example: () => <Rows><LogRow time="21:04:12" level="INFO" name="Info" text="Partie lancée" /><LogRow time="21:04:15" level="ERROR" name="Erreur" text="L'émulateur ne répond pas" /></Rows>,
    },
    {
        code: "C44", name: "RequestRow", file: "bricks/RecentNotices.jsx",
        role: "Une demande, répondue sur place : ignorer d'abord, accepter ensuite. En direct, et dans le menu d'une partie ; devant le jeu, c'est une bande (screens/play/Bands.jsx).",
        args: [["id", "texte", "—", "La clé."], ["label / help", "texte", "— / null", "La demande."], ["acceptLabel / ignoreLabel", "texte", "—", "Les deux boutons."],
            ["onAccept / onIgnore", "fonction", "—", "Les réponses."]],
        example: () => (
            <Rows>
                <RequestRow id="tpl-request" lead={<Avatar name="Léa" />} label="Léa vous invite" help="Mario Kart 64" acceptLabel="Rejoindre" ignoreLabel="Ignorer"
                    onAccept={noop} onIgnore={noop} />
            </Rows>
        ),
    },
    {
        code: "C45", name: "GestureRow", file: "bricks/GestureRow.jsx",
        role: "Des gestes côte à côte sur une ligne : le retour et l'avance rapides d'une partie. Les valeurs d'un choix, elles, se replient.",
        args: [["label", "texte", "—", "Son nom."], ["gestures", "[{ id, label, on, disabled, onRun }]", "—", "Les gestes ; `on`, il est en cours."]],
        example: () => (
            <Rows>
                <GestureRow label="Voyage dans le temps" gestures={[{ id: "tpl-rewind", label: "Retour", onRun: noop }, { id: "tpl-forward", label: "Avance", on: true, onRun: noop }]} />
            </Rows>
        ),
    },
    {
        code: "C46", name: "QrCode", file: "bricks/QrCode.jsx",
        role: "Un QR code à scanner, sur son fond blanc, dessiné dans la page : ce qu'il porte ne part nulle part.",
        args: [["value", "texte", "—", "Ce qu'il porte."], ["alt", "texte", "\"\"", "Ce qu'il ouvre, pour un lecteur d'écran."]],
        example: () => <Rows><BlockRow><QrCode value="https://gameflex.example.org" alt="L'adresse du serveur" /></BlockRow></Rows>,
    },
    {
        code: "C47", name: "useConfirm / useAlert / toast", file: "bricks/use-confirm.jsx, shell/Sheet.jsx, shell/Toasts.jsx",
        role: "Une question est une feuille au bas de l'écran, le geste sans danger à gauche ; un renseignement, la même, un seul bouton. Un avis descend du haut et repart, de la "
            + "couleur de ce qu'il annonce.",
        args: [["confirm({ title, message, body, confirmLabel, cancelLabel, danger, onConfirm, onCancel, then })", "—", "—", "La question ; `then`, une seconde."],
            ["toast(texte, ton)", "—", "—", "success, warning, danger, info, ou rien."]],
        example: () => <AskExample />,
    },
    {
        code: "C48", name: "ActionButton", file: "bricks/ActionButton.jsx",
        role: "Le geste d'une section qui n'a que lui (se déconnecter, tout rescanner, installer une mise à jour) : un bouton sur toute sa largeur, ce qu'il fait ou ce qu'il a donné dessous.",
        args: [["id", "texte", "—", "La clé."], ["label", "texte", "—", "Le geste, écrit dessus."], ["note", "texte", "null", "Dessous : ce qu'il fait, ce qu'il a donné."],
            ["kind", "main | other | danger…", "main", "Le geste de la page, ou celui d'à côté."], ["pending", "booléen", "false", "En cours : quatre traits, et le bouton garde la lumière."],
            ["progress", "0-100 | -1", "null", "Ce qu'il télécharge : sa part écrite dessus, sa barre dessous."],
            ["disabled", "booléen", "false", "Grisé."], ["onClick", "fonction", "—", "Le geste."]],
        example: () => (
            <Section title="Cet appareil" help="Quitter GameFlex sur cet appareil ; ailleurs, rien ne change.">
                <ActionButton id="tpl-action" label="Se déconnecter" onClick={noop} />
            </Section>
        ),
    },
];

// LES GABARITS DE PAGE. `structure` : l'ordre strict des sections, chacune avec ses composants.
export const TEMPLATES = [
    {
        code: "T01", name: "Bandes",
        role: "Une liste de réglages : une bande par groupe, ses lignes dedans (settings/Bands.jsx). Ouverte, elle prend la place ; fermée, elle dit son nom et ses faits.",
        structure: [["Une bande par groupe", "C04 NavRow (opens page)"]],
        example: () => <Rows><NavRow id="tpl-t01-a" label="Mes sauvegardes" value="15 jeux" onOpen={noop} /><NavRow id="tpl-t01-b" label="Mes favoris" value="6 jeux" onOpen={noop} /></Rows>,
    },
    {
        code: "T02", name: "Liste",
        role: "Une liste d'éléments, chacun ouvert sur place sur ses liens : une Listing (recherche, nombre, filtres, pages), puis « Plus », puis « Guide ».",
        structure: [["La liste", "C02 Section (titre de la liste) + C15 Listing (recherche, found, C16 filtres) + C36 BandRow, ou C37 ItemRow quand elle se lit seulement"],
            ["Plus", "C04 NavRow : « Toute la console », « Ajouter »…"], ["Guide", "C22 GuideSection"]],
        example: () => <Section title="Consoles" help="Les consoles de ce serveur."><ListingExample /></Section>,
    },
    {
        code: "T03", name: "Fiche",
        role: "Un élément qui a de quoi remplir une page (un jeu, une console) : ses images, « Détails », ce qu'on peut en faire, « Danger », « Guide ». Quand il n'a que des liens, sa "
            + "ligne s'ouvre dans la liste (T02).",
        structure: [["Détails", "C05 InfoRow (clé : valeur) ou C17 GameFacts"], ["Plus", "C04 NavRow ; un geste en cours : pending ; en dernier, le lien vers la fiche liée"],
            ["Danger", "C14 DangerSection"], ["Guide", "C22 GuideSection"]],
        example: () => (
            <>
                <Section title="Détails" help="Ce que GameFlex sait de ce jeu."
                    ><GameFacts facts={{ console: "PlayStation 5", origin: "Gamebox", gameId: "PPSA10594", date: "7 nov. 2026, 22:57", sizeBytes: 230 * 1024 * 1024 }} /></Section>
                <Section title="Plus" help="Ce que vous pouvez faire de ce jeu.">
                    <Rows>
                        <NavRow id="tpl-t03-b" label="Backup" help="Une copie mise de côté, dans vos backups." opens="confirm" onOpen={noop} />
                        <NavRow id="tpl-t03-c" label="Voir sa fiche dans la bibliothèque" help="La fiche du jeu, là où on le lance."
                            onOpen={noop} />
                    </Rows>
                </Section>
                <DangerSection id="tpl-t03-d" label="Supprimer" help="Sa sauvegarde part ; les backups restent." question="Supprimer ?" onConfirm={noop} />
            </>
        ),
    },
    {
        code: "T04", name: "Formulaire",
        role: "Saisir puis enregistrer : une section (son aide dit comment remplir), ses champs, puis la section du bouton ; refusé, la réponse sous le bouton ; "
            + "enregistré, un toast vert et le retour à la page d'avant ; puis « Guide ».",
        structure: [["Le formulaire", "C02 Section (help) + C03 Rows + C10 TextRow (C26 FieldButton) / C27 AddressRow / C08 SelectRow / C35 MultiSelectRow / C29 FileRow"],
            ["Le bouton", "C12 ButtonSection + FormButton"],
            ["Guide", "C22 GuideSection"]],
        example: () => <FormExample />,
    },
    {
        code: "T05", name: "Réglages immédiats",
        role: "Des réglages qui s'enregistrent au changement, sans bouton (#845) : des groupes d'interrupteurs, de listes, de glissières ; "
            + "chacun a son éclair, part après un court délai, et un toast dit qu'il est enregistré, ou pourquoi il ne l'est pas. Un champ texte dans le groupe : "
            + "tout le groupe attend le bouton (C12). Puis « Guide ».",
        structure: [["Groupes titrés", "SaveSection (bricks/SaveSection.jsx) : C02 Section + C03 Rows + C07 SwitchRow / C08 SelectRow / C35 MultiSelectRow / C09 RangeRow"],
            ["Guide", "C22 GuideSection"]],
        example: () => (
            <>
                <Section title="Affichage" help="Ce que l'écran montre."><SwitchExample auto /></Section>
                <Section title="Flux" help="La qualité de l'image reçue."><SelectExample auto /></Section>
            </>
        ),
    },
    {
        code: "T07", name: "Chiffres",
        role: "Des données d'utilisation : la période, trois grands nombres, leur graphique, la part de chaque console, puis les listes.",
        structure: [["La période", "C39 DateRangeRow"], ["Les nombres", "C42 Figures, Columns, ShareRow"], ["Les listes", "C15 Listing + C37 ItemRow"], ["Guide", "C22 GuideSection"]],
        example: () => (
            <Section title="Temps de jeu" help="Ce que vous avez joué.">
                <Figures figures={[{ label: "Temps de jeu", value: "10 h 40" }, { label: "Parties", value: "14" }, { label: "Jeux", value: "5" }]} />
            </Section>
        ),
    },
];

// LES PAGES DES RÉGLAGES ET LEUR GABARIT, dans l'ordre de leurs listes (globals/routes.js les a toutes).
export const PAGES = [
    ["/account", "Mon compte", "T01"],
    ["/admin", "Réglages avancés", "T01"],
    ["/about", "À propos", "T01"],
    ["/account/profile", "Profil", "T04"],
    ["/account/password", "Mot de passe", "T04"],
    ["/account/mfa", "Double authentification", "T04"],
    ["/account/mfa/codes", "Refaire les codes de secours", "T04"],
    ["/account/mfa/disable", "Désactiver la double authentification", "T04"],
    ["/account/pin", "Code PIN de sécurité", "T04"],
    ["/account/federation-pin", "Mon code PIN de fédération", "T04"],
    ["/account/deactivate", "Désactiver mon compte", "T04"],
    ["/account/mysaves", "Mes sauvegardes", "T02"],
    ["/account/mysaves/:source", "Une source de sauvegardes", "T02"],
    ["/account/mysaves/:source/game/…", "Les sauvegardes d'un jeu", "T03"],
    ["/account/mysaves/:source/game/…/all", "Tous ses emplacements", "T02"],
    ["/account/mysaves/:source/game/…/slot/:slot", "Un emplacement", "T03"],
    ["/account/mysaves/…/note", "La note d'un backup", "T04"],
    ["/account/mysaves/:source/console/:id", "Les sauvegardes d'une console", "T02"],
    ["/account/mysaves/:source/console/:id/all", "Toute la console", "T03"],
    ["/account/myfavorites", "Mes favoris", "T02"],
    ["/account/myfavorites/game", "Un favori", "T03"],
    ["/account/myusage", "Mes données d'utilisation", "T07"],
    ["/account/myusage/:source", "Celles d'un serveur", "T07"],
    ["/account/myusage/:source/sessions", "Les parties une à une", "T02"],
    ["/account/servers", "Changer de serveur", "T02"],
    ["/account/gameflex-fe", "Mes fédérations", "T02"],
    ["/account/gameflex-fe/connections/:id", "Une connexion sortante", "T04"],
    ["/account/gameflex-fe/connections/:id/name", "Son nom", "T04"],
    ["/account/gameflex-fe/servers/:id", "Une connexion entrante", "T04"],
    ["/account/pairing-code", "Rajouter un compte fédéré", "T04"],
    ["/account/discovery", "Fédérer mon compte", "T04"],
    ["/account/vpn-client", "VPN de cet appareil", "T03"],
    ["/account/appearance", "Apparence", "T05"],
    ["/account/application", "Application", "T05"],
    ["/account/gamepads", "Manettes", "T05"],
    ["/account/gamepads/layout/:controller", "La disposition d'une manette", "T05"],
    ["/account/gamepads/connected", "Manettes connectées", "T02"],
    ["/account/gamepads/connected/:key", "Une manette connectée", "T05"],
    ["/admin/retrogaming", "Rétrogaming", "T02"],
    ["/admin/streamex", "Streamex", "T02"],
    ["/admin/add-game", "Ajouter un jeu", "T03"],
    ["/admin/consoles/:id", "Une console", "T03"],
    ["/admin/consoles/:id/status", "Son statut", "T05"],
    ["/admin/consoles/:id/params/:emulator", "Les réglages d'un émulateur", "T05"],
    ["/admin/consoles/:id/cores", "Ses émulateurs", "T02"],
    ["/admin/consoles/:id/mobile-cores", "Ses émulateurs pour téléphone", "T02"],
    ["/admin/consoles/:id/bios", "Ses BIOS", "T02"],
    ["/admin/consoles/:id/appearance", "Ses images", "T02"],
    ["/admin/consoles/:id/appearance/:slot", "Une image", "T03"],
    ["/admin/consoles/:id/appearance/search", "Chercher une image", "T02"],
    ["/admin/consoles/:id/metadata-orphans", "Métadonnées sans jeu", "T02"],
    ["/admin/consoles/:id/games", "Les jeux d'une console", "T02"],
    ["/admin/consoles/:id/games/:source", "Les jeux d'une source", "T02"],
    ["/admin/consoles/:id/games/:source/game", "Un jeu", "T03"],
    ["/admin/consoles/:id/games/:source/patch", "Son correctif", "T03"],
    ["/admin/consoles/:id/games/:source/appearance", "Ses images", "T02"],
    ["/admin/consoles/:id/games/:source/image", "Une image", "T03"],
    ["/admin/consoles/:id/games/:source/image-search", "Chercher une image", "T02"],
    ["/admin/consoles/:id/games/:source/infos", "Corriger ses informations", "T04"],
    ["/admin/consoles/:id/games/:source/status", "Son statut", "T05"],
    ["/admin/consoles/:id/games/:source/match", "Le bon jeu", "T04"],
    ["/admin/consoles/:id/games/:source/candidates", "Les jeux trouvés", "T02"],
    ["/admin/consoles/:id/games/:source/forget", "Oublier une source", "T04"],
    ["/admin/consoles/:id/games/:source/cheats", "Ses codes de triche", "T02"],
    ["/admin/consoles/:id/games/:source/cheat-add", "Ajouter un code", "T04"],
    ["/admin/pc", "PC et Steam", "T03"],
    ["/admin/pc/pending", "Jeux à installer", "T02"],
    ["/admin/pc/pending/:reference", "Un jeu à installer", "T03"],
    ["/admin/pc/installed", "Jeux installés", "T02"],
    ["/admin/pc/steam", "Steam", "T03"],
    ["/admin/pc/steam/setup", "Installer Steam", "T03"],
    ["/admin/remote-play", "Remote Play", "T02"],
    ["/admin/remote-play/new", "Ajouter une PlayStation", "T04"],
    ["/admin/remote-play/:id/background", "Son image de fond", "T02"],
    ["/admin/settings", "Réglages du serveur", "T05"],
    ["/admin/settings/identity", "Le nom et l'adresse du serveur", "T04"],
    ["/admin/settings/rescan", "Tout rescanner", "T03"],
    ["/admin/extension", "Extension de disque", "T02"],
    ["/admin/extension/disks", "Disques internes", "T02"],
    ["/admin/extension/disks/:name", "Un disque interne", "T03"],
    ["/admin/extension/external", "Ressources externes", "T02"],
    ["/admin/extension/external/:id/games", "Les jeux d'une ressource", "T02"],
    ["/admin/extension/external/:id/edit", "Sa connexion", "T04"],
    ["/admin/extension/add", "Ajouter une ressource externe", "T02"],
    ["/admin/extension/add/:kind", "Sa connexion", "T04"],
    ["/admin/members", "Membres", "T02"],
    ["/admin/members/new", "Nouveau membre", "T04"],
    ["/admin/members/:id", "Modifier un membre", "T04"],
    ["/admin/members/:id/invitation", "Son invitation", "T04"],
    ["/admin/members/:id/consoles", "Ses consoles", "T05"],
    ["/admin/members/:id/saves", "Ses sauvegardes", "T02"],
    ["/admin/members/:id/usage", "Ses données d'utilisation", "T07"],
    ["/admin/members/:id/usage/sessions", "Ses parties", "T02"],
    ["/admin/usage", "Données d'utilisation", "T07"],
    ["/admin/usage/games", "Les jeux joués", "T02"],
    ["/admin/usage/settings", "Ce qu'on retient", "T05"],
    ["/admin/federation", "Les fédérations", "T02"],
    ["/admin/pairing-code", "Rajouter une fédération", "T04"],
    ["/admin/discovery", "Fédérer mes contenus", "T04"],
    ["/admin/federation/servers/:id", "Un serveur jumelé", "T05"],
    ["/admin/federation/servers/:id/relayed", "Ses serveurs relayés", "T02"],
    ["/admin/federation/servers/:id/name", "Son nom", "T04"],
    ["/admin/federation/tokens/:id", "Un accès délivré", "T05"],
    ["/admin/federation/tokens/:id/name", "Son nom", "T04"],
    ["/admin/vpn", "VPN", "T05"],
    ["/admin/vpn/endpoint", "Son adresse publique", "T04"],
    ["/admin/vpn/new", "Un appareil de plus", "T04"],
    ["/admin/plugins", "Plugins", "T02"],
    ["/admin/plugins/metadata", "Fournisseur de métadonnées", "T02"],
    ["/admin/plugins/metadata/:service", "Un service de métadonnées", "T04"],
    ["/admin/plugins/cast", "Google Cast", "T05"],
    ["/admin/plugins/cast/application", "Son application", "T04"],
    ["/admin/cache", "Cache", "T02"],
    ["/admin/logs", "Journaux", "T02"],
    ["/admin/logs/settings", "Ce que les journaux gardent", "T05"],
    ["/admin/logs/view/*", "Un journal", "T02"],
    ["/about/this-server", "Ce serveur", "T03"],
    ["/about/gameflex", "GameFlex", "T03"],
    ["/about/licence", "Licence", "T03"],
    ["/about/credits", "Crédits", "T02"],
    ["/about/downloads", "Téléchargements", "T03"],
    ["/about/support-us", "Nous soutenir", "T03"],
    ["/auth/logout", "Se déconnecter", "T03"],
].map(([path, name, template]) => ({ path, name, template }));
