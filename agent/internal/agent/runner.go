package agent

import (
	"context"
	"log"
	"time"
)

func Run(ctx context.Context, config Config, logger *log.Logger) error {
	client := NewClient(config)
	ticker := time.NewTicker(config.PollInterval)
	defer ticker.Stop()
	for {
		if err := runOnce(ctx, client, config.Services, logger); err != nil && ctx.Err() == nil {
			logger.Printf("cycle failed: %v", err)
		}
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		}
	}
}

func runOnce(ctx context.Context, client *Client, services []string, logger *log.Logger) error {
	instruction, err := client.Instructions(ctx)
	if err != nil {
		return err
	}
	if !instruction.CollectNow {
		return nil
	}
	snapshot, err := Collect(ctx, services)
	if err != nil {
		return err
	}
	if err := client.Send(ctx, snapshot); err != nil {
		return err
	}
	logger.Printf("snapshot delivered collected_at=%s disks=%d services=%d", snapshot.CollectedAt.Format(time.RFC3339), len(snapshot.Disks), len(snapshot.Services))
	return nil
}
