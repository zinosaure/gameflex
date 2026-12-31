import { useEffect, useState } from "react";

// CE QUI SE VOIT À L'ÉCRAN, ET SEULEMENT CELA : une carte hors de la file qui défile ne demande pas ses images, la partie d'un
// autre n'ouvre pas sa vidéo. `once` : vu une fois, c'est acquis (une image) ; sinon la réponse suit (une vidéo se coupe
// quand sa carte s'en va). `margin` : combien avant d'y arriver. Un navigateur sans IntersectionObserver montre tout.
export function useOnScreen(ref, { once = false, margin = "0px", share = 0 } = {}) {
    const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");

    useEffect(() => {
        const node = ref.current;

        if (!node || typeof IntersectionObserver === "undefined") {
            return undefined;
        }
        const observer = new IntersectionObserver(([entry]) => {
            setSeen(entry.isIntersecting);

            if (entry.isIntersecting && once) {
                observer.disconnect();
            }
        }, { rootMargin: margin, threshold: share });
        observer.observe(node);

        return () => observer.disconnect();
    }, [ref, once, margin, share]);

    return seen;
}
