// Package confine — UNE PARTIE RÉTRO TOURNE ENFERMÉE (chantier 113, étape 2).
//
// Un jeu est un fichier venu d'internet, lu par un cœur en C dans le processus de la partie : un fichier piégé peut lui faire exécuter
// ce qu'il veut. La partie tournait en root, sur le réseau du serveur, et montait en écriture les sauvegardes de tous les comptes. Elle
// a maintenant ce qu'a un jeu Windows depuis le 2026-12-05 (streamex, consoles/pc/sandbox.sh) :
//
//   - UN UTILISATEUR SANS DROITS, celui que le kernel nomme (GAMEFLEX_GAME_USER) : il ne possède que les sauvegardes de son joueur ;
//   - AUCUNE CAPACITÉ, sauf lire (dac_read_search) : une bibliothèque a des fichiers de n'importe quel propriétaire, et la partie ne les
//     a qu'en lecture seule ;
//   - AUCUN RÉSEAU : ni internet, ni la maison, ni les services du serveur.
//
// LE PORTIER (Enter), premier processus du conteneur, la relie au reste par deux prises : il lui mène ce qui arrive sur son port, et ne
// porte dehors que son image, à la passerelle, et ce qu'elle dit d'elle-même au kernel (door.go). Il rend ses droits dès que la partie
// est lancée. Si elle ne peut pas être enfermée, elle ne démarre pas.
package confine

import (
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
)

const (
	// GameCommand — la partie elle-même, une fois enfermée (cmd/retrogaming).
	GameCommand = "retrogaming-game"
	// GameSocket — la prise où elle écoute.
	GameSocket = directory + "/game/game.sock"

	// directory — les prises, dans le conteneur. Celle de la partie a son dossier, le seul où elle écrit.
	directory = "/run/gameflex"
	// serverSocket — la prise du portier, où la partie trouve la passerelle et le kernel.
	serverSocket = directory + "/server.sock"

	// doorkeeper — l'utilisateur du portier, ses droits rendus. Jamais celui de la partie : elle entrerait dans son processus, qui a le
	// réseau.
	doorkeeper = 65533
)

// Enter lance la partie enfermée, tient sa porte, et rend le code de sortie de la partie. Le conteneur vit autant qu'elle.
func Enter(sessionID string) int {
	code, err := enter(sessionID)
	if err != nil {
		slog.Error("the game cannot be locked in", "session_id", sessionID, "error", err)

		return 1
	}

	return code
}

func enter(sessionID string) (int, error) {
	uid, gid, err := gameUser(os.Getenv("GAMEFLEX_GAME_USER"))
	if err != nil {
		return 0, err
	}
	gateway, err := service("GAMEFLEX_GATEWAY_URL")
	if err != nil {
		return 0, err
	}
	kernel, err := service("GAMEFLEX_KERNEL_URL")
	if err != nil {
		return 0, err
	}

	// LES PRISES D'ABORD : la partie s'y branche dès qu'elle démarre.
	home := filepath.Dir(GameSocket)
	if err := os.MkdirAll(home, 0o755); err != nil {
		return 0, err
	}
	if err := os.Chown(home, uid, gid); err != nil {
		return 0, err
	}
	outside, err := net.Listen("tcp", "0.0.0.0:"+os.Getenv("GAMEFLEX_CHILD_PORT"))
	if err != nil {
		return 0, err
	}
	inside, err := socket(serverSocket)
	if err != nil {
		return 0, err
	}

	program, err := os.Executable()
	if err != nil {
		return 0, err
	}
	game := exec.Command("unshare", confined(uid, gid, graphics("/dev/dri/*", uid), program, GameCommand, sessionID)...)
	game.Env = gameEnvironment(os.Environ())
	game.Stdout, game.Stderr = os.Stdout, os.Stderr
	// LA LAISSE : fermée, la partie s'arrête proprement (sa cartouche écrite). Le portier n'a pas le droit de lui envoyer un signal, et
	// une laisse se ferme aussi toute seule s'il meurt.
	leash, err := game.StdinPipe()
	if err != nil {
		return 0, err
	}
	if err := game.Start(); err != nil {
		return 0, err
	}
	if err := resign(); err != nil {
		_ = game.Process.Kill()

		return 0, fmt.Errorf("rights not given back: %w", err)
	}

	go bringIn(outside, func() (net.Conn, error) { return net.Dial("unix", GameSocket) })
	go func() {
		slog.Error("the game's way out is closed", "error", http.Serve(inside, wayOut(sessionID, gateway, kernel)))
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGTERM, syscall.SIGINT)
	go func() {
		<-stop
		_ = leash.Close()
	}()

	var ended *exec.ExitError
	if err := game.Wait(); err != nil && !errors.As(err, &ended) {
		return 0, err
	}

	return exitCode(game.ProcessState), nil
}

// OnRelease attend, dans la partie, que le portier lâche la laisse : le conteneur s'arrête.
func OnRelease(stop func()) {
	go func() {
		_, _ = io.Copy(io.Discard, os.Stdin)
		stop()
	}()
}

// Listen ouvre la prise de la partie, où son portier mène ce qui arrive sur son port.
func Listen() (net.Listener, error) { return socket(GameSocket) }

// socket — une prise ouverte aux deux utilisateurs du conteneur : ce qui passe par elle s'authentifie déjà (le jeton du joueur, le secret
// de la partie).
func socket(path string) (net.Listener, error) {
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	listener, err := net.Listen("unix", path)
	if err != nil {
		return nil, err
	}

	return listener, os.Chmod(path, 0o666)
}

// confined — les arguments d'`unshare` : le programme, sans réseau, sous cet utilisateur et sans ses droits.
func confined(uid, gid int, groups []int, program ...string) []string {
	arguments := []string{"--net", "--", "setpriv", "--reuid=" + strconv.Itoa(uid), "--regid=" + strconv.Itoa(gid)}
	if len(groups) == 0 {
		arguments = append(arguments, "--clear-groups")
	} else {
		names := make([]string, len(groups))
		for i, group := range groups {
			names[i] = strconv.Itoa(group)
		}
		arguments = append(arguments, "--groups="+strings.Join(names, ","))
	}
	arguments = append(arguments, "--no-new-privs")
	for _, set := range []string{"--inh-caps", "--ambient-caps", "--bounding-set"} {
		arguments = append(arguments, set+"=-all,+dac_read_search")
	}

	return append(append(arguments, "--"), program...)
}

// graphics — LA CARTE GRAPHIQUE DE LA PARTIE : les groupes qui lui ouvrent ses nœuds (« render », dont le numéro change d'un serveur à
// l'autre). Un nœud que root garde pour lui seul, comme sur certains NAS, lui est donné : il n'existe que dans ce conteneur.
func graphics(nodes string, uid int) []int {
	var groups []int
	paths, _ := filepath.Glob(nodes)
	for _, path := range paths {
		info, err := os.Stat(path)
		if err != nil || info.Mode()&os.ModeCharDevice == 0 || info.Mode()&0o006 == 0o006 {
			continue
		}
		if info.Mode()&0o060 != 0o060 {
			if err := os.Chown(path, uid, -1); err != nil {
				slog.Warn("graphics card closed to the game", "node", path, "error", err)
			}

			continue
		}
		if group := int(info.Sys().(*syscall.Stat_t).Gid); !slices.Contains(groups, group) {
			groups = append(groups, group)
		}
	}

	return groups
}

// gameEnvironment — ce que la partie reçoit : son environnement, la passerelle et le kernel par la prise du portier, et un dossier
// personnel où écrire (celui de root ne lui est pas ouvert).
func gameEnvironment(environment []string) []string {
	theirs := slices.DeleteFunc(slices.Clone(environment), func(variable string) bool {
		name, _, _ := strings.Cut(variable, "=")

		return slices.Contains([]string{"GAMEFLEX_CHILD_PORT", "GAMEFLEX_GAME_USER", "GAMEFLEX_GATEWAY_URL", "GAMEFLEX_KERNEL_URL", "HOME"}, name)
	})

	return append(theirs, "GAMEFLEX_GATEWAY_URL=unix:"+serverSocket, "GAMEFLEX_KERNEL_URL=unix:"+serverSocket, "HOME="+os.TempDir())
}

// gameUser — « 1000:1000 », le propriétaire des sauvegardes (docker.CreateAndStartRetro).
func gameUser(user string) (uid, gid int, err error) {
	owner, group, _ := strings.Cut(user, ":")
	uid, uidErr := strconv.Atoi(owner)
	gid, gidErr := strconv.Atoi(group)
	if uidErr != nil || gidErr != nil || uid < 0 || gid < 0 || uid == doorkeeper {
		return 0, 0, fmt.Errorf("GAMEFLEX_GAME_USER %q", user)
	}

	return uid, gid, nil
}

// service — où le portier joint un service du serveur, d'après la variable qui porte son adresse.
func service(variable string) (*url.URL, error) {
	address, err := url.Parse(os.Getenv(variable))
	if err != nil || address.Host == "" {
		return nil, fmt.Errorf("%s %q", variable, os.Getenv(variable))
	}

	return address, nil
}

// resign — le portier rend ses droits : un utilisateur à lui, sans groupe ni capacité.
func resign() error {
	if err := syscall.Setgroups([]int{}); err != nil {
		return err
	}
	if err := syscall.Setgid(doorkeeper); err != nil {
		return err
	}

	return syscall.Setuid(doorkeeper)
}

// exitCode — le code de sortie de la partie, tel que Docker le dirait si elle était seule : 128 et le signal, quand un cœur l'a tuée.
func exitCode(state *os.ProcessState) int {
	if status, ok := state.Sys().(syscall.WaitStatus); ok && status.Signaled() {
		return 128 + int(status.Signal())
	}

	return state.ExitCode()
}
