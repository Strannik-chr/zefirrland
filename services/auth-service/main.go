package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

type UserCredential struct {
	UserID        string    `json:"userId"`
	Email         string    `json:"email"`
	PasswordHash  string    `json:"-"`
	Role          string    `json:"role"`
	EmailVerified bool      `json:"emailVerified"`
	TotpEnabled   bool      `json:"totpEnabled"`
	CreatedAt     time.Time `json:"createdAt"`
}

var (
	mu    sync.RWMutex
	users = make(map[string]UserCredential)
)

func hashPassword(password, salt string) string {
	h := sha256.Sum256([]byte(salt + ":" + password))
	return hex.EncodeToString(h[:])
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("auth-service", "auth_db"))

	mux.HandleFunc("/api/v1/auth/register", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			common.WriteJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		var req struct {
			Email    string `json:"email"`
			Password string `json:"password"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
			return
		}
		email := strings.ToLower(strings.TrimSpace(req.Email))
		if !strings.Contains(email, "@") || len(req.Password) < 8 {
			common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "validation_failed"})
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if _, exists := users[email]; exists {
			common.WriteJSON(w, http.StatusConflict, map[string]string{"error": "email_already_registered"})
			return
		}
		uidBytes := make([]byte, 8)
		_, _ = rand.Read(uidBytes)
		u := UserCredential{
			UserID:        "usr_" + hex.EncodeToString(uidBytes),
			Email:         email,
			PasswordHash:  hashPassword(req.Password, email),
			Role:          "student",
			EmailVerified: true,
			CreatedAt:     time.Now().UTC(),
		}
		users[email] = u
		common.WriteJSON(w, http.StatusCreated, u)
	})

	_ = common.StartServiceHTTPServer(context.Background(), "auth-service", "8081", mux)
}
