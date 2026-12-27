package agent

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestClientAuthenticatesInstructionsAndTelemetry(t *testing.T) {
	token := "mona." + strings.Repeat("x", 90)
	requests := 0
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		requests++
		if request.Header.Get("Authorization") != "Bearer "+token {
			t.Errorf("missing bearer credential")
		}
		switch request.URL.Path {
		case "/api/v1/agent/instructions":
			response.Header().Set("Content-Type", "application/json")
			json.NewEncoder(response).Encode(Instruction{CollectNow: true, NextScheduledAt: time.Now()})
		case "/api/v1/agent/telemetry":
			response.WriteHeader(http.StatusAccepted)
		default:
			response.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	client := NewClient(Config{ServerURL: server.URL, Token: token})
	client.http = server.Client()
	client.http.Timeout = 2 * time.Second

	instruction, err := client.Instructions(context.Background())
	if err != nil || !instruction.CollectNow {
		t.Fatalf("Instructions() = %#v, %v", instruction, err)
	}
	if err := client.Send(context.Background(), Snapshot{Hostname: "srv", CollectedAt: time.Now()}); err != nil {
		t.Fatalf("Send() error = %v", err)
	}
	if requests != 2 {
		t.Fatalf("requests = %d", requests)
	}
}
