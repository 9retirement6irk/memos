package extensions

import (
	"archive/zip"
	"io"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

// writeZip writes a zip of the named files and returns its path.
func writeZip(t *testing.T, files map[string]string) string {
	t.Helper()
	name := filepath.Join(t.TempDir(), "extension.zip")
	out, err := os.Create(name)
	require.NoError(t, err)
	writer := zip.NewWriter(out)
	for entry, body := range files {
		file, err := writer.Create(entry)
		require.NoError(t, err)
		_, err = io.WriteString(file, body)
		require.NoError(t, err)
	}
	require.NoError(t, writer.Close())
	require.NoError(t, out.Close())
	return name
}

const themeManifest = `{"kind":"theme","id":"sample","name":"Sample","version":"1.0.0","stylesheet":"theme.css","themes":[{"value":"sample"}]}`

func readFile(t *testing.T, storage *Storage, kind, revision, name string) string {
	t.Helper()
	file, _, err := storage.Open(kind, revision, name)
	require.NoError(t, err)
	defer file.Close()
	body, err := io.ReadAll(file)
	require.NoError(t, err)
	return string(body)
}

func TestInstallAndReplace(t *testing.T) {
	storage := NewStorage(t.TempDir())
	empty, err := storage.Get(KindTheme)
	require.NoError(t, err)
	require.Nil(t, empty)

	first, err := storage.Install(KindTheme, writeZip(t, map[string]string{
		"manifest.json":  themeManifest,
		"theme.css":      "a{}",
		"icons/one.png":  "one",
		".DS_Store":      "x",
		"__MACOSX/._one": "x",
	}))
	require.NoError(t, err)
	require.Equal(t, 3, first.Files)
	require.JSONEq(t, themeManifest, string(first.Manifest))
	require.Equal(t, "one", readFile(t, storage, KindTheme, first.Revision, "icons/one.png"))

	second, err := storage.Install(KindTheme, writeZip(t, map[string]string{"manifest.json": themeManifest, "theme.css": "b{}"}))
	require.NoError(t, err)
	require.NotEqual(t, first.Revision, second.Revision)
	require.Equal(t, "b{}", readFile(t, storage, KindTheme, second.Revision, "theme.css"))
	// The update replaced every file, and the old address is gone.
	_, _, err = storage.Open(KindTheme, second.Revision, "icons/one.png")
	require.ErrorIs(t, err, os.ErrNotExist)
	_, _, err = storage.Open(KindTheme, first.Revision, "theme.css")
	require.ErrorIs(t, err, os.ErrNotExist)

	saved, err := storage.Get(KindTheme)
	require.NoError(t, err)
	require.Equal(t, second.Revision, saved.Revision)

	require.NoError(t, storage.Remove(KindTheme))
	gone, err := storage.Get(KindTheme)
	require.NoError(t, err)
	require.Nil(t, gone)
}

func TestInstallReadsAZippedFolder(t *testing.T) {
	storage := NewStorage(t.TempDir())
	installed, err := storage.Install(KindTheme, writeZip(t, map[string]string{
		"sample-theme/manifest.json": themeManifest,
		"sample-theme/theme.css":     "a{}",
	}))
	require.NoError(t, err)
	require.Equal(t, "a{}", readFile(t, storage, KindTheme, installed.Revision, "theme.css"))
}

func TestInstallRefusals(t *testing.T) {
	plugin := `{"kind":"plugin","id":"sample","name":"Sample","version":"1","script":"plugin.js"}`
	cases := map[string]struct {
		kind  string
		files map[string]string
	}{
		"no manifest":          {KindTheme, map[string]string{"theme.css": "a{}", "other/file.txt": "x"}},
		"manifest is not JSON": {KindTheme, map[string]string{"manifest.json": "{", "theme.css": "a{}"}},
		"wrong slot":           {KindTheme, map[string]string{"manifest.json": plugin, "plugin.js": ""}},
		"missing stylesheet":   {KindTheme, map[string]string{"manifest.json": themeManifest}},
		"missing script":       {KindPlugin, map[string]string{"manifest.json": plugin}},
		"plugin with no script": {KindPlugin, map[string]string{
			"manifest.json": `{"kind":"plugin","id":"sample","name":"Sample","version":"1"}`,
		}},
		"no name": {KindTheme, map[string]string{
			"manifest.json": `{"kind":"theme","id":"sample","version":"1","stylesheet":"theme.css"}`,
			"theme.css":     "a{}",
		}},
		"path outside the folder": {KindTheme, map[string]string{"manifest.json": themeManifest, "theme.css": "a{}", "../escape.txt": "x"}},
		"absolute path":           {KindTheme, map[string]string{"manifest.json": themeManifest, "theme.css": "a{}", "/etc/escape.txt": "x"}},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			storage := NewStorage(t.TempDir())
			_, err := storage.Install(test.kind, writeZip(t, test.files))
			invalid := &InvalidError{}
			require.ErrorAs(t, err, &invalid)
			require.NoDirExists(t, filepath.Join(storage.root, test.kind))
		})
	}
}

func TestInstallRefusesAFileThatIsNotAZip(t *testing.T) {
	storage := NewStorage(t.TempDir())
	name := filepath.Join(t.TempDir(), "notes.zip")
	require.NoError(t, os.WriteFile(name, []byte("not a zip"), 0o600))
	_, err := storage.Install(KindPlugin, name)
	invalid := &InvalidError{}
	require.ErrorAs(t, err, &invalid)
}

func TestARefusedUpdateKeepsWhatWasInstalled(t *testing.T) {
	storage := NewStorage(t.TempDir())
	first, err := storage.Install(KindTheme, writeZip(t, map[string]string{"manifest.json": themeManifest, "theme.css": "a{}"}))
	require.NoError(t, err)
	_, err = storage.Install(KindTheme, writeZip(t, map[string]string{"manifest.json": themeManifest}))
	require.Error(t, err)
	require.Equal(t, "a{}", readFile(t, storage, KindTheme, first.Revision, "theme.css"))
}

func TestOpenStaysInsideTheExtension(t *testing.T) {
	storage := NewStorage(t.TempDir())
	installed, err := storage.Install(KindTheme, writeZip(t, map[string]string{"manifest.json": themeManifest, "theme.css": "a{}"}))
	require.NoError(t, err)
	for _, name := range []string{"../installed.json", "/etc/passwd", "", "icons", "..", "missing.png"} {
		_, _, err := storage.Open(KindTheme, installed.Revision, name)
		require.Error(t, err, name)
	}
}
