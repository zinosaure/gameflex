// Package webpage sert la page construite — le dossier `dist/` de webpack :
// ses fichiers avec leur consigne de cache, et `index.html` pour toute adresse
// de navigation.
//
// UN SEUL EXEMPLAIRE pour les hôtes qui servent la page sans serveur de
// développement : le kernel du téléphone, et le frontal d'une installation
// publique (`microservices/edge`). Le code vivait dans le kernel du téléphone ;
// il en est sorti le 2026-09-15, quand le frontal en a eu besoin à son tour.
package webpage

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// CE QUE LE NAVIGATEUR A LE DROIT DE GARDER (item 121).
//
// Après une mise à jour de l'APK, la page a tourné seize secondes sur
// l'ancienne interface avant de se recharger (relevé le 2026-09-15 dans le
// journal du téléphone). Le service worker n'y est pas pour grand-chose : il
// va déjà chercher la page et `bundle.js` sur le réseau d'abord. Mais ce
// « réseau » passe par le cache HTTP du navigateur, et le serveur ne disait
// RIEN de la durée de vie de ses fichiers — ni `Cache-Control`, ni date
// d'expiration. Un navigateur a le droit, dans ce cas, d'estimer lui-même
// qu'un fichier est encore frais à partir de sa date de modification, et de
// le resservir sans rien demander.
//
// Or `index.html` et `bundle.js` changent de contenu SANS changer de nom. Ils
// sont donc servis en `no-cache` : le navigateur peut les garder, mais doit
// demander avant chaque usage — un 304 quand rien n'a bougé, le fichier neuf
// sinon.
//
// CE QUI PORTE L'EMPREINTE DE SON CONTENU ne change jamais sous la même
// adresse, et se garde sans redemander : un morceau et une police dans leur nom
// (`122.45943f554fd7242a675e.bundle.js`), `bundle.js` à sa suite, l'adresse que
// la page lui donne (`bundle.js?7093cdbc680e8f852ba2`). Loin du serveur, chaque
// question épargnée est un aller-retour de moins à l'ouverture (2026-12-30).
// Le serveur de développement a la même règle (`webpack.config.js`,
// FINGERPRINT).

// hashedAsset reconnaît une empreinte telle que webpack l'écrit : dans un nom
// (`output.chunkFilename`), ou derrière lui (HtmlWebpackPlugin, `hash`).
var hashedAsset = regexp.MustCompile(`\.[0-9a-f]{16,}\.|\?[0-9a-f]{16,}$`)

// CacheControl — la consigne de cache d'un fichier de la page, à son adresse
// (`address` : son chemin, et ce qui suit son `?`).
func CacheControl(address string) string {
	if hashedAsset.MatchString(filepath.Base(address)) {
		return "public, max-age=31536000, immutable"
	}

	return "no-cache"
}

// Handler sert webRoot : un fichier qui existe, sinon `index.html` pour une
// adresse de l'application (fileAddress).
//
// LE REPLI VERS LA PAGE NE VAUT QUE POUR LA NAVIGATION : `/settings`,
// `/retrogaming/nes`. Appliqué à `/api/…`, il transforme une route manquante
// en réponse 200 qui contient du HTML — et la page, qui attendait du JSON,
// annonce « Unexpected token '<' » sans dire de quelle requête il s'agit.
//
// C'est arrivé DEUX fois sur le téléphone. Le 2026-09-04, `/api/v1/users/12`
// tombait ici parce que le préfixe était monté sans barre finale : modifier un
// membre répondait « réponse serveur invalide ». Le 2026-09-05,
// `/api/v1/facade/sessions` et `/api/v1/sessions/{id}` — les deux replis REST
// de la page — n'étaient pas servis du tout.
//
// Deux causes différentes, un seul symptôme illisible. La garde ci-dessous
// rend le diagnostic immédiat : un 404 JSON nomme la route qui manque. Même
// garde pour `/internal/`, le service à service, qu'aucune page ne demande.
func Handler(webRoot string) http.Handler {
	fileServer := http.FileServer(http.Dir(webRoot))

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		clean := filepath.Clean("/" + r.URL.Path)

		if strings.HasPrefix(clean, "/api/") || strings.HasPrefix(clean, "/internal/") {
			notFound(w, clean)

			return
		}

		full := filepath.Join(webRoot, clean)
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			w.Header().Set("Cache-Control", CacheControl(clean+"?"+r.URL.RawQuery))
			fileServer.ServeHTTP(w, r)

			return
		}

		// UN FICHIER ABSENT NON PLUS NE DOIT PAS RENDRE LA PAGE — même
		// raison que pour `/api/`, un cran plus loin.
		//
		// `/downloads/gameflex.apk` répondait 200 avec `index.html` sur le
		// téléphone : l'APK n'y est délibérément PAS embarquée (elle ne
		// s'embarque pas elle-même), donc le chemin n'existe pas. Un
		// téléchargeur enregistrait alors 668 octets de HTML sous un nom en
		// `.apk`, et l'installation échouait sans que rien ne dise pourquoi
		// (2026-09-10).
		if fileAddress(webRoot, clean) {
			http.NotFound(w, r)

			return
		}

		w.Header().Set("Cache-Control", CacheControl("index.html"))
		http.ServeFile(w, r, filepath.Join(webRoot, "index.html"))
	})
}

// downloadsFolder — le dossier des téléchargements, que la construction retire
// exprès de chaque copie de la page (l'APK ne s'embarque pas elle-même,
// mobile/docker-entrypoint.sh ; l'image du frontal ne l'a jamais) : absent, il
// reste un dossier de fichiers.
const downloadsFolder = "downloads"

// fileAddress — une adresse absente désigne-t-elle un FICHIER de la page (le
// 404 du navigateur), ou une adresse de l'application (la page) ?
//
// L'EXTENSION NE SUFFIT PLUS À LE DIRE (chantier 56, #701). Elle tranchait
// seule : tout ce qui avait un point répondait 404. Or les adresses de la page
// portent des noms de fichiers — le jeu d'une console
// (`/retrogaming/nes/games/Zelda (USA).zip`), le chemin d'un journal —, et le
// serveur de développement les sert (`historyApiFallback`, `disableDotRule`) :
// rechargée ici, la même adresse répondait 404.
//
// Un fichier de la page vit à sa racine (un morceau, le manifeste, une icône)
// ou dans un de ses dossiers (`images/`, `fonts/`, `licenses/`, et
// `downloads/` même absent). Une adresse de l'application commence par un
// segment qui n'est ni l'un ni l'autre (`/retrogaming`, `/settings`) : elle
// rend la page, point ou pas. Le dossier se lit à la requête : la page peut
// changer sous le serveur (une nouvelle APK la recopie).
//
// Sans extension, ou en `.html`, une adresse rend toujours la page.
func fileAddress(webRoot, clean string) bool {
	if extension := filepath.Ext(clean); extension == "" || extension == ".html" {
		return false
	}
	first, _, nested := strings.Cut(strings.TrimPrefix(clean, "/"), "/")
	if !nested || first == downloadsFolder {
		return true
	}
	info, err := os.Stat(filepath.Join(webRoot, first))

	return err == nil && info.IsDir()
}

// notFound — le 404 JSON d'une route qui n'existe pas, sous la forme de toutes
// les réponses d'API.
func notFound(w http.ResponseWriter, path string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusNotFound)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"success":      false,
		"errorMessage": "no such route: " + path,
	})
}
