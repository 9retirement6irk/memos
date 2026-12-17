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

const otherManifest = `{"kind":"theme","id":"other","name":"Other","version":"2","stylesheet":"other.css"}`

func ids(t *testing.T, storage *Storage, kind string) []string {
	t.Helper()
	installed, err := storage.List(kind)
	require.NoError(t, err)
	found := []string{}
	for _, extension := range installed {
		found = append(found, extension.ID)
	}
	return found
}

func TestInstallAndReplace(t *testing.T) {
	storage := NewStorage(t.TempDir())
	require.Empty(t, ids(t, storage, KindTheme))

	first, err := storage.Install(KindTheme, writeZip(t, map[string]string{
		"manifest.json":  themeManifest,
		"theme.css":      "a{}",
		"icons/one.png":  "one",
		".DS_Store":      "x",
		"__MACOSX/._one": "x",
	}))
	require.NoError(t, err)
	require.Equal(t, 3, first.Files)
	require.Equal(t, "sample", first.ID)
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
	require.Equal(t, []string{"sample"}, ids(t, storage, KindTheme))

	require.NoError(t, storage.Remove(KindTheme, "sample"))
	require.Empty(t, ids(t, storage, KindTheme))
}

func TestSeveralOfAKind(t *testing.T) {
	storage := NewStorage(t.TempDir())
	sample, err := storage.Install(KindTheme, writeZip(t, map[string]string{"manifest.json": themeManifest, "theme.css": "a{}"}))
	require.NoError(t, err)
	other, err := storage.Install(KindTheme, writeZip(t, map[string]string{"manifest.json": otherManifest, "other.css": "o{}"}))
	require.NoError(t, err)
	require.ElementsMatch(t, []string{"sample", "other"}, ids(t, storage, KindTheme))
	require.Empty(t, ids(t, storage, KindPlugin))

	// Each is reached by its own revision, and holds only its own files.
	require.Equal(t, "a{}", readFile(t, storage, KindTheme, sample.Revision, "theme.css"))
	require.Equal(t, "o{}", readFile(t, storage, KindTheme, other.Revision, "other.css"))
	_, _, err = storage.Open(KindTheme, sample.Revision, "other.css")
	require.ErrorIs(t, err, os.ErrNotExist)

	// Replacing one and removing one leave the other as it was.
	_, err = storage.Install(KindTheme, writeZip(t, map[string]string{"manifest.json": themeManifest, "theme.css": "b{}"}))
	require.NoError(t, err)
	require.Equal(t, "o{}", readFile(t, storage, KindTheme, other.Revision, "other.css"))
	require.NoError(t, storage.Remove(KindTheme, "sample"))
	require.Equal(t, []string{"other"}, ids(t, storage, KindTheme))
	require.Equal(t, "o{}", readFile(t, storage, KindTheme, other.Revision, "other.css"))

	// A new storage over the same folder finds what is on disk.
	require.Equal(t, []string{"other"}, ids(t, NewStorage(filepath.Dir(storage.root)), KindTheme))
}

func TestNoMoreThanTheLimit(t *testing.T) {
	storage := NewStorage(t.TempDir())
	manifest := func(n int) string {
		return `{"kind":"plugin","id":"p` + string(rune('a'+n)) + `","name":"P","version":"1","script":"plugin.js"}`
	}
	for n := range maxPerKind {
		_, err := storage.Install(KindPlugin, writeZip(t, map[string]string{"manifest.json": manifest(n), "plugin.js": ""}))
		require.NoError(t, err)
	}
	_, err := storage.Install(KindPlugin, writeZip(t, map[string]string{"manifest.json": manifest(maxPerKind), "plugin.js": ""}))
	refused := &InvalidError{}
	require.ErrorAs(t, err, &refused)
	// One already there can still be replaced.
	_, err = storage.Install(KindPlugin, writeZip(t, map[string]string{"manifest.json": manifest(0), "plugin.js": "1"}))
	require.NoError(t, err)
}

func TestAdoptsTheOneSavedBeforeThereCouldBeSeveral(t *testing.T) {
	data := t.TempDir()
	old := filepath.Join(data, "extensions", KindTheme)
	require.NoError(t, os.MkdirAll(filepath.Join(old, "files"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(old, "files", "theme.css"), []byte("a{}"), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(old, "installed.json"), []byte(`{"kind":"theme","revision":"0123456789abcdef","size":3,"files":2,"installedTs":5,"manifest":`+themeManifest+`}`), 0o644))

	storage := NewStorage(data)
	require.Equal(t, []string{"sample"}, ids(t, storage, KindTheme))
	// The address it was served under still works.
	require.Equal(t, "a{}", readFile(t, storage, KindTheme, "0123456789abcdef", "theme.css"))
	require.NoFileExists(t, filepath.Join(old, "installed.json"))
	require.FileExists(t, filepath.Join(old, "sample", "installed.json"))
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
		"id that could not name a folder": {KindTheme, map[string]string{
			"manifest.json": `{"kind":"theme","id":"../up","name":"Up","version":"1","stylesheet":"theme.css"}`,
			"theme.css":     "a{}",
		}},
		"id with capitals": {KindTheme, map[string]string{
			"manifest.json": `{"kind":"theme","id":"Sample","name":"S","version":"1","stylesheet":"theme.css"}`,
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
			require.Empty(t, ids(t, storage, test.kind))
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
