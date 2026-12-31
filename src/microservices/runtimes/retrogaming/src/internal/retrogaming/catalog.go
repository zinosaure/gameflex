package retrogaming

// LE JEU D'UN LANCEMENT, SUR LE DISQUE. Le kernel donne une référence, dérivée de la console et du nom de l'entrée SUR LE
// DISQUE (le dossier d'un jeu, ou le fichier libre avec son extension) : la retrouver, c'est lire le dossier de SA console et
// dériver chaque nom. Rien d'autre ne se lit (`#1064`) : ce paquet relisait le catalogue de toutes les consoles à chaque
// partie, dossiers de jeux compris, ce qui la faisait attendre un disque lent ou occupé.
//
// LA MÊME RÈGLE QUE LE KERNEL, mot pour mot (`kernel/.../retro_files/catalog.go`, readConsole) : deux lectures qui ne
// listent pas la même chose, c'est un jeu listé qui ne se lance pas. Un fichier que la console n'accepte pas n'est pas un
// jeu, ni une entrée cachée. La référence elle-même est figée par un test doré, le même dans les deux paquets.
import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"gameflex/consoles"
	"github.com/google/uuid"
)

// romNamespace is an arbitrary fixed UUID used only as the namespace input
// to each ROM's deterministic id below — has no meaning of its own, just
// needs to stay constant across restarts.
var romNamespace = uuid.MustParse("2f6b8f2e-8f0a-4e9d-9a4f-6a2f8b6f2f20")

func deriveRomID(consoleID, entryName string) string {
	return uuid.NewSHA1(romNamespace, []byte(consoleID+"/"+entryName)).String()
}

func isHidden(name string) bool {
	return strings.HasPrefix(name, ".")
}

// safeJoin joins root with the given untrusted path segments and rejects
// anything that would escape root (path traversal via ".." or an absolute
// segment) — segments come straight from URL parameters.
func safeJoin(root string, segments ...string) (string, error) {
	joined := filepath.Join(append([]string{root}, segments...)...)
	cleanRoot := filepath.Clean(root)
	if joined != cleanRoot && !strings.HasPrefix(joined, cleanRoot+string(filepath.Separator)) {
		return "", fmt.Errorf("invalid path")
	}
	return joined, nil
}

// ResolveRom — où est le jeu `reference` de cette console : son dossier (isDir, un jeu en plusieurs fichiers), ou son fichier.
func ResolveRom(root, consoleID, reference string) (path string, isDir bool, err error) {
	consoleDir, err := safeJoin(root, consoleID)
	if err != nil {
		return "", false, err
	}
	entries, err := os.ReadDir(consoleDir)
	if err != nil {
		return "", false, err
	}
	for _, entry := range entries {
		name := entry.Name()
		if isHidden(name) || deriveRomID(consoleID, name) != reference {
			continue
		}
		if !entry.IsDir() && !consoles.Accepts(consoleID, name) {
			continue
		}

		return filepath.Join(consoleDir, name), entry.IsDir(), nil
	}

	return "", false, os.ErrNotExist
}
