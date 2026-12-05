package textextraction

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"testing"

	"github.com/stretchr/testify/require"
)

// drawingFile is a transparent PNG with a black stroke, as a drawing is.
func drawingFile(t *testing.T, width, height int) []byte {
	t.Helper()
	page := image.NewNRGBA(image.Rect(0, 0, width, height))
	for x := range width {
		page.Set(x, height/2, color.NRGBA{A: 255})
	}
	var buffer bytes.Buffer
	require.NoError(t, png.Encode(&buffer, page))
	return buffer.Bytes()
}

func TestDrawingPictureIsOnWhiteAndSmallEnough(t *testing.T) {
	picture, err := drawingPicture(drawingFile(t, 3000, 1500))
	require.NoError(t, err)
	decoded, err := jpeg.Decode(bytes.NewReader(picture))
	require.NoError(t, err)
	require.Equal(t, image.Pt(2000, 1000), decoded.Bounds().Size())
	// The transparent page became white, and the stroke stayed dark.
	r, g, b, _ := decoded.At(1000, 100).RGBA()
	require.Greater(t, min(r, g, b), uint32(0xf000))
	r, _, _, _ = decoded.At(1000, 500).RGBA()
	require.Less(t, r, uint32(0x8000))

	small, err := drawingPicture(drawingFile(t, 40, 20))
	require.NoError(t, err)
	decoded, err = jpeg.Decode(bytes.NewReader(small))
	require.NoError(t, err)
	require.Equal(t, image.Pt(40, 20), decoded.Bounds().Size())
}

func TestDrawingPictureRefusesWhatIsNotAPicture(t *testing.T) {
	_, err := drawingPicture([]byte("not a picture"))
	require.Error(t, err)
	_, err = drawingPicture(nil)
	require.Error(t, err)
}
