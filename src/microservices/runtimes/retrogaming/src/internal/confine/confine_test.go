package confine

import (
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// Le port mène à la partie, dans les deux sens, et laisse répondre celui dont l'autre côté a fini de parler (une requête HTTP dont le
// corps est complet).
func TestTheDoormanCarriesBothWays(t *testing.T) {
	inside, err := socket(filepath.Join(t.TempDir(), "game.sock"))
	if err != nil {
		t.Fatal(err)
	}
	defer inside.Close()
	go func() {
		for {
			game, err := inside.Accept()
			if err != nil {
				return
			}
			go func() {
				heard, _ := io.ReadAll(game)
				_, _ = game.Write([]byte("reçu : " + string(heard)))
				_ = game.Close()
			}()
		}
	}()
	outside, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer outside.Close()
	go bringIn(outside, func() (net.Conn, error) { return net.Dial("unix", inside.Addr().String()) })

	page, err := net.Dial("tcp", outside.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer page.Close()
	_ = page.SetDeadline(time.Now().Add(5 * time.Second))
	spoken := strings.Repeat("une image ", 100_000)
	if _, err := page.Write([]byte(spoken)); err != nil {
		t.Fatal(err)
	}
	_ = page.(*net.TCPConn).CloseWrite()
	answer, err := io.ReadAll(page)
	if err != nil || string(answer) != "reçu : "+spoken {
		t.Errorf("%d octets rendus, %v", len(answer), err)
	}
}

// La partie n'écoute pas encore : la connexion se ferme, l'appelant réessaie (retro_relay.go du kernel), et le portier reste ouvert.
func TestAnAbsentGameClosesTheConnection(t *testing.T) {
	path := filepath.Join(t.TempDir(), "game.sock")
	outside, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer outside.Close()
	go bringIn(outside, func() (net.Conn, error) { return net.Dial("unix", path) })

	knock := func() string {
		page, err := net.Dial("tcp", outside.Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		defer page.Close()
		_ = page.SetDeadline(time.Now().Add(5 * time.Second))
		heard, _ := io.ReadAll(page)

		return string(heard)
	}
	if heard := knock(); heard != "" {
		t.Errorf("sans partie, %q", heard)
	}
	inside, err := socket(path)
	if err != nil {
		t.Fatal(err)
	}
	defer inside.Close()
	go func() {
		game, err := inside.Accept()
		if err == nil {
			_, _ = game.Write([]byte("la partie"))
			_ = game.Close()
		}
	}()
	if heard := knock(); heard != "la partie" {
		t.Errorf("la partie écoute, %q", heard)
	}
}

// Ce que la partie reçoit : aucun réseau, son utilisateur, et de tous les droits celui de lire.
func TestTheGameIsConfined(t *testing.T) {
	arguments := confined(1000, 1001, []int{44, 990}, "/app/retrogaming", GameCommand, "abc")
	line := strings.Join(arguments, " ")
	for _, wanted := range []string{
		"--net -- setpriv --reuid=1000 --regid=1001 --groups=44,990 --no-new-privs", "--inh-caps=-all,+dac_read_search",
		"--ambient-caps=-all,+dac_read_search", "--bounding-set=-all,+dac_read_search", "-- /app/retrogaming retrogaming-game abc",
	} {
		if !strings.Contains(line, wanted) {
			t.Errorf("%q manque à %q", wanted, line)
		}
	}
	if line := strings.Join(confined(1000, 1000, nil, "jeu"), " "); !strings.Contains(line, "--clear-groups") {
		t.Errorf("sans carte graphique, ses groupes tombent : %q", line)
	}
}

func TestTheGameOnlyKnowsItsSockets(t *testing.T) {
	got := gameEnvironment([]string{
		"HOME=/root", "SAVES_PATH=/gameflex/saves", "GAMEFLEX_CHILD_PORT=9601", "GAMEFLEX_GAME_USER=1000:1000",
		"GAMEFLEX_GATEWAY_URL=http://127.0.0.1:10202", "GAMEFLEX_KERNEL_URL=http://127.0.0.1:10201", "GAMEFLEX_FPS=60",
	})
	want := []string{
		"SAVES_PATH=/gameflex/saves", "GAMEFLEX_FPS=60", "GAMEFLEX_GATEWAY_URL=unix:/run/gameflex/server.sock",
		"GAMEFLEX_KERNEL_URL=unix:/run/gameflex/server.sock", "HOME=" + os.TempDir(),
	}
	if !slices.Equal(got, want) {
		t.Errorf("reçu %q", got)
	}
}

// Sans utilisateur, ou sous celui du portier, la partie ne démarre pas.
func TestTheGameUserIsRequired(t *testing.T) {
	if uid, gid, err := gameUser("1000:1001"); uid != 1000 || gid != 1001 || err != nil {
		t.Errorf("1000:1001 → %d:%d, %v", uid, gid, err)
	}
	for _, wrong := range []string{"", "1000", "root:root", "-1:0", "65533:65533"} {
		if _, _, err := gameUser(wrong); err == nil {
			t.Errorf("%q accepté", wrong)
		}
	}
}

// CE QUE LA PARTIE JOINT : son image à la passerelle, par un WebSocket, et ses propres routes au kernel. Ni une autre partie, ni le reste
// de l'API.
func TestTheGameOnlyReachesItsOwnRoutes(t *testing.T) {
	var asked []string
	upgrader := websocket.Upgrader{}
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		stream, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer stream.Close()
		_, frame, _ := stream.ReadMessage()
		_ = stream.WriteMessage(websocket.BinaryMessage, append([]byte(r.Header.Get("X-Internal-Secret")+" "), frame...))
	}))
	defer gateway.Close()
	kernel := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { asked = append(asked, r.URL.Path) }))
	defer kernel.Close()
	t.Setenv("GAMEFLEX_GATEWAY_URL", gateway.URL)
	t.Setenv("GAMEFLEX_KERNEL_URL", kernel.URL)
	toGateway, gatewayErr := service("GAMEFLEX_GATEWAY_URL")
	toKernel, kernelErr := service("GAMEFLEX_KERNEL_URL")
	if gatewayErr != nil || kernelErr != nil {
		t.Fatal(gatewayErr, kernelErr)
	}
	door := httptest.NewServer(wayOut("abc", toGateway, toKernel))
	defer door.Close()

	stream, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(door.URL, "http")+"/internal/stream/ws?sessionId=abc",
		http.Header{"X-Internal-Secret": {"s3cret"}})
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	image := strings.Repeat("x", 200_000)
	_ = stream.WriteMessage(websocket.BinaryMessage, []byte(image))
	if _, answer, err := stream.ReadMessage(); err != nil || string(answer) != "s3cret "+image {
		t.Errorf("la passerelle : %d octets, %v", len(answer), err)
	}
	for path, want := range map[string]int{
		"/internal/sessions/abc/mirror": http.StatusOK, "/internal/sessions/autre/mirror": http.StatusNotFound,
		"/api/v1/capabilities": http.StatusNotFound, "/internal/sessions/abc/../../../api/v1/users": http.StatusNotFound,
	} {
		response, err := http.Get(door.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		_ = response.Body.Close()
		if response.StatusCode != want {
			t.Errorf("%s : %d, attendu %d", path, response.StatusCode, want)
		}
	}
	if !slices.Equal(asked, []string{"/internal/sessions/abc/mirror"}) {
		t.Errorf("le kernel a reçu %q", asked)
	}
	t.Setenv("GAMEFLEX_GATEWAY_URL", "")
	if _, err := service("GAMEFLEX_GATEWAY_URL"); err == nil {
		t.Error("sans passerelle, la partie ne démarre pas")
	}
}

// Un fichier ordinaire du dossier (une entrée « by-path ») n'est pas une carte.
func TestOnlyDevicesOpenTheGraphicsCard(t *testing.T) {
	directory := t.TempDir()
	if err := os.WriteFile(filepath.Join(directory, "renderD128"), nil, 0o660); err != nil {
		t.Fatal(err)
	}
	if groups := graphics(filepath.Join(directory, "*"), 1000); len(groups) != 0 {
		t.Errorf("groupes %v", groups)
	}
}

// Un cœur qui tombe : Docker dit 139, et le kernel le lit (docker.WaitBoot) ; le portier rend le même code.
func TestTheExitCodeIsTheGames(t *testing.T) {
	for script, want := range map[string]int{"exit 0": 0, "exit 3": 3, "kill -SEGV $$": 139} {
		command := exec.Command("sh", "-c", script)
		_ = command.Run()
		if got := exitCode(command.ProcessState); got != want {
			t.Errorf("%q : %d, attendu %d", script, got, want)
		}
	}
}
