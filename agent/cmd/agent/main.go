package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"

	monitoragent "github.com/example/monitor-platform/agent/internal/agent"
)

func main() {
	logger := log.New(os.Stdout, "monitor-agent ", log.LstdFlags|log.LUTC)
	config, err := monitoragent.LoadConfig()
	if err != nil {
		logger.Fatalf("configuration error: %v", err)
	}
	handled, err := monitoragent.RunAsWindowsService(config, logger)
	if err != nil {
		logger.Fatalf("windows service error: %v", err)
	}
	if handled {
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	logger.Printf("starting version=%s poll_interval=%s services=%d",
		monitoragent.Version, config.PollInterval, len(config.Services))
	if err := monitoragent.Run(ctx, config, logger); err != nil {
		logger.Fatalf("agent stopped: %v", err)
	}
}
