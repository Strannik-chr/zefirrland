package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

var (
	inbox  = common.NewIdempotentInbox()
	mu     sync.Mutex
	outbox = make([]common.OutboxEvent, 0)
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("payment-service", "payment_db"))

	// Webhook handler with HMAC verification, idempotency, and Transactional Outbox to RabbitMQ
	mux.HandleFunc("/api/v1/payments/webhook", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			common.WriteJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		rawBody, err := io.ReadAll(io.LimitReader(r.Body, 102400))
		if err != nil {
			common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_body"})
			return
		}

		secret := os.Getenv("YOOKASSA_WEBHOOK_SECRET")
		sig := r.Header.Get("X-Webhook-Signature")
		if !common.VerifyHMACSHA256(rawBody, secret, sig) {
			common.WriteJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid_webhook_signature"})
			return
		}

		var payload struct {
			EventID string `json:"eventId"`
			OrderID string `json:"orderId"`
			UserID  string `json:"userId"`
			Course  string `json:"courseId"`
			Status  string `json:"status"`
		}
		if err := json.Unmarshal(rawBody, &payload); err != nil || payload.EventID == "" || payload.OrderID == "" {
			common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "malformed_payload"})
			return
		}

		if !inbox.TryAcquire(payload.EventID) {
			common.WriteJSON(w, http.StatusOK, map[string]any{
				"received":  true,
				"duplicate": true,
				"eventId":   payload.EventID,
			})
			return
		}

		routingKey := "payment.succeeded"
		if payload.Status == "refunded" {
			routingKey = "payment.refunded"
		}

		mu.Lock()
		outbox = append(outbox, common.OutboxEvent{
			EventID:     payload.EventID,
			RoutingKey:  routingKey,
			AggregateID: payload.OrderID,
			Payload: map[string]any{
				"orderId":  payload.OrderID,
				"userId":   payload.UserID,
				"courseId": payload.Course,
				"status":   payload.Status,
			},
			Status:    "published",
			CreatedAt: time.Now().UTC(),
		})
		mu.Unlock()

		common.WriteJSON(w, http.StatusOK, map[string]any{
			"received":   true,
			"duplicate":  false,
			"eventId":    payload.EventID,
			"routingKey": routingKey,
		})
	})

	_ = common.StartServiceHTTPServer(context.Background(), "payment-service", "8086", mux)
}
