package engine

import (
	"bytes"
	"encoding/binary"
	"math/bits"
)

// UNE CARTE MÉMOIRE DE PLAYSTATION 2 PRÊTE À SERVIR. pcsx2 crée celle d'un jeu vierge, et le jeu propose de la formater,
// « Non » d'abord. Sur la console on le fait une fois pour tous ses jeux ; une carte par jeu (forcedVariables) le demanderait
// à chacun. Celle-ci est formatée comme le fait la console : relu octet pour octet sur une carte formatée par *Tekken 5*
// (2026-12-27), le format est celui que décrit Ross Ridge (« PlayStation 2 Memory Card File System »).
//
// 8 Mo : 16 384 pages de 512 octets, chacune suivie de seize octets de réserve qui portent son code de correction ; deux
// pages font un cluster. L'en-tête, la table des clusters (en deux étages), et un dossier racine vide. Le reste est effacé
// (0xFF).
const (
	cardPageSize  = 512
	cardSpareSize = 16
	cardPages     = 16384
	cardClusters  = cardPages / 2
	cardFirst     = 41   // le premier cluster des dossiers et des fichiers, après l'en-tête et la table
	cardLast      = 8135 // la fin de ceux qu'on alloue ; les derniers sont la réserve de la console
	cardFree      = 0x7FFFFFFF
	cardTaken     = 0xFFFFFFFF // un cluster pris, le dernier de sa chaîne ; ou hors de ceux qu'on alloue
)

func formattedPS2Card() []byte {
	const cluster = 2 * cardPageSize
	head := bytes.Repeat([]byte{0xFF}, (cardFirst+1)*cluster)
	put := func(at int, values ...uint32) {
		for index, value := range values {
			binary.LittleEndian.PutUint32(head[at+4*index:], value)
		}
	}

	// L'en-tête : les tailles, où commencent les fichiers, les blocs de secours, puis ce que la console ajoute à une carte de
	// 8 Mo.
	copy(head, "Sony PS2 Memory Card Format 1.2.0.0\x00\x00\x00\x00\x00")
	put(0x28, 2<<16|cardPageSize, 0xFF00<<16|16)
	put(0x30, cardClusters, cardFirst, cardLast, 0, 1023, 1022, 0, 0)
	clear(head[0x50:0xD0])
	put(0x50, 8)
	put(0x150, 0x2B02, 0x400, 0x100, 8, 0xFFFFFFFF, 0, 0, 0, 8001, 0, 0, 0xFFFFFFFF, 0)
	// La table : le cluster 8 dit où sont ses trente-deux parts, de 9 à 40.
	for part := 0; part < 32; part++ {
		put(8*cluster+4*part, uint32(9+part))
	}
	for index := 0; index < cardClusters; index++ {
		state := uint32(cardFree)
		if index == 0 || index >= cardLast { // 0 : le dossier racine
			state = cardTaken
		}
		put(9*cluster+4*index, state)
	}
	// Le dossier racine, et ses deux entrées : lui-même, et son parent.
	root := head[cardFirst*cluster:]
	clear(root)
	date := []byte{0, 0, 0, 0, 1, 1, 0xD0, 0x07} // 1er janvier 2000
	for index, entry := range []struct {
		mode, length uint32
		name         string
	}{{0x8427, 2, "."}, {0xA426, 0, ".."}} {
		at := root[index*cardPageSize:]
		binary.LittleEndian.PutUint32(at, entry.mode)
		binary.LittleEndian.PutUint32(at[4:], entry.length)
		copy(at[8:], date)
		copy(at[24:], date)
		copy(at[64:], entry.name)
	}

	card := bytes.Repeat([]byte{0xFF}, cardPages*(cardPageSize+cardSpareSize))
	for page := 0; page*cardPageSize < len(head); page++ {
		data, at := head[page*cardPageSize:][:cardPageSize], page*(cardPageSize+cardSpareSize)
		copy(card[at:], data)
		copy(card[at+cardPageSize:], cardSpare(data))
	}

	return card
}

// cardSpare — la réserve d'une page : trois octets de correction pour chaque part de 128 octets (un code de Hamming), puis des
// zéros.
func cardSpare(page []byte) []byte {
	parity := func(value byte) byte { return byte(bits.OnesCount8(value) & 1) }
	spare := make([]byte, cardSpareSize)
	for part := 0; part < 4; part++ {
		columns, even, odd := byte(0x77), byte(0x7F), byte(0x7F)
		for index, value := range page[part*128 : (part+1)*128] {
			columns ^= parity(value&0x55) | parity(value&0x33)<<1 | parity(value&0x0F)<<2 |
				parity(value&0xAA)<<4 | parity(value&0xCC)<<5 | parity(value&0xF0)<<6
			if parity(value) == 1 {
				even ^= ^byte(index) & 0x7F
				odd ^= byte(index)
			}
		}
		copy(spare[part*3:], []byte{columns, even, odd})
	}

	return spare
}
