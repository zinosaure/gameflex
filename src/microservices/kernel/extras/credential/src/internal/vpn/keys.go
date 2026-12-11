package vpn

// LES CLÉS. Celle du serveur vit dans `vpn.key`, au dossier des clés du service (`keys/`, à part de la base, comme
// celle de la double authentification) : une copie de la base seule ne permet pas de se faire passer pour ce serveur.
// Celles des appareils : chaque appareil tire la sienne et ne donne que sa clé publique ; seul un appareil sans
// GameFlex (l'application WireGuard d'un téléphone) reçoit une paire tirée ici, une fois, dans son fichier `.conf`. Un
// GameFlex qui rejoint d'autres serveurs (GameFlex OS, l'AppImage, l'application ; V4) garde SA clé de client dans
// `vpn-client.key`, à côté : la même machine peut être serveur, et ses deux rôles n'ont pas la même identité.

import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/crypto/curve25519"
)

// KeySize — une clé de WireGuard : 32 octets, une clé Curve25519.
const KeySize = 32

const (
	keyFile       = "vpn.key"
	clientKeyFile = "vpn-client.key"
)

// Key — une clé de WireGuard.
type Key [KeySize]byte

// String — la clé en base64, comme l'écrivent `wg` et les fichiers `.conf`.
func (key Key) String() string { return base64.StdEncoding.EncodeToString(key[:]) }

// ParseKey — une clé en base64.
func ParseKey(text string) (Key, error) {
	var key Key
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(text))
	if err != nil || len(raw) != KeySize {
		return key, errors.New("vpn: not a WireGuard key")
	}
	copy(key[:], raw)

	return key, nil
}

// NewPrivateKey — une clé privée tirée au hasard, bornée comme Curve25519 le veut.
func NewPrivateKey() (Key, error) {
	var key Key
	if _, err := rand.Read(key[:]); err != nil {
		return key, err
	}
	key[0] &= 248
	key[31] = (key[31] & 127) | 64

	return key, nil
}

// Public — la clé publique de cette clé privée.
func (key Key) Public() Key {
	var public Key
	derived, err := curve25519.X25519(key[:], curve25519.Basepoint)
	if err == nil {
		copy(public[:], derived)
	}

	return public
}

// ReadServerKey — la clé du serveur, si elle existe déjà : une lecture ne la crée pas.
func ReadServerKey(dir string) (Key, error) {
	return readKey(filepath.Join(dir, keyFile))
}

// LoadServerKey — la clé du serveur, dans `dir`, créée si elle n'existe pas encore.
func LoadServerKey(dir string) (Key, error) {
	return loadKey(dir, keyFile)
}

// LoadClientKey — la clé de cet appareil comme client d'autres serveurs, dans `dir`, créée si elle n'existe pas encore.
func LoadClientKey(dir string) (Key, error) {
	return loadKey(dir, clientKeyFile)
}

func readKey(path string) (Key, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return Key{}, err
	}
	key, err := ParseKey(string(raw))
	if err != nil {
		return key, fmt.Errorf("vpn: %s is not a key", path)
	}

	return key, nil
}

func loadKey(dir, name string) (Key, error) {
	path := filepath.Join(dir, name)
	key, err := readKey(path)
	if err == nil || !errors.Is(err, os.ErrNotExist) {
		return key, err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return Key{}, fmt.Errorf("vpn: create %s: %w", dir, err)
	}
	key, err = NewPrivateKey()
	if err != nil {
		return key, err
	}
	// O_EXCL : deux démarrages simultanés ne s'écrasent pas leur clé ; le second relit celle du premier.
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if errors.Is(err, os.ErrExist) {
		return loadKey(dir, name)
	}
	if err != nil {
		return Key{}, fmt.Errorf("vpn: create %s: %w", path, err)
	}
	defer file.Close()
	if _, err := file.WriteString(key.String() + "\n"); err != nil {
		return Key{}, fmt.Errorf("vpn: write %s: %w", path, err)
	}

	return key, nil
}
