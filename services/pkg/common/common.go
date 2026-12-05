package common

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"sync"
	"time"
)

// ServiceTelemetry holds OpenTelemetry-compatible trace and health metadata.
type ServiceTelemetry struct {
	ServiceName string `json:"service"`
	Status      string `json:"status"`
	SchemaOwner string `json:"schemaOwner"`
	TraceID     string `json:"traceId"`
	Timestamp   string `json:"timestampUtc"`
}

func NewTraceID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if w.Header().Get("X-Trace-Id") == "" {
		w.Header().Set("X-Trace-Id", NewTraceID())
	}
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func HealthHandler(serviceName, schemaOwner string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		traceID := r.Header.Get("X-Trace-Id")
		if traceID == "" {
			traceID = NewTraceID()
		}
		w.Header().Set("X-Trace-Id", traceID)
		WriteJSON(w, http.StatusOK, ServiceTelemetry{
			ServiceName: serviceName,
			Status:      "healthy",
			SchemaOwner: schemaOwner,
			TraceID:     traceID,
			Timestamp:   time.Now().UTC().Format(time.RFC3339),
		})
	}
}

// VerifyHMACSHA256 performs constant-time HMAC signature verification.
func VerifyHMACSHA256(rawBody []byte, secret, providedHex string) bool {
	if secret == "" || providedHex == "" {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(rawBody)
	expected := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(providedHex))
}

// IdempotentInbox tracks processed RabbitMQ event IDs to prevent duplicate side effects.
type IdempotentInbox struct {
	mu   sync.Mutex
	seen map[string]time.Time
}

func NewIdempotentInbox() *IdempotentInbox {
	return &IdempotentInbox{seen: make(map[string]time.Time)}
}

func (i *IdempotentInbox) TryAcquire(eventID string) bool {
	i.mu.Lock()
	defer i.mu.Unlock()
	if _, exists := i.seen[eventID]; exists {
		return false
	}
	i.seen[eventID] = time.Now().UTC()
	return true
}

// OutboxEvent represents an event persisted in the service's transactional outbox before publishing to RabbitMQ.
type OutboxEvent struct {
	EventID     string         `json:"eventId"`
	RoutingKey  string         `json:"routingKey"`
	AggregateID string         `json:"aggregateId"`
	Payload     map[string]any `json:"payload"`
	Status      string         `json:"status"`
	Attempts    int            `json:"attempts"`
	CreatedAt   time.Time      `json:"createdAt"`
}

func StartServiceHTTPServer(ctx context.Context, serviceName, defaultPort string, mux *http.ServeMux) error {
	port := os.Getenv("PORT")
	if port == "" {
		port = defaultPort
	}
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	logger.Info("starting microservice", "service", serviceName, "port", port)

	srv := &http.Server{
		Addr:              fmt.Sprintf("0.0.0.0:%s", port),
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	}()
	return srv.ListenAndServe()
}
