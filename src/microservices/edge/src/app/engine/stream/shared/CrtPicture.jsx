import React, { useEffect, useRef } from "react";
import { containIn, plausibleAspect } from "./hooks/use-game-pixels.js";

// L'ÉCRAN CATHODIQUE — #929 (le porteur, 2026-12-09, dans #92 : « On m'a demandé si l'encodeur avait du framegen ou
// correcteur pour rendre les pixels plus "beau" sur grand écran comme une télé » ; puis : par console, « Pixels nets »
// par défaut, le rétro seulement).
//
// La partie envoie les pixels du jeu, à deux fois sa taille (#908), avec ses proportions et le nombre de pixels du flux
// par pixel du jeu (`scale`, dit par la passerelle). Ce canevas les redessine sur la carte graphique de CET écran, à
// chaque image que la vidéo présente (`requestVideoFrameCallback`) : une ligne de balayage par ligne du jeu (224 pour
// une Super Nintendo, pas les 448 du flux), plus large quand elle est claire, un masque de luminophores rouge, vert et
// bleu, une légère courbure. Le serveur n'en sait rien.
//
// PAR-DESSUS LA VIDÉO, QUI RESTE LÀ. Le canevas couvre la boîte de l'élément <video> (mêmes `offsetLeft`, `offsetTop`,
// largeur et hauteur : ils ont le même parent positionné, SessionStream) et laisse passer le doigt
// (`pointer-events: none`). Le toucher de la DS (useTouchScreen), le compteur d'images présentées et l'image dans
// l'image lisent toujours la vidéo. L'image dans l'image la montre donc sans filtre.
//
// IL S'EFFACE plutôt que de mal dessiner : sans WebGL, sans `scale` (un flux qui n'est pas aux pixels du jeu), ou quand
// une ligne du jeu aurait moins de deux pixels de l'écran (une vignette, une fenêtre minuscule). La vidéo nette reste
// alors seule.

const VERTEX = `
attribute vec2 position;
varying vec2 uv;
void main() {
    uv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
}`;

// `source` : la taille du jeu, en pixels du jeu ; `screen` : celle du dessin, en pixels de l'écran ; `mask` : 1 quand un
// pixel du jeu couvre au moins trois pixels de l'écran en largeur (sinon le masque moirerait).
const FRAGMENT = `
precision mediump float;
uniform sampler2D frame;
uniform vec2 source;
uniform vec2 screen;
uniform float mask;
varying vec2 uv;

vec3 linear(vec3 color) { return color * color; }

// Une ligne du jeu, à la position x (en pixels du jeu) : la couleur des deux pixels les plus proches, lue à leur centre
// (exacte, que le flux soit à la taille du jeu ou à deux fois), mêlée seulement sur le tiers de pixel de leur jointure.
vec3 line(float x, float index) {
    float left = floor(x - 0.5);
    float between = smoothstep(0.33, 0.67, x - 0.5 - left);
    float y = (index + 0.5) / source.y;
    vec3 a = linear(texture2D(frame, vec2((left + 0.5) / source.x, y)).rgb);
    vec3 b = linear(texture2D(frame, vec2((left + 1.5) / source.x, y)).rgb);
    return mix(a, b, between);
}

// Le faisceau : sa lumière à la distance d de sa ligne, plus large quand elle est claire.
float beam(float d, vec3 color) {
    float width = mix(0.34, 0.56, sqrt(dot(color, vec3(0.2126, 0.7152, 0.0722))));
    return exp(-(d * d) / (width * width));
}

void main() {
    // La courbure : le bord de l'image rentre un peu, les coins tombent dans le noir.
    vec2 centred = uv * 2.0 - 1.0;
    centred *= 1.0 + vec2(0.022, 0.032) * centred.yx * centred.yx;
    vec2 at = centred * 0.5 + 0.5;
    if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
    }
    vec2 game = at * source;
    float y = game.y - 0.5;
    float index = floor(y);
    float d = y - index;
    vec3 above = line(game.x, clamp(index, 0.0, source.y - 1.0));
    vec3 below = line(game.x, clamp(index + 1.0, 0.0, source.y - 1.0));
    vec3 color = above * beam(d, above) + below * beam(1.0 - d, below);
    if (mask > 0.5) {
        float column = mod(floor(gl_FragCoord.x), 3.0);
        vec3 phosphor = column < 1.0 ? vec3(1.0, 0.78, 0.78) : column < 2.0 ? vec3(0.78, 1.0, 0.78) : vec3(0.78, 0.78, 1.0);
        color *= phosphor;
    }
    // Les lignes et le masque assombrissent : la lumière rendue, puis le bord adouci d'un pixel de l'écran.
    color = sqrt(clamp(color * 1.45, 0.0, 1.0));
    vec2 border = min(at, 1.0 - at) * screen;
    color *= clamp(min(border.x, border.y), 0.0, 1.0);
    gl_FragColor = vec4(color, 1.0);
}`;

function compile(gl, type, text) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);

    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

// crtRenderer — le programme WebGL du canevas, ou null si l'appareil ne le permet pas.
function crtRenderer(canvas) {
    const gl = canvas.getContext("webgl", { alpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });

    if (!gl) {
        return null;
    }
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);

    if (!vertex || !fragment) {
        return null;
    }
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        return null;
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // Une image vidéo n'a pas une taille en puissance de deux : ni mipmap, ni répétition.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const uniforms = {
        source: gl.getUniformLocation(program, "source"),
        screen: gl.getUniformLocation(program, "screen"),
        mask: gl.getUniformLocation(program, "mask"),
    };

    // draw — l'image du moment de `video`, dans le rectangle `rect` du canevas (pixels de l'écran, origine en bas à
    // gauche), pour un jeu de `source` pixels.
    return (video, rect, source) => {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        gl.viewport(rect.x, rect.y, rect.width, rect.height);
        gl.uniform2f(uniforms.source, source.width, source.height);
        gl.uniform2f(uniforms.screen, rect.width, rect.height);
        gl.uniform1f(uniforms.mask, rect.width / source.width >= 3 ? 1 : 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
}

// Au plus 4K de pixels dessinés : au-delà, la carte d'une TV peinerait pour un dessin qu'on ne verrait pas.
const MAX_PIXELS = 3840 * 2160;

export function CrtPicture({ videoRef, aspect, scale }) {
    const canvasRef = useRef(null);

    useEffect(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;

        if (!video || !canvas || !plausibleAspect(aspect) || !(scale > 0)) {
            return undefined;
        }
        let draw = crtRenderer(canvas);
        let frame = null;
        let handle = null;
        let stopped = false;
        const lost = (event) => {
            event.preventDefault();
            draw = null;
            canvas.style.display = "none";
        };
        canvas.addEventListener("webglcontextlost", lost);

        // measure — le canevas sur la boîte de la vidéo, et le rectangle de l'image dedans ; null quand il s'efface.
        const measure = () => {
            const { offsetLeft, offsetTop, offsetWidth, offsetHeight, videoWidth, videoHeight } = video;

            if (!draw || !offsetWidth || !offsetHeight || !videoWidth || !videoHeight) {
                return null;
            }
            const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (offsetWidth * offsetHeight)));
            const width = Math.round(offsetWidth * ratio);
            const height = Math.round(offsetHeight * ratio);
            const picture = containIn(width, height, aspect);
            const source = { width: videoWidth / scale, height: videoHeight / scale };

            // Moins de deux pixels de l'écran par ligne du jeu : pas de ligne de balayage à tracer.
            if (picture.height < 2 * source.height) {
                return null;
            }
            Object.assign(canvas.style, { left: `${offsetLeft}px`, top: `${offsetTop}px`, width: `${offsetWidth}px`, height: `${offsetHeight}px` });
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width;
                canvas.height = height;
            }
            // Arrondi vers l'extérieur : l'image nette de la vidéo, dessous, ne dépasse d'aucun bord.
            const x = Math.floor((width - picture.width) / 2);
            const y = Math.floor((height - picture.height) / 2);
            const rect = { x, y, width: Math.ceil((width + picture.width) / 2) - x, height: Math.ceil((height + picture.height) / 2) - y };

            return { rect, source };
        };
        const paint = () => {
            frame = measure();
            canvas.style.display = frame ? "block" : "none";

            if (frame) {
                draw(video, frame.rect, frame.source);
            }
        };
        // À chaque image que la vidéo présente ; sans `requestVideoFrameCallback`, à chaque image de l'écran.
        const next = () => {
            if (stopped) {
                return;
            }
            paint();
            handle = typeof video.requestVideoFrameCallback === "function" ? video.requestVideoFrameCallback(next) : requestAnimationFrame(next);
        };
        next();
        const observer = new ResizeObserver(paint);
        observer.observe(video);
        video.addEventListener("resize", paint);

        return () => {
            stopped = true;
            observer.disconnect();
            video.removeEventListener("resize", paint);
            canvas.removeEventListener("webglcontextlost", lost);

            if (typeof video.cancelVideoFrameCallback === "function" && handle !== null) {
                video.cancelVideoFrameCallback(handle);
            } else if (handle !== null) {
                cancelAnimationFrame(handle);
            }
            canvas.style.display = "none";
        };
    }, [videoRef, aspect, scale]);

    return <canvas ref={canvasRef} data-picture-filter="crt" style={{ position: "absolute", display: "none", pointerEvents: "none" }} />;
}
