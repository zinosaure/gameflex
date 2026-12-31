package api

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"gameflex/credential/internal/auth"
)

// usageBench — un serveur par ses vraies routes, avec deux comptes : marc, un joueur, et admin.
type usageBench struct {
	t           *testing.T
	server      *Server
	db          *sql.DB
	marc, admin string
}

func newUsageBench(t *testing.T) usageBench {
	t.Helper()
	server, db := tokenServer(t)
	server.mux = http.NewServeMux()
	server.routes()
	marc, err := auth.CreateToken(server.config.JWTSecret, 2, "marc", auth.RoleUser, 0)
	if err != nil {
		t.Fatal(err)
	}
	admin, err := auth.CreateToken(server.config.JWTSecret, 1, "admin", auth.RoleAdmin, 0)
	if err != nil {
		t.Fatal(err)
	}

	return usageBench{t: t, server: server, db: db, marc: marc, admin: admin}
}

func (bench usageBench) call(method, path, body, bearer string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	if bearer != "" {
		request.Header.Set("Authorization", "Bearer "+bearer)
	}
	recorder := httptest.NewRecorder()
	bench.server.ServeHTTP(recorder, request)

	return recorder
}

func (bench usageBench) usage(path, bearer string) usageResponse {
	bench.t.Helper()
	answer := bench.call(http.MethodGet, path, "", bearer)
	var body struct {
		Item usageResponse `json:"item"`
	}
	if answer.Code != http.StatusOK || json.Unmarshal(answer.Body.Bytes(), &body) != nil {
		bench.t.Fatalf("%s = %d %s", path, answer.Code, answer.Body.String())
	}

	return body.Item
}

// play — ouvrir une ligne ; 0 quand le serveur ne la retient pas.
func (bench usageBench) play(bearer, role, console, reference, title, session string) int64 {
	bench.t.Helper()
	answer := bench.call(http.MethodPost, "/api/v1/history/start",
		fmt.Sprintf(`{"console_id":%q,"reference":%q,"title":%q,"go_session_id":%q,"role":%q}`, console, reference, title, session, role), bearer)
	var body struct {
		Item *historyResponse `json:"item"`
	}
	if (answer.Code != http.StatusCreated && answer.Code != http.StatusOK) || json.Unmarshal(answer.Body.Bytes(), &body) != nil {
		bench.t.Fatalf("le début d'une partie = %d %s", answer.Code, answer.Body.String())
	}
	if body.Item == nil {
		return 0
	}

	return body.Item.ID
}

// past — reculer le début d'une ligne.
func (bench usageBench) past(id int64, minutes int) {
	bench.t.Helper()
	started := time.Now().UTC().Add(-time.Duration(minutes) * time.Minute).Format("2006-01-02 15:04:05.999999")
	if _, err := bench.db.Exec(`UPDATE usage.play_history SET started_at = ? WHERE id = ?`, started, id); err != nil {
		bench.t.Fatal(err)
	}
}

func (bench usageBench) patch(id int64, change, bearer string) int {
	return bench.call(http.MethodPatch, fmt.Sprintf("/api/v1/history/%d", id), change, bearer).Code
}

// LES DONNÉES D'UTILISATION (chantier 109, `#989`) : par les vraies routes. Une partie s'ouvre et se ferme avec ses
// octets ; chacun voit les siennes, l'administration celles de tous et d'un membre ; le kernel ferme ce qu'une page a
// laissé ouvert ; l'administration efface ; une autre page (un serveur ami) y joint l'historique.
func TestTheUsageDataOfAnAccountAndOfTheServer(t *testing.T) {
	bench := newUsageBench(t)
	server, db, marc, admin, call, usage, past := bench.server, bench.db, bench.marc, bench.admin, bench.call, bench.usage, bench.past
	start := func(bearer, console, reference, title, session string) int64 {
		return bench.play(bearer, "owner", console, reference, title, session)
	}

	mario := start(marc, "nes", "smb", "Super Mario Bros.", "retro-1")
	past(mario, 90)
	if answer := call(http.MethodPatch, fmt.Sprintf("/api/v1/history/%d", mario), `{"bytes_received":5000000}`, marc); answer.Code != http.StatusOK {
		t.Fatalf("les octets en passant = %d %s", answer.Code, answer.Body.String())
	}
	// Redits plus bas en partant (une page qui a recompté) : ils ne baissent pas.
	if answer := call(http.MethodPatch, fmt.Sprintf("/api/v1/history/%d", mario), `{"ended":true,"bytes_received":4000000}`, marc); answer.Code != http.StatusOK {
		t.Fatalf("la fin de la partie = %d %s", answer.Code, answer.Body.String())
	}
	// Une partie de PS5 que la page n'a jamais fermée : le kernel la ferme à l'arrêt de sa session.
	astro := start(marc, "ps5", "astro", "Astro Bot", "streamex-1")
	past(astro, 30)
	// Celle d'un autre compte, sur la même console.
	zelda := start(admin, "nes", "zelda", "The Legend of Zelda", "retro-2")
	past(zelda, 10)
	// Une partie d'il y a deux mois : hors des 30 derniers jours.
	old := start(marc, "snes", "smw", "Super Mario World", "retro-0")
	if _, err := db.Exec(`UPDATE usage.play_history SET started_at = ?, ended_at = ? WHERE id = ?`,
		time.Now().UTC().AddDate(0, -2, 0).Format("2006-01-02 15:04:05"), time.Now().UTC().AddDate(0, -2, 0).Add(time.Hour).Format("2006-01-02 15:04:05"), old); err != nil {
		t.Fatal(err)
	}

	// Le refus de ce qui ne désigne aucun jeu, et d'octets négatifs.
	for _, body := range []string{`{"console_id":"nes","reference":"","role":"owner"}`, `{"console_id":"nes","reference":"smb"}`,
		`{"console_id":"nes","reference":"smb","role":"admin"}`} {
		if answer := call(http.MethodPost, "/api/v1/history/start", body, marc); answer.Code != http.StatusUnprocessableEntity {
			t.Fatalf("un début de %s = %d", body, answer.Code)
		}
	}
	if answer := call(http.MethodPatch, fmt.Sprintf("/api/v1/history/%d", mario), `{"bytes_received":-1}`, marc); answer.Code != http.StatusUnprocessableEntity {
		t.Fatalf("des octets négatifs = %d", answer.Code)
	}
	// La ligne d'un autre compte ne se touche pas.
	if answer := call(http.MethodPatch, fmt.Sprintf("/api/v1/history/%d", zelda), `{"ended":true}`, marc); answer.Code != http.StatusNotFound {
		t.Fatalf("la ligne d'un autre = %d", answer.Code)
	}

	// Le kernel : la partie de PS5 finie ; sans le secret, rien.
	if answer := call(http.MethodPost, "/internal/history/close", `{"session_id":"streamex-1"}`, ""); answer.Code != http.StatusUnauthorized {
		t.Fatalf("la fermeture sans le secret = %d", answer.Code)
	}
	closeCall := func(body string) {
		t.Helper()
		request := httptest.NewRequest(http.MethodPost, "/internal/history/close", strings.NewReader(body))
		request.Header.Set("X-Internal-Secret", testInternalSecret)
		recorder := httptest.NewRecorder()
		server.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusOK {
			t.Fatalf("la fermeture par le kernel = %d %s", recorder.Code, recorder.Body.String())
		}
	}
	closeCall(`{"session_id":"streamex-1"}`)

	// Les trente derniers jours, aujourd'hui compris, comme le calendrier de la page les rend.
	month := fmt.Sprintf("?from=%s&to=%s", time.Now().UTC().AddDate(0, 0, -30).Format("2006-01-02"), time.Now().UTC().Format("2006-01-02"))
	mine := usage("/api/v1/history/usage"+month, marc)
	if mine.Totals.Sessions != 2 || mine.Totals.Games != 2 || mine.Totals.Consoles != 2 || mine.Totals.Measured != 1 || mine.Totals.Bytes != 5000000 {
		t.Fatalf("mes totaux sur 30 jours = %+v", mine.Totals)
	}
	if seconds := mine.Totals.Seconds; seconds < 119*60 || seconds > 121*60 {
		t.Fatalf("mon temps de jeu = %d s, attendu deux heures", seconds)
	}
	if len(mine.Games) != 2 || mine.Games[0].Reference != "smb" || mine.Games[0].Title != "Super Mario Bros." || mine.Games[0].Bytes != 5000000 {
		t.Fatalf("mes jeux = %+v", mine.Games)
	}
	if len(mine.Consoles) != 2 || mine.Consoles[0].ConsoleID != "nes" {
		t.Fatalf("mes consoles = %+v", mine.Consoles)
	}
	if len(mine.Sessions) != 2 || mine.Sessions[0].Reference != "astro" || mine.Sessions[0].EndedAt == nil || mine.Sessions[0].Bytes != nil {
		t.Fatalf("mes parties = %+v", mine.Sessions)
	}
	if all := usage("/api/v1/history/usage", marc); all.Totals.Sessions != 3 || all.From != "" || all.To != "" {
		t.Fatalf("toutes mes parties = %+v", all.Totals)
	}
	// Un seul côté : depuis un jour, ou jusqu'à un jour (la veille d'aujourd'hui laisse la seule partie d'il y a deux mois).
	if since := usage("/api/v1/history/usage?from="+time.Now().UTC().AddDate(0, 0, -30).Format("2006-01-02"), marc); since.Totals.Sessions != 2 {
		t.Fatalf("depuis trente jours = %+v", since.Totals)
	}
	if until := usage("/api/v1/history/usage?to="+time.Now().UTC().AddDate(0, 0, -1).Format("2006-01-02"), marc); until.Totals.Sessions != 1 || until.Games[0].Reference != "smw" {
		t.Fatalf("jusqu'à hier = %+v", until.Totals)
	}
	// Un jour illisible, une période à l'envers : refusés.
	for _, query := range []string{"?from=26/12/2026", "?from=2026-12-26&to=2026-12-01", "?to=2026-13-01"} {
		if answer := call(http.MethodGet, "/api/v1/history/usage"+query, "", marc); answer.Code != http.StatusUnprocessableEntity {
			t.Fatalf("la période %s = %d", query, answer.Code)
		}
	}

	// L'administration : le serveur, puis un membre ; un membre ne voit pas celles des autres.
	if answer := call(http.MethodGet, "/api/v1/users/usage", "", marc); answer.Code != http.StatusForbidden {
		t.Fatalf("le serveur pour un membre = %d", answer.Code)
	}
	whole := usage("/api/v1/users/usage"+month, admin)
	if whole.Totals.Sessions != 3 || whole.Totals.Players != 2 || whole.Totals.Games != 3 || len(whole.Members) != 2 || whole.Members[0].Username != "marc" {
		t.Fatalf("le serveur sur 30 jours = %+v, membres %+v", whole.Totals, whole.Members)
	}
	if whole.Sessions != nil {
		t.Fatalf("le serveur montre des parties une à une : %+v", whole.Sessions)
	}
	if member := usage("/api/v1/users/2/usage"+month, admin); member.Totals.Sessions != 2 || len(member.Sessions) != 2 {
		t.Fatalf("un membre pour l'administration = %+v", member.Totals)
	}
	if answer := call(http.MethodGet, "/api/v1/users/99/usage", "", admin); answer.Code != http.StatusNotFound {
		t.Fatalf("un membre qui n'existe pas = %d", answer.Code)
	}

	// Au démarrage du kernel : seules les parties qui tournent encore restent ouvertes.
	again := start(marc, "nes", "smb", "Super Mario Bros.", "retro-3")
	running := start(admin, "nes", "zelda", "The Legend of Zelda", "retro-4")
	closeCall(`{"running":["retro-4"]}`)
	var openRows int
	if err := db.QueryRow(`SELECT COUNT(*) FROM usage.play_history WHERE ended_at IS NULL`).Scan(&openRows); err != nil || openRows != 1 {
		t.Fatalf("lignes ouvertes après le démarrage = %d (%v), attendu la seule partie en cours", openRows, err)
	}
	var stillOpen int64
	if err := db.QueryRow(`SELECT id FROM usage.play_history WHERE ended_at IS NULL`).Scan(&stillOpen); err != nil || stillOpen != running || again == running {
		t.Fatalf("la ligne restée ouverte = %d, attendu %d", stillOpen, running)
	}
	// Celles d'une partie qui ne tourne plus : leur fin est inconnue, elles ne comptent aucun temps (la partie de
	// Zelda, ouverte il y a dix minutes, n'en compte plus).
	if member := usage("/api/v1/users/1/usage"+month, admin); member.Totals.Sessions != 2 || member.Totals.Seconds > 5 {
		t.Fatalf("les parties d'une partie finie sans fin connue = %+v", member.Totals)
	}

	// Une autre page (un serveur ami où ce compte joue) : le pré-vol et la lecture répondent.
	for _, path := range []string{"/api/v1/history/start", "/api/v1/history/usage", fmt.Sprintf("/api/v1/history/%d", mario)} {
		request := httptest.NewRequest(http.MethodOptions, path, nil)
		request.Header.Set("Origin", "https://autre.example")
		recorder := httptest.NewRecorder()
		server.ServeHTTP(recorder, request)
		if recorder.Header().Get("Access-Control-Allow-Origin") != "*" || recorder.Code >= 300 {
			t.Fatalf("le pré-vol de %s = %d", path, recorder.Code)
		}
	}

	// Effacer : un membre, puis tout le serveur ; un membre ne le peut pas.
	if answer := call(http.MethodDelete, "/api/v1/users/usage", "", marc); answer.Code != http.StatusForbidden {
		t.Fatalf("effacer le serveur pour un membre = %d", answer.Code)
	}
	if answer := call(http.MethodDelete, "/api/v1/users/2/usage", "", admin); answer.Code != http.StatusOK || !strings.Contains(answer.Body.String(), `"removed":4`) {
		t.Fatalf("effacer un membre = %d %s", answer.Code, answer.Body.String())
	}
	if left := usage("/api/v1/users/usage", admin); left.Totals.Sessions != 2 || left.Totals.Players != 1 {
		t.Fatalf("après un membre effacé = %+v", left.Totals)
	}
	if answer := call(http.MethodDelete, "/api/v1/users/usage", "", admin); answer.Code != http.StatusOK {
		t.Fatalf("effacer le serveur = %d", answer.Code)
	}
	if empty := usage("/api/v1/users/usage", admin); empty.Totals.Sessions != 0 || len(empty.Members) != 0 || len(empty.Games) != 0 {
		t.Fatalf("après le serveur effacé = %+v", empty)
	}
}

// REJOINDRE ET REGARDER (`#930` ; le porteur, 2026-12-09 : « le nombre de partie rejoint en tant que joueur (incluant le
// temps), le nombre de partie watched (incluant le temps) ») : une partie rejointe compte dans mon temps de jeu et à part ;
// une partie regardée à part seulement, ses octets avec les autres. Qui regarde puis prend une manette a joué ; l'inverse ne
// se dit pas.
func TestJoinedAndWatchedGamesHaveTheirOwnCount(t *testing.T) {
	bench := newUsageBench(t)
	own := bench.play(bench.marc, "owner", "nes", "smb", "Super Mario Bros.", "retro-1")
	bench.past(own, 60)
	joined := bench.play(bench.marc, "player", "snes", "mk", "Super Mario Kart", "retro-2")
	bench.past(joined, 30)
	watched := bench.play(bench.marc, "spectator", "ps5", "astro", "Astro Bot", "streamex-1")
	bench.past(watched, 15)
	taken := bench.play(bench.marc, "spectator", "snes", "mk", "Super Mario Kart", "retro-3")
	bench.past(taken, 10)
	if code := bench.patch(taken, `{"role":"player"}`, bench.marc); code != http.StatusOK {
		t.Fatalf("prendre une manette = %d", code)
	}
	if code := bench.patch(joined, `{"role":"spectator"}`, bench.marc); code != http.StatusUnprocessableEntity {
		t.Fatalf("redevenir spectateur = %d", code)
	}
	for id, bytes := range map[int64]int{own: 1000, joined: 200, watched: 30, taken: 4} {
		if code := bench.patch(id, fmt.Sprintf(`{"ended":true,"bytes_received":%d}`, bytes), bench.marc); code != http.StatusOK {
			t.Fatalf("la fin d'une partie = %d", code)
		}
	}
	bench.play(bench.admin, "spectator", "nes", "smb", "Super Mario Bros.", "retro-1")

	mine := bench.usage("/api/v1/history/usage", bench.marc)
	minutes := func(seconds int64) int64 { return (seconds + 30) / 60 }
	if totals := mine.Totals; totals.Sessions != 3 || minutes(totals.Seconds) != 100 || totals.Bytes != 1234 || totals.Games != 2 || totals.Consoles != 2 ||
		totals.Joined.Sessions != 2 || minutes(totals.Joined.Seconds) != 40 || totals.Watched.Sessions != 1 || minutes(totals.Watched.Seconds) != 15 {
		t.Fatalf("mes totaux = %+v", totals)
	}
	if len(mine.Consoles) != 2 || mine.Consoles[0].ConsoleID != "nes" || mine.Consoles[1].ConsoleID != "snes" {
		t.Fatalf("une console seulement regardée est jouée : %+v", mine.Consoles)
	}
	roles := map[string]int{}
	for _, session := range mine.Sessions {
		roles[session.Role]++
	}
	if len(mine.Sessions) != 4 || roles["owner"] != 1 || roles["player"] != 2 || roles["spectator"] != 1 {
		t.Fatalf("mes parties une à une = %+v", mine.Sessions)
	}
	// Le serveur : deux comptes, mais un seul joueur ; qui n'a fait que regarder est là, sans temps de jeu.
	whole := bench.usage("/api/v1/users/usage", bench.admin)
	if whole.Totals.Players != 1 || whole.Totals.Watched.Sessions != 2 || len(whole.Members) != 2 || whole.Members[0].Username != "marc" ||
		whole.Members[1].Username != "admin" || whole.Members[1].Sessions != 0 || whole.Members[1].Seconds != 0 {
		t.Fatalf("le serveur = %+v, membres %+v", whole.Totals, whole.Members)
	}
}

// CE QUE LE SERVEUR RETIENT SE CHOISIT (`#930`) : tout au départ ; ce qui est éteint ne s'écrit pas, et la page le sait ; ce
// qui était déjà écrit reste ; un membre ne choisit pas. Supprimer un compte emporte ses parties, dans leur propre base.
func TestTheServerChoosesWhatItKeeps(t *testing.T) {
	bench := newUsageBench(t)
	const settings = "/api/v1/users/usage/settings"
	read := func(answer *httptest.ResponseRecorder) usageKept {
		t.Helper()
		var body struct {
			Item usageKept `json:"item"`
		}
		if answer.Code != http.StatusOK || json.Unmarshal(answer.Body.Bytes(), &body) != nil {
			t.Fatalf("les réglages = %d %s", answer.Code, answer.Body.String())
		}

		return body.Item
	}
	if kept := read(bench.call(http.MethodGet, settings, "", bench.admin)); kept != (usageKept{Played: true, Joined: true, Watched: true, Received: true}) {
		t.Fatalf("au départ = %+v", kept)
	}
	before := bench.play(bench.marc, "spectator", "nes", "smb", "Super Mario Bros.", "retro-0")
	for _, bearer := range []string{bench.marc, ""} {
		if answer := bench.call(http.MethodPut, settings, `{"played":false}`, bearer); answer.Code == http.StatusOK {
			t.Fatalf("un membre choisit : %d", answer.Code)
		}
	}
	// Un réglage que la demande ne nomme pas garde sa valeur.
	if kept := read(bench.call(http.MethodPut, settings, `{"watched":false,"received":false}`, bench.admin)); kept != (usageKept{Played: true, Joined: true}) {
		t.Fatalf("après le choix = %+v", kept)
	}

	if id := bench.play(bench.marc, "spectator", "nes", "smb", "Super Mario Bros.", "retro-1"); id != 0 {
		t.Fatalf("une partie regardée est retenue : %d", id)
	}
	own := bench.play(bench.marc, "owner", "nes", "smb", "Super Mario Bros.", "retro-1")
	if own == 0 || bench.patch(own, `{"ended":true,"bytes_received":5000}`, bench.marc) != http.StatusOK {
		t.Fatal("sa propre partie n'est plus retenue")
	}
	mine := bench.usage("/api/v1/history/usage", bench.marc)
	if mine.Totals.Sessions != 1 || mine.Totals.Bytes != 0 || mine.Totals.Measured != 0 || mine.Totals.Watched.Sessions != 1 || mine.Kept.Watched || !mine.Kept.Played {
		t.Fatalf("mes données = %+v, retenu %+v", mine.Totals, mine.Kept)
	}
	// Les parties rejointes éteintes à leur tour : qui regardait depuis avant et prend une manette reste compté comme
	// spectateur, sa ligne est déjà là.
	read(bench.call(http.MethodPut, settings, `{"joined":false}`, bench.admin))
	if bench.patch(before, `{"role":"player"}`, bench.marc) != http.StatusOK || bench.usage("/api/v1/history/usage", bench.marc).Totals.Joined.Sessions != 0 {
		t.Fatal("une partie rejointe est retenue")
	}

	if answer := bench.call(http.MethodDelete, "/api/v1/users/2", "", bench.admin); answer.Code >= 300 {
		t.Fatalf("supprimer marc = %d %s", answer.Code, answer.Body.String())
	}
	var left int
	if err := bench.db.QueryRow(`SELECT COUNT(*) FROM usage.play_history`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("les parties de marc après lui = %d (%v)", left, err)
	}
}

// LES DERNIERS JEUX (chantier 111, `#1039`) : chacun une fois, par sa dernière partie, du plus récent au plus ancien ; ni ceux qu'on
// a seulement regardés, ni ceux des autres.
func TestMyLastGamesComeByTheirLastSession(t *testing.T) {
	bench := newUsageBench(t)
	play := func(bearer, role, reference, title string, minutes, lasted int) {
		id := bench.play(bearer, role, "nes", reference, title, fmt.Sprintf("%s-%d", reference, minutes))
		bench.past(id, minutes)
		if _, err := bench.db.Exec(`UPDATE usage.play_history SET ended_at = datetime(started_at, ?) WHERE id = ?`, fmt.Sprintf("+%d minutes", lasted), id); err != nil {
			t.Fatal(err)
		}
	}
	play(bench.marc, "owner", "smb", "Super Mario Bros.", 300, 60)
	play(bench.marc, "player", "zelda", "The Legend of Zelda", 200, 30)
	play(bench.marc, "owner", "smb", "Super Mario Bros.", 100, 10)
	play(bench.marc, "spectator", "metroid", "Metroid", 50, 10)
	play(bench.admin, "owner", "kirby", "Kirby's Adventure", 20, 10)

	answer := bench.call(http.MethodGet, "/api/v1/history/recent", "", bench.marc)
	var body struct {
		Item struct {
			Kept  bool         `json:"kept"`
			Games []recentGame `json:"games"`
		} `json:"item"`
	}
	if answer.Code != http.StatusOK || json.Unmarshal(answer.Body.Bytes(), &body) != nil {
		t.Fatalf("mes derniers jeux = %d %s", answer.Code, answer.Body.String())
	}
	games := body.Item.Games
	if !body.Item.Kept || len(games) != 2 || games[0].Reference != "smb" || games[1].Reference != "zelda" {
		t.Fatalf("mes derniers jeux = %+v", body.Item)
	}
	if games[0].Seconds < 9*60 || games[0].Seconds > 11*60 || games[0].Title != "Super Mario Bros." {
		t.Errorf("la dernière partie de Super Mario Bros. = %+v, attendu dix minutes", games[0])
	}
}

// LES HEURES ONT TOUJOURS LEUR FUSEAU (`#1050`), lues dans une colonne ou calculées, et un jour est celui de qui regarde : une partie
// commencée à 0 h 30 à Paris le 28 est du 28 pour Paris, du 27 en UTC.
func TestTheHoursCarryTheirZoneAndADayIsTheOneOfTheReader(t *testing.T) {
	bench := newUsageBench(t)
	id := bench.play(bench.marc, "owner", "nes", "smb", "Super Mario Bros.", "retro-1")
	if _, err := bench.db.Exec(`UPDATE usage.play_history SET started_at = '2026-12-27 23:30:00.5', ended_at = '2026-12-27 23:40:00' WHERE id = ?`, id); err != nil {
		t.Fatal(err)
	}
	mine := bench.usage("/api/v1/history/usage", bench.marc)
	if mine.Sessions[0].StartedAt != "2026-12-27T23:30:00.5Z" || mine.Games[0].LastPlayed != "2026-12-27T23:30:00.5Z" {
		t.Errorf("le début d'une partie : %v dans la liste, %v dans son jeu", mine.Sessions[0].StartedAt, mine.Games[0].LastPlayed)
	}
	for query, sessions := range map[string]int64{
		"?from=2026-12-28&to=2026-12-28":                                   0,
		"?from=2026-12-27&to=2026-12-27":                                   1,
		"?from=2026-12-27T23:00:00.000Z&to=2026-12-28T23:00:00.000Z":       1,
		"?from=2026-12-28T00:00:00%2B01:00&to=2026-12-29T00:00:00%2B01:00": 1,
		"?from=2026-12-26T23:00:00.000Z&to=2026-12-27T23:00:00.000Z":       0,
	} {
		if got := bench.usage("/api/v1/history/usage"+query, bench.marc).Totals.Sessions; got != sessions {
			t.Errorf("la période %s : %d partie(s), attendu %d", query, got, sessions)
		}
	}
}

// LE TEMPS DE JEU HEURE PAR HEURE (`#1066`, le graphique de la page) : chaque heure où une partie a commencé, en UTC, avec
// le temps de ces parties, de la plus ancienne ; regarder n'y compte pas, et la période le borne comme le reste.
func TestThePlayTimeComesHourByHour(t *testing.T) {
	bench := newUsageBench(t)
	line := func(role, started, ended string) {
		t.Helper()
		id := bench.play(bench.marc, role, "nes", "smb", "Super Mario Bros.", "retro-1")
		if _, err := bench.db.Exec(`UPDATE usage.play_history SET started_at = ?, ended_at = ? WHERE id = ?`, started, ended, id); err != nil {
			t.Fatal(err)
		}
	}
	line("owner", "2026-12-27 21:10:00.5", "2026-12-27 21:40:00.5")
	line("player", "2026-12-27 21:55:00", "2026-12-27 23:55:00")
	line("spectator", "2026-12-27 22:00:00", "2026-12-27 23:00:00")
	line("owner", "2026-12-20 09:59:59", "2026-12-20 10:00:59")

	for query, want := range map[string]string{
		"":                               "2026-12-20T09:00:00Z 60, 2026-12-27T21:00:00Z 9000",
		"?from=2026-12-21&to=2026-12-31": "2026-12-27T21:00:00Z 9000",
		"?from=2026-12-28":               "",
	} {
		told := []string{}
		for _, hour := range bench.usage("/api/v1/history/usage"+query, bench.marc).Hours {
			told = append(told, fmt.Sprintf("%s %d", hour.At, hour.Seconds))
		}
		if got := strings.Join(told, ", "); got != want {
			t.Fatalf("%q : %q, attendu %q", query, got, want)
		}
	}
	if answer := bench.call(http.MethodGet, "/api/v1/users/usage?from=2026-12-28", "", bench.admin).Body.String(); !strings.Contains(answer, `"hours":[]`) {
		t.Fatalf("sans partie, une liste vide : %s", answer)
	}
}
