package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

type Instruction struct {
	CollectNow      bool      `json:"collectNow"`
	NextScheduledAt time.Time `json:"nextScheduledAt"`
}

type Client struct {
	baseURL string
	token   string
	http    *http.Client
}

func NewClient(config Config) *Client {
	return &Client{baseURL: config.ServerURL, token: config.Token, http: &http.Client{Timeout: 10 * time.Second}}
}

func (client *Client) Instructions(ctx context.Context) (Instruction, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, client.baseURL+"/api/v1/agent/instructions", nil)
	if err != nil {
		return Instruction{}, err
	}
	client.authorize(request)
	response, err := client.http.Do(request)
	if err != nil {
		return Instruction{}, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		io.Copy(io.Discard, io.LimitReader(response.Body, 1<<20))
		return Instruction{}, fmt.Errorf("instructions returned HTTP %d", response.StatusCode)
	}
	var instruction Instruction
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&instruction); err != nil {
		return Instruction{}, errors.New("invalid instructions response")
	}
	return instruction, nil
}

func (client *Client) Send(ctx context.Context, snapshot Snapshot) error {
	body, err := json.Marshal(snapshot)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, client.baseURL+"/api/v1/agent/telemetry", bytes.NewReader(body))
	if err != nil {
		return err
	}
	client.authorize(request)
	request.Header.Set("Content-Type", "application/json")
	response, err := client.http.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	io.Copy(io.Discard, io.LimitReader(response.Body, 1<<20))
	if response.StatusCode != http.StatusAccepted {
		return fmt.Errorf("telemetry returned HTTP %d", response.StatusCode)
	}
	return nil
}

func (client *Client) authorize(request *http.Request) {
	request.Header.Set("Authorization", "Bearer "+client.token)
	request.Header.Set("User-Agent", "monitor-agent/"+Version)
}
