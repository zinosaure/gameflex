package storage

import "syscall"

// Space — la place du disque qui porte un dossier (`#1027`) : ce qui y reste pour GameFlex, et ce qu'il contient en tout.
// Zéro quand elle ne se lit pas : la page n'en dit rien.
type Space struct {
	FreeBytes  int64 `json:"freeBytes,omitempty"`
	TotalBytes int64 `json:"totalBytes,omitempty"`
}

// SpaceOf mesure celle de `dir`.
func SpaceOf(dir string) Space {
	var stat syscall.Statfs_t
	if err := syscall.Statfs(dir, &stat); err != nil {
		return Space{}
	}

	return Space{FreeBytes: int64(stat.Bavail) * int64(stat.Bsize), TotalBytes: int64(stat.Blocks) * int64(stat.Bsize)} //nolint:gosec
}

// Low — presque plein (`#1042`) : moins d'un vingtième, et moins de 50 Go, sans quoi un très grand disque préviendrait pour rien.
func (space Space) Low() bool {
	return space.TotalBytes > 0 && space.FreeBytes < space.TotalBytes/20 && space.FreeBytes < 50<<30
}

// LowSpace — ce qu'il reste au premier de ces dossiers dont le disque est presque plein (celui de GameFlex, puis ses sauvegardes, qui
// peuvent être ailleurs), rien si tous ont de la place : le sujet `space` du centre de messages.
func LowSpace(dirs ...string) *Space {
	for _, dir := range dirs {
		if space := SpaceOf(dir); space.Low() {
			return &space
		}
	}

	return nil
}
