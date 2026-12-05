package main

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

type OrderRecord struct {
	ID                  string    `json:"id"`
	UserID              string    `json:"userId"`
	UserEmail           string    `json:"userEmail"`
	CourseID            string    `json:"courseId"`
	CourseTitleSnapshot string    `json:"courseTitleSnapshot"`
	BasePriceKopecks    int64     `json:"basePriceKopecks"`
	DiscountKopecks     int64     `json:"discountKopecks"`
	FinalAmountKopecks  int64     `json:"finalAmountKopecks"`
	Provider            string    `json:"provider"`
	Status              string    `json:"status"`
	CreatedAt           time.Time `json:"createdAt"`
}

var (
	mu     sync.RWMutex
	orders = make(map[string]OrderRecord)
	outbox = make([]common.OutboxEvent, 0)
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("order-service", "order_db"))

	mux.HandleFunc("/api/v1/orders/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			var ord OrderRecord
			if err := json.NewDecoder(r.Body).Decode(&ord); err != nil {
				common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
				return
			}
			if ord.BasePriceKopecks < 0 || ord.DiscountKopecks < 0 || ord.DiscountKopecks > ord.BasePriceKopecks {
				common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_order_amount"})
				return
			}
			ord.FinalAmountKopecks = ord.BasePriceKopecks - ord.DiscountKopecks
			ord.Status = "pending"
			ord.CreatedAt = time.Now().UTC()

			mu.Lock()
			orders[ord.ID] = ord
			outbox = append(outbox, common.OutboxEvent{
				EventID:     "evt_ord_" + ord.ID,
				RoutingKey:  "order.created",
				AggregateID: ord.ID,
				Payload: map[string]any{
					"orderId":            ord.ID,
					"userId":             ord.UserID,
					"courseId":           ord.CourseID,
					"finalAmountKopecks": ord.FinalAmountKopecks,
				},
				Status:    "pending",
				CreatedAt: time.Now().UTC(),
			})
			mu.Unlock()

			common.WriteJSON(w, http.StatusCreated, ord)
			return
		}

		mu.RLock()
		list := make([]OrderRecord, 0, len(orders))
		for _, o := range orders {
			list = append(list, o)
		}
		mu.RUnlock()
		common.WriteJSON(w, http.StatusOK, map[string]any{"items": list})
	})

	_ = common.StartServiceHTTPServer(context.Background(), "order-service", "8085", mux)
}
