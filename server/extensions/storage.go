package extensions

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/pkg/errors"
)

// The two slots. Each holds at most one extension.
const (
	KindTheme  = "theme"
	KindPlugin = "plugin"
)

const (
	// manifestName is the file every extension has at its root.
	manifestName = "manifest.json"
	// installedName records what a slot holds. It sits beside the files, never among them.
	installedName = "installed.json"
	filesDir      = "files"

	maxManifestBytes = 256 << 10
	maxFiles         = 20000
	maxUnpackedBytes = 512 << 20
	maxFieldLength   = 128
)

// Manifest is the part of manifest.json the server checks. The browser reads
// the rest (themes, labels, what a plugin provides) from the raw file.
type Manifest struct {
	Kind       string `json:"kind"`
	ID         string `json:"id"`
	Name       string `json:"name"`
	Version    string `json:"version"`
	Stylesheet string `json:"stylesheet"`
	Script     string `json:"script"`
}

// Installed describes the extension in a slot.
type Installed struct {
	Kind string `json:"kind"`
	// Revision changes with every upload. It is part of every file's address,
	// so browsers can keep the files for good.
	Revision    string          `json:"revision"`
	Size        int64           `json:"size"`
	Files       int             `json:"files"`
	InstalledTs int64           `json:"installedTs"`
	Manifest    json.RawMessage `json:"manifest"`
}

// InvalidError is a problem with the uploaded file, worded for the admin who uploaded it.
type InvalidError struct{ Reason string }

func (e *InvalidError) Error() string { return e.Reason }

func invalid(format string, args ...any) error {
	return &InvalidError{Reason: fmt.Sprintf(format, args...)}
}

// Storage keeps extensions as plain files under the data directory:
// extensions/<kind>/installed.json and extensions/<kind>/files/.
// Nothing about them is in the database.
type Storage struct {
	root string
	mu   sync.RWMutex
}

// NewStorage keeps extensions under dataDir/extensions.
func NewStorage(dataDir string) *Storage {
	return &Storage{root: filepath.Join(dataDir, "extensions")}
}

// ValidKind reports whether kind names a slot.
func ValidKind(kind string) bool {
	return kind == KindTheme || kind == KindPlugin
}

// Get returns what a slot holds, or nil when it is empty.
func (s *Storage) Get(kind string) (*Installed, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.read(kind)
}

func (s *Storage) read(kind string) (*Installed, error) {
	if !ValidKind(kind) {
		return nil, nil
	}
	data, err := os.ReadFile(filepath.Join(s.root, kind, installedName))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil //nolint:nilerr // An empty slot is not an error.
	}
	if err != nil {
		return nil, err
	}
	installed := &Installed{}
	if err := json.Unmarshal(data, installed); err != nil {
		return nil, err
	}
	return installed, nil
}

// Remove empties a slot.
func (s *Storage) Remove(kind string) error {
	if !ValidKind(kind) {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return os.RemoveAll(filepath.Join(s.root, kind))
}

// Open opens one file of the extension in a slot. The revision must be the
// installed one, so an address from before an update is not found.
func (s *Storage) Open(kind, revision, name string) (*os.File, os.FileInfo, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	installed, err := s.read(kind)
	if err != nil {
		return nil, nil, err
	}
	clean, ok := cleanEntryName(name)
	if installed == nil || installed.Revision != revision || !ok || skipped(clean) {
		return nil, nil, os.ErrNotExist
	}
	file, err := os.Open(filepath.Join(s.root, kind, filesDir, filepath.FromSlash(clean)))
	if err != nil {
		return nil, nil, err
	}
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		file.Close()
		return nil, nil, os.ErrNotExist
	}
	return file, info, nil
}

// cleanEntryName returns a zip entry's name as a relative slash path, and
// false for one that would land outside the extension's folder.
func cleanEntryName(name string) (string, bool) {
	if name == "" || strings.ContainsAny(name, "\\\x00:") || strings.HasPrefix(name, "/") {
		return "", false
	}
	clean := path.Clean(name)
	if clean == "." || clean == ".." || strings.HasPrefix(clean, "../") {
		return "", false
	}
	return clean, true
}

// skipped reports entries that are left out: hidden files, and the ones an
// archive tool adds on its own.
func skipped(name string) bool {
	for _, part := range strings.Split(name, "/") {
		if strings.HasPrefix(part, ".") || part == "__MACOSX" || part == "Thumbs.db" {
			return true
		}
	}
	return false
}

// InstallFrom saves an uploaded zip of at most limit bytes and installs it.
func (s *Storage) InstallFrom(kind string, body io.Reader, limit int64) (*Installed, error) {
	if !ValidKind(kind) {
		return nil, invalid("unknown kind of extension")
	}
	if err := os.MkdirAll(s.root, 0o755); err != nil {
		return nil, err
	}
	upload, err := os.CreateTemp(s.root, kind+".upload-")
	if err != nil {
		return nil, err
	}
	defer os.Remove(upload.Name())
	written, copyErr := io.Copy(upload, io.LimitReader(body, limit+1))
	closeErr := upload.Close()
	if written > limit {
		return nil, invalid("the zip is larger than %d MB", limit>>20)
	}
	if copyErr != nil {
		return nil, invalid("the upload did not finish")
	}
	if closeErr != nil {
		return nil, closeErr
	}
	return s.Install(kind, upload.Name())
}

// Install unpacks the zip at zipPath into a slot, replacing what was there.
// The slot is untouched when the zip is refused.
func (s *Storage) Install(kind, zipPath string) (*Installed, error) {
	if !ValidKind(kind) {
		return nil, invalid("unknown kind of extension")
	}
	revision, err := fileRevision(zipPath)
	if err != nil {
		return nil, err
	}
	archive, err := zip.OpenReader(zipPath)
	if err != nil {
		return nil, invalid("the file is not a zip archive")
	}
	defer archive.Close()

	entries, err := archiveEntries(archive.File)
	if err != nil {
		return nil, err
	}
	manifestFile, ok := entries[manifestName]
	if !ok {
		return nil, invalid("the zip has no manifest.json at its top level")
	}
	if manifestFile.UncompressedSize64 > maxManifestBytes {
		return nil, invalid("manifest.json is too large")
	}
	rawManifest, err := readEntry(manifestFile, maxManifestBytes)
	if err != nil {
		return nil, invalid("manifest.json could not be read")
	}
	if err := checkManifest(kind, rawManifest, entries); err != nil {
		return nil, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if err := os.MkdirAll(s.root, 0o755); err != nil {
		return nil, err
	}
	incoming, err := os.MkdirTemp(s.root, kind+".incoming-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(incoming)

	var size int64
	for name, entry := range entries {
		written, err := unpack(entry, filepath.Join(incoming, filesDir, filepath.FromSlash(name)), maxUnpackedBytes-size)
		if err != nil {
			return nil, err
		}
		size += written
	}
	installed := &Installed{
		Kind:        kind,
		Revision:    revision,
		Size:        size,
		Files:       len(entries),
		InstalledTs: time.Now().Unix(),
		Manifest:    json.RawMessage(rawManifest),
	}
	record, err := json.Marshal(installed)
	if err != nil {
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(incoming, installedName), record, 0o644); err != nil {
		return nil, err
	}
	target := filepath.Join(s.root, kind)
	if err := os.RemoveAll(target); err != nil {
		return nil, err
	}
	if err := os.Rename(incoming, target); err != nil {
		return nil, err
	}
	return installed, nil
}

// archiveEntries returns the zip's files by their cleaned names. A zip whose
// files all sit in one top folder (how a folder is usually zipped) is read as
// if that folder were the top level.
func archiveEntries(files []*zip.File) (map[string]*zip.File, error) {
	named := map[string]*zip.File{}
	var total uint64
	for _, file := range files {
		if file.FileInfo().IsDir() {
			continue
		}
		clean, ok := cleanEntryName(file.Name)
		if !ok {
			return nil, invalid("the zip holds a file with a name that is not allowed: %s", file.Name)
		}
		if skipped(clean) {
			continue
		}
		if !file.Mode().IsRegular() {
			return nil, invalid("the zip holds something that is not a plain file: %s", file.Name)
		}
		if _, duplicate := named[clean]; duplicate {
			return nil, invalid("the zip holds two files named %s", clean)
		}
		named[clean] = file
		total += file.UncompressedSize64
		if len(named) > maxFiles {
			return nil, invalid("the zip holds more than %d files", maxFiles)
		}
		if total > maxUnpackedBytes {
			return nil, invalid("the zip unpacks to more than %d MB", maxUnpackedBytes>>20)
		}
	}
	if len(named) == 0 {
		return nil, invalid("the zip is empty")
	}
	if _, ok := named[manifestName]; ok {
		return named, nil
	}
	top := ""
	for name := range named {
		folder, _, found := strings.Cut(name, "/")
		if !found || (top != "" && folder != top) {
			return named, nil
		}
		top = folder
	}
	inner := make(map[string]*zip.File, len(named))
	for name, file := range named {
		inner[strings.TrimPrefix(name, top+"/")] = file
	}
	return inner, nil
}

func checkManifest(kind string, raw []byte, entries map[string]*zip.File) error {
	manifest := &Manifest{}
	if err := json.Unmarshal(raw, manifest); err != nil {
		return invalid("manifest.json is not valid JSON")
	}
	if manifest.Kind != kind {
		if ValidKind(manifest.Kind) {
			return invalid("this zip is a %s; upload it as the %s", manifest.Kind, manifest.Kind)
		}
		return invalid("manifest.json must say \"kind\": \"%s\"", kind)
	}
	for _, field := range [][2]string{{"id", manifest.ID}, {"name", manifest.Name}, {"version", manifest.Version}} {
		if strings.TrimSpace(field[1]) == "" {
			return invalid("manifest.json has no %s", field[0])
		}
		if len(field[1]) > maxFieldLength {
			return invalid("the %s in manifest.json is too long", field[0])
		}
	}
	for _, field := range [][2]string{{"stylesheet", manifest.Stylesheet}, {"script", manifest.Script}} {
		if field[1] == "" {
			continue
		}
		if _, ok := entries[field[1]]; !ok {
			return invalid("manifest.json names a %s that is not in the zip: %s", field[0], field[1])
		}
	}
	if kind == KindPlugin && manifest.Script == "" {
		return invalid("a plugin's manifest.json must name its script")
	}
	if kind == KindTheme && manifest.Stylesheet == "" {
		return invalid("a theme's manifest.json must name its stylesheet")
	}
	return nil
}

func readEntry(file *zip.File, limit int64) ([]byte, error) {
	reader, err := file.Open()
	if err != nil {
		return nil, err
	}
	defer reader.Close()
	data, err := io.ReadAll(io.LimitReader(reader, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, errors.New("entry larger than its limit")
	}
	return data, nil
}

// unpack writes one entry to target. It stops at limit bytes whatever size
// the zip claims for the entry.
func unpack(file *zip.File, target string, limit int64) (int64, error) {
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return 0, err
	}
	reader, err := file.Open()
	if err != nil {
		return 0, invalid("a file in the zip could not be read: %s", file.Name)
	}
	defer reader.Close()
	out, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return 0, err
	}
	written, copyErr := io.Copy(out, io.LimitReader(reader, limit+1))
	closeErr := out.Close()
	if copyErr != nil {
		return 0, invalid("a file in the zip could not be read: %s", file.Name)
	}
	if closeErr != nil {
		return 0, closeErr
	}
	if written > limit {
		return 0, invalid("the zip unpacks to more than %d MB", maxUnpackedBytes>>20)
	}
	return written, nil
}

func fileRevision(name string) (string, error) {
	file, err := os.Open(name)
	if err != nil {
		return "", err
	}
	defer file.Close()
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil))[:16], nil
}
