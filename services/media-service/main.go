package main

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

var allowedMIMEs = map[string]bool{
	"image/webp":      true,
	"image/avif":      true,
	"image/jpeg":      true,
	"image/png":       true,
	"application/pdf": true,
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("media-service", "media_db"))

	mux.HandleFunc("/api/v1/media/presign-upload", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			common.WriteJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		var req struct {
			FileName  string `json:"fileName"`
			MimeType  string `json:"mimeType"`
			SizeBytes int64  `json:"sizeBytes"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
			return
		}
		if !allowedMIMEs[strings.ToLower(req.MimeType)] {
			common.WriteJSON(w, http.StatusUnsupportedMediaType, map[string]string{"error": "unsupported_mime_type"})
			return
		}
		if req.SizeBytes <= 0 || req.SizeBytes > 25*1024*1024 {
			common.WriteJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "file_size_exceeded"})
			return
		}
		common.WriteJSON(w, http.StatusOK, map[string]any{
			"storageKey": "private/uploads/" + common.NewTraceID() + "/" + req.FileName,
			"expiresAt":  time.Now().UTC().Add(15 * time.Minute).Format(time.RFC3339),
			"validated":  true,
		})
	})

	_ = common.StartServiceHTTPServer(context.Background(), "media-service", "8089", mux)
}
