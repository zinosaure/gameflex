import { useEffect, useState } from "react";

// LES PIXELS DU JEU, À SES PROPORTIONS — #908 (le porteur, 2026-12-09 : A, « la résolution choisie devient un
// plafond », puis A, « la page rétablit les proportions »).
//
// Une partie rétro n'envoie plus son image agrandie jusqu'à la résolution choisie : elle envoie les pixels du jeu, à deux
// fois sa taille, et dit ses proportions (`aspect`, dans le message « quality » de la passerelle). Une Super Nintendo part
// en 512x448 et s'affiche en 4:3 : c'est la page qui l'étire, et qui l'agrandit pixels nets (`image-rendering:
// pixelated`), comme le serveur le faisait au plus proche voisin. Un flux sans proportions (streamex, Remote Play, le
// téléphone, un jeu plus grand que la résolution choisie) se montre tel qu'il est.
//
// UNE MISE À L'ÉCHELLE, PAS UNE AUTRE BOÎTE. L'élément garde sa place et sa taille dans la page (`object-fit: contain`) :
// seul son dessin s'étire, d'un `transform` calculé sur sa boîte et sur la taille de l'image. Le doigt d'un écran tactile
// (useTouchScreen) se lit dans le repère propre de l'élément, que la mise à l'échelle n'altère pas.
//
// Une image RÉDUITE (une vignette de *Live now*) se lisse : au plus proche, réduire saute des pixels.
//
// LE FILTRE DE CET ÉCRAN (#929) : « sharp » garde les pixels nets ; « smooth » laisse le navigateur lisser
// l'agrandissement ; « crt », l'écran cathodique, se dessine par-dessus (CrtPicture.jsx), sur l'image nette.

// plausibleAspect — des proportions qui peuvent être celles d'un écran, comme le serveur les filtre
// (engine.PlausibleAspect).
export const plausibleAspect = (aspect) => Number.isFinite(aspect) && aspect >= 0.1 && aspect <= 10;

// containIn — le plus grand rectangle aux proportions `aspect` dans une boîte `width`×`height`.
export const containIn = (width, height, aspect) => {
    const drawnWidth = Math.min(width, height * aspect);

    return { width: drawnWidth, height: drawnWidth / aspect };
};

// useGamePixels — le style à ajouter au <video> pour dessiner l'image à `aspect` (null : tel qu'il est), selon le filtre
// de cet écran (`filter`).
export function useGamePixels(videoRef, aspect, filter = "sharp") {
    const [style, setStyle] = useState(null);

    useEffect(() => {
        const video = videoRef.current;

        if (!video || !plausibleAspect(aspect)) {
            setStyle(null);

            return undefined;
        }
        const measure = () => {
            const { clientWidth, clientHeight, videoWidth, videoHeight } = video;

            if (!clientWidth || !clientHeight || !videoWidth || !videoHeight) {
                setStyle(null);

                return;
            }
            const drawn = containIn(clientWidth, clientHeight, videoWidth / videoHeight);
            const wanted = containIn(clientWidth, clientHeight, aspect);
            const scaleX = wanted.width / drawn.width;
            const scaleY = wanted.height / drawn.height;
            const stretched = Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001;
            const enlarged = wanted.width * (window.devicePixelRatio || 1) >= videoWidth;
            const next = {
                transform: stretched ? `scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})` : undefined,
                imageRendering: enlarged && filter !== "smooth" ? "pixelated" : undefined,
            };
            setStyle((current) => (current?.transform === next.transform && current?.imageRendering === next.imageRendering ? current : next));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(video);
        // La taille de l'image change avec le canevas de la partie (une PlayStation qui passe en 640x480).
        video.addEventListener("resize", measure);

        return () => {
            observer.disconnect();
            video.removeEventListener("resize", measure);
        };
    }, [videoRef, aspect, filter]);

    return style;
}
