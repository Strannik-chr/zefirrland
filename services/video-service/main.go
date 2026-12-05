package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"os"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("video-service", "video_db"))

	mux.HandleFunc("/api/v1/video/playback-token", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			common.WriteJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		var req struct {
			UserID   string `json:"userId"`
			CourseID string `json:"courseId"`
			LessonID string `json:"lessonId"`
			AssetID  string `json:"assetId"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.UserID == "" || req.AssetID == "" {
			common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_request"})
			return
		}

		exp := time.Now().UTC().Add(15 * time.Minute)
		claims, _ := json.Marshal(map[string]any{
			"uid": req.UserID,
			"cid": req.CourseID,
			"lid": req.LessonID,
			"aid": req.AssetID,
			"exp": exp.Unix(),
		})
		payloadB64 := base64.RawURLEncoding.EncodeToString(claims)
		secret := os.Getenv("KINESCOPE_PLAYBACK_SIGNING_SECRET")
		if secret == "" {
			secret = "zefirelle_ephemeral_video_signing_key"
		}
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write([]byte(payloadB64))
		sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))

		common.WriteJSON(w, http.StatusOK, map[string]any{
			"assetId":       req.AssetID,
			"playbackToken": payloadB64 + "." + sig,
			"expiresAt":     exp.Format(time.RFC3339),
			"ttlSeconds":    900,
		})
	})

	_ = common.StartServiceHTTPServer(context.Background(), "video-service", "8088", mux)
}
