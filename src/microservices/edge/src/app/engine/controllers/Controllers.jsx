import React from "react";
import ControllerLayout from "../stream/onscreen/Controllers.jsx";
import { CONTROLLER_PRESETS } from "./presets.js";

// ControllerLayout's `callbacks` prop is keyed BY BUTTON NAME (see
// its ColumnZone -> PlaceButton: `callback = callbacks[b.name] || {}`), not
// a single flat {onmousedown,onmouseup,onanalogmove} object — that mismatch
// (every wrapper below used to build the flat shape) meant callbacks[name]
// was always undefined, so callback.onmousedown was always undefined too:
// every press silently went nowhere, on every controller. Built once here,
// generically, from whichever preset's own button list, instead of
// duplicating a (wrong) shape in each wrapper.
function buildCallbacks(presetName, onButtonDown, onButtonUp, onAnalogMove, onTouch) {
    const preset = CONTROLLER_PRESETS[presetName];
    const callbacks = {};
    for (const b of preset?.buttons || []) {
        callbacks[b.name] = {
            onmousedown: () => onButtonDown?.(b.name),
            onmouseup: () => onButtonUp?.(b.name),
            // Analog sticks call `callback.onmove` (not onanalogmove — see
            // PlaceButton's updateFromEvent/onPointerUp/onPointerCancel),
            // with just (x, y); the button name is closed over here instead
            // of being passed through, since onMove isn't itself a real
            // DOM/React event and never fires from the JSX prop of that
            // name a few lines below it in ControllerLayout.jsx.
            onmove: (x, y) => onAnalogMove?.(b.name, x, y),
        };
        // LE PAVÉ TACTILE, QUAND LA PLATEFORME SAIT LE SERVIR. ControllerLayout
        // dessine alors une surface au lieu d'un bouton (TouchpadSurface) ; le
        // clic, lui, reste onmousedown/onmouseup. Sans `onTouch`, TOUCHPAD
        // reste le simple clic qu'il a toujours été.
        if (b.name === "TOUCHPAD" && onTouch) {
            callbacks[b.name].ontouch = onTouch;
        }
    }
    return callbacks;
}

function makeController(presetName) {
    // canDrawButton : transmis tel quel — un gabarit peut porter un bouton
    // que la console de la session ne sait pas servir (voir son propre
    // commentaire dans ControllerLayout). Absent, tout est dessiné.
    // onTouch(doigt, posé, x, y) : voir buildCallbacks.
    return function Controller({ onButtonDown, onButtonUp, onAnalogMove, onTouch, opacity, canDrawButton }) {
        return (
            <ControllerLayout
                name={presetName}
                callbacks={buildCallbacks(presetName, onButtonDown, onButtonUp, onAnalogMove, onTouch)}
                opacity={opacity}
                canDrawButton={canDrawButton}
            />
        );
    };
}

// Retro Gaming
export const DefaultGamepad = makeController("default");
// PS1
export const PS1 = makeController("ps1");
// PS1/PS2 DualShock
export const DualShock = makeController("dualshock");
// PS3 DualShock3
export const DualShock3 = makeController("dualshock3");
// PS4/PS5 DualSense
export const DualSense = makeController("dualsense");
// PSP/PSVita
export const PSP = makeController("psp");
// Gameboy Advance (GBA)
export const GBA = makeController("gba");
// Genesis
export const Genesis = makeController("genesis");
// Nintendo Entertainment System (NES)
export const NES = makeController("nes");
// Super Nintendo Entertainment System (SNES)
export const SNES = makeController("snes");
// Nintendo 64 (N64)
export const N64 = makeController("n64");
// GameCube
export const GameCube = makeController("gamecube");
// Wii
export const Wii = makeController("wii");
// Dreamcast
export const Dreamcast = makeController("dreamcast");
// Saturn
export const Saturn = makeController("saturn");
// Master System
export const MasterSystem = makeController("sms");
// Neo Geo Pocket
export const NeoGeoPocket = makeController("ngp");
// Neo Geo
export const NeoGeo = makeController("neogeo");
// PC Engine
export const PCEngine = makeController("pce");
// Nintendo Switch (Joy-Con)
export const JoyCon = makeController("joycon");
// Xbox (360 layout)
export const Xbox = makeController("xbox");
// Un jeu PC ou Steam, le mode souris allumé
export const Mouse = makeController("mouse");

// Exported so stream/shared/controller-layout.js (the single resolver
// every platform's Player.jsx now goes through) can look up a component by
// preset name without a second copy of this table.
export const PRESET_COMPONENT_BY_NAME = {
    default: DefaultGamepad,
    ps1: PS1,
    dualshock: DualShock,
    dualshock3: DualShock3,
    dualsense: DualSense,
    psp: PSP,
    gba: GBA,
    genesis: Genesis,
    nes: NES,
    snes: SNES,
    n64: N64,
    gamecube: GameCube,
    wii: Wii,
    dreamcast: Dreamcast,
    saturn: Saturn,
    sms: MasterSystem,
    ngp: NeoGeoPocket,
    neogeo: NeoGeo,
    pce: PCEngine,
    joycon: JoyCon,
    xbox: Xbox,
};
