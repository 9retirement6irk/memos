package textextraction

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	// A drawing is a PNG; one made from a photo may be a JPEG inside.
	_ "image/png"

	"github.com/disintegration/imaging"
	"github.com/pkg/errors"
)

const (
	// maxDrawingBytes is the largest drawing file the server opens.
	maxDrawingBytes = 30 << 20
	// maxDrawingPixels bounds the memory a drawing takes once decoded.
	maxDrawingPixels = 50_000_000
	// maxPictureSide is the longest side sent to the AI, as the browser's
	// "Read text" sends: handwriting stays legible and the picture stays small.
	maxPictureSide = 2000
)

// drawingPicture turns a drawing file into the picture the AI reads: on
// white, since a drawing's page is transparent, no larger than
// maxPictureSide, as a JPEG under MaxImageBytes.
func drawingPicture(file []byte) ([]byte, error) {
	if len(file) > maxDrawingBytes {
		return nil, errors.New("the drawing is too large")
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(file))
	if err != nil {
		return nil, errors.Wrap(err, "the drawing is not a picture")
	}
	if config.Width <= 0 || config.Height <= 0 || config.Width*config.Height > maxDrawingPixels {
		return nil, errors.New("the drawing has too many pixels")
	}
	drawing, _, err := image.Decode(bytes.NewReader(file))
	if err != nil {
		return nil, errors.Wrap(err, "the drawing could not be opened")
	}
	if config.Width > maxPictureSide || config.Height > maxPictureSide {
		drawing = imaging.Fit(drawing, maxPictureSide, maxPictureSide, imaging.Lanczos)
	}
	page := imaging.New(drawing.Bounds().Dx(), drawing.Bounds().Dy(), color.White)
	page = imaging.OverlayCenter(page, drawing, 1)
	for _, quality := range []int{85, 70, 50} {
		var buffer bytes.Buffer
		if err := jpeg.Encode(&buffer, page, &jpeg.Options{Quality: quality}); err != nil {
			return nil, errors.Wrap(err, "the drawing could not be prepared")
		}
		if buffer.Len() <= MaxImageBytes {
			return buffer.Bytes(), nil
		}
	}
	return nil, errors.New("the drawing is too large")
}
