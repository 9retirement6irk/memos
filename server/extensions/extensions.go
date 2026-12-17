// Package extensions serves /api/extensions: the themes and plugins an admin
// uploads as zip files. An instance can hold several of each; a zip replaces
// the one with the same id.
//
// A theme is a stylesheet with its pictures; a plugin is a script the app
// loads when the feature it provides is used. Each zip has a manifest.json at
// its top level (docs/fork/extensions.md describes it). The server unpacks an
// upload into the data directory, beside the attachments, so it survives
// image updates, and serves the files back under an address that changes with
// every upload. Nothing is written to the database.
//
// Anyone can read the list and the files: the sign-in page is themed too.
// Only an admin can upload or remove, because a plugin's script runs in every
// visitor's browser, like the instance's "additional script" setting.
package extensions

import (
	"net/http"
	"os"
	"path"
	"strings"

	"github.com/pkg/errors"

	"github.com/usememos/memos/internal/httphandler"
	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
)

// maxUploadBytes bounds an uploaded zip.
const maxUploadBytes = 256 << 20

// Service serves the extension routes.
type Service struct {
	storage       *Storage
	authenticator *auth.Authenticator
}

// NewService keeps extensions under dataDir.
func NewService(store *store.Store, secret, dataDir string) *Service {
	return &Service{storage: NewStorage(dataDir), authenticator: auth.NewAuthenticator(store, secret)}
}

// RegisterRoutes adds the extension routes to mux.
func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.Handle("GET /api/extensions", httphandler.Func(s.list))
	mux.Handle("PUT /api/extensions/{kind}", httphandler.Func(s.upload))
	// An update of one extension: the zip must have that id.
	mux.Handle("PUT /api/extensions/{kind}/{id}", httphandler.Func(s.upload))
	mux.Handle("DELETE /api/extensions/{kind}/{id}", httphandler.Func(s.remove))
	mux.Handle("GET /api/extensions/{kind}/files/{revision}/{path...}", httphandler.Func(s.file))
}

var (
	errNotSignedIn = &httphandler.Error{Code: http.StatusUnauthorized, Message: "sign in to change extensions"}
	errNotAdmin    = &httphandler.Error{Code: http.StatusForbidden, Message: "only an admin can change extensions"}
	errNotFound    = &httphandler.Error{Code: http.StatusNotFound, Message: "not found"}
)

// admin returns the admin the request's Bearer token belongs to. The session
// cookie is never consulted, not even beside a Bearer token that is refused, so
// another site can't make a signed-in browser change extensions.
func (s *Service) admin(r *http.Request) (*store.User, error) {
	if auth.ExtractBearerToken(r.Header.Get("Authorization")) == "" {
		return nil, errNotSignedIn
	}
	user, err := s.authenticator.AuthenticateToUser(r.Context(), r.Header.Get("Authorization"), "")
	if err != nil || user == nil {
		return nil, errNotSignedIn
	}
	if user.Role != store.RoleAdmin {
		return nil, errNotAdmin
	}
	return user, nil
}

// ListResponse is what GET /api/extensions answers.
type ListResponse struct {
	Extensions []*Installed `json:"extensions"`
}

func (s *Service) list(w http.ResponseWriter, _ *http.Request) error {
	response := ListResponse{Extensions: []*Installed{}}
	for _, kind := range []string{KindTheme, KindPlugin} {
		installed, err := s.storage.List(kind)
		if err != nil {
			return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to read the extensions", Cause: err}
		}
		response.Extensions = append(response.Extensions, installed...)
	}
	w.Header().Set("Cache-Control", "no-store")
	return httphandler.JSON(w, http.StatusOK, response)
}

func (s *Service) upload(w http.ResponseWriter, r *http.Request) error {
	if _, err := s.admin(r); err != nil {
		return err
	}
	kind := r.PathValue("kind")
	if !ValidKind(kind) {
		return errNotFound
	}
	id := r.PathValue("id")
	if id != "" && !validID(id) {
		return errNotFound
	}
	installed, err := s.storage.InstallFrom(kind, id, http.MaxBytesReader(w, r.Body, maxUploadBytes+1), maxUploadBytes)
	if err != nil {
		refused := &InvalidError{}
		if errors.As(err, &refused) {
			return &httphandler.Error{Code: http.StatusBadRequest, Message: refused.Reason}
		}
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to save the extension", Cause: err}
	}
	return httphandler.JSON(w, http.StatusOK, installed)
}

func (s *Service) remove(w http.ResponseWriter, r *http.Request) error {
	if _, err := s.admin(r); err != nil {
		return err
	}
	kind := r.PathValue("kind")
	if !ValidKind(kind) {
		return errNotFound
	}
	if err := s.storage.Remove(kind, r.PathValue("id")); err != nil {
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to remove the extension", Cause: err}
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// contentTypes are the kinds of file an extension is served as. Anything
// else, HTML included, goes out as a download that no browser runs.
var contentTypes = map[string]string{
	".css":   "text/css; charset=utf-8",
	".js":    "text/javascript; charset=utf-8",
	".mjs":   "text/javascript; charset=utf-8",
	".json":  "application/json",
	".map":   "application/json",
	".png":   "image/png",
	".jpg":   "image/jpeg",
	".jpeg":  "image/jpeg",
	".gif":   "image/gif",
	".webp":  "image/webp",
	".avif":  "image/avif",
	".svg":   "image/svg+xml",
	".ico":   "image/x-icon",
	".cur":   "image/x-icon",
	".woff":  "font/woff",
	".woff2": "font/woff2",
	".ttf":   "font/ttf",
	".otf":   "font/otf",
	".mp3":   "audio/mpeg",
	".m4a":   "audio/mp4",
	".ogg":   "audio/ogg",
	".wav":   "audio/wav",
	".txt":   "text/plain; charset=utf-8",
}

func contentType(name string) string {
	if known, ok := contentTypes[strings.ToLower(path.Ext(name))]; ok {
		return known
	}
	return "application/octet-stream"
}

func (s *Service) file(w http.ResponseWriter, r *http.Request) error {
	name := r.PathValue("path")
	file, info, err := s.storage.Open(r.PathValue("kind"), r.PathValue("revision"), name)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return errNotFound
		}
		return &httphandler.Error{Code: http.StatusInternalServerError, Message: "failed to read the file", Cause: err}
	}
	defer file.Close()
	header := w.Header()
	header.Set("Content-Type", contentType(name))
	header.Set("X-Content-Type-Options", "nosniff")
	// A picture opened on its own, an SVG above all, runs nothing.
	header.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
	// The revision in the address changes with every upload.
	header.Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeContent(w, r, "", info.ModTime(), file)
	return nil
}
