package remote

// LE QR DU LIEN D'UN COMPTE (chantier 55) — dessiné ici en PNG, une seule
// implémentation pour le serveur et le téléphone, et la page n'en charge
// aucune. gozxing (Apache-2.0), le portage Go de ZXing, le fait. Les QR des
// invitations de serveur, et leur relecture dans une image déposée, sont partis
// avec elles (chantier 107 ; le porteur, 2026-12-17).

import (
	"bytes"
	"image"
	"image/draw"
	"image/png"

	"github.com/makiuchi-d/gozxing"
	"github.com/makiuchi-d/gozxing/qrcode"
)

// InvitationPNG — le lien d'un compte (`/join/<code>`, IsMemberLink) en QR :
// une image PNG carrée de `size` pixels, sa marge comprise, que
// l'administrateur envoie au membre. Correction « M » : une capture un peu
// compressée par une messagerie se relit encore. Rien d'autre : le kernel ne
// dessine pas n'importe quelle adresse.
func InvitationPNG(link string, size int) ([]byte, error) {
	if !IsMemberLink(link) {
		return nil, ErrNotInvitation
	}
	matrix, err := qrcode.NewQRCodeWriter().Encode(link, gozxing.BarcodeFormat_QR_CODE, size, size,
		map[gozxing.EncodeHintType]any{gozxing.EncodeHintType_ERROR_CORRECTION: "M", gozxing.EncodeHintType_MARGIN: 2})
	if err != nil {
		return nil, err
	}
	// En niveaux de gris : quelques kilo-octets au lieu d'un RGBA.
	gray := image.NewGray(matrix.Bounds())
	draw.Draw(gray, gray.Bounds(), matrix, image.Point{}, draw.Src)
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, gray); err != nil {
		return nil, err
	}

	return encoded.Bytes(), nil
}
