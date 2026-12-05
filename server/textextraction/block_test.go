package textextraction

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestTextBlockMatchesTheBrowsers(t *testing.T) {
	require.Equal(t,
		"<details>\n<summary>Text from a&amp;b &lt;1&gt;.canvas.png</summary>\n\n```text\nMilk\nEggs\n```\n\n</details>",
		textBlock("Text from a&b <1>.canvas.png", "  Milk\nEggs\n"))
	// The fence is longer than any run of backticks in the text.
	require.Contains(t, textBlock("Text", "a ```` b"), "\n`````text\na ```` b\n`````\n")
}

func TestUpsertBlock(t *testing.T) {
	first := textBlock("Text from page.canvas.png", "one")
	second := textBlock("Text from page.canvas.png", "two ``` three")
	other := textBlock("Text aus other.canvas.png", "other")

	content := upsertBlock("Shopping #list\n\n", "page.canvas.png", first)
	require.Equal(t, "Shopping #list\n\n"+first+"\n", content)
	require.Equal(t, first+"\n", upsertBlock(" \n", "page.canvas.png", first))
	require.True(t, hasBlock(content, "page.canvas.png"))
	require.False(t, hasBlock(content, "other.canvas.png"))

	// A second drawing's text is added; the first one's is replaced in place.
	content = upsertBlock(content, "other.canvas.png", other)
	content = upsertBlock(content, "page.canvas.png", second)
	require.Equal(t, "Shopping #list\n\n"+second+"\n\n"+other+"\n", content)
	// And again, though the text holds a fence of its own.
	content = upsertBlock(content, "page.canvas.png", first)
	require.Equal(t, "Shopping #list\n\n"+first+"\n\n"+other+"\n", content)
	require.Equal(t, 2, strings.Count(content, "<details>"))
}

func TestFindBlockSkipsWhatIsNotABlock(t *testing.T) {
	block := textBlock("Text from page.canvas.png", "one")
	for _, content := range []string{
		"",
		"<details>\n<summary>Notes on page.canvas.png</summary>\n\nJust words.\n\n</details>",
		"<details>\n<summary>page.canvas.png</summary>\n\n```text\nnever closed",
		"page.canvas.png",
	} {
		require.False(t, hasBlock(content, "page.canvas.png"), content)
		// The real block after it is still found.
		require.True(t, hasBlock(content+"\n\n"+block, "page.canvas.png"), content)
	}
}

func TestRemoveBlock(t *testing.T) {
	block := textBlock("Text from page.canvas.png", "one")
	require.Equal(t, "Typed\n", removeBlock("Typed\n\n"+block+"\n", "page.canvas.png"))
	require.Equal(t, "Typed\n\nMore\n", removeBlock("Typed\n\n"+block+"\n\nMore\n", "page.canvas.png"))
	require.Equal(t, "", removeBlock(block+"\n", "page.canvas.png"))
	require.Equal(t, "Typed", removeBlock("Typed", "page.canvas.png"))
}
