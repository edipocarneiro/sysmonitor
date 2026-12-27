//go:build windows

package agent

import (
	"context"
	"log"
	"strings"

	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/eventlog"
)

const windowsServiceName = "MonitorAgent"

type windowsService struct {
	config Config
	logger *log.Logger
}

type eventLogWriter struct{ log *eventlog.Log }

func (writer eventLogWriter) Write(value []byte) (int, error) {
	message := strings.TrimSpace(string(value))
	if message != "" {
		_ = writer.log.Info(1, message)
	}
	return len(value), nil
}

func RunAsWindowsService(config Config, fallback *log.Logger) (bool, error) {
	isService, err := svc.IsWindowsService()
	if err != nil || !isService {
		return false, err
	}
	logger := fallback
	eventLogger, eventErr := eventlog.Open(windowsServiceName)
	if eventErr == nil {
		defer eventLogger.Close()
		logger = log.New(eventLogWriter{log: eventLogger}, "monitor-agent ", log.LstdFlags|log.LUTC)
	}
	err = svc.Run(windowsServiceName, &windowsService{config: config, logger: logger})
	return true, err
}

func (service *windowsService) Execute(_ []string, requests <-chan svc.ChangeRequest, changes chan<- svc.Status) (bool, uint32) {
	changes <- svc.Status{State: svc.StartPending}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- Run(ctx, service.config, service.logger) }()
	status := svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	changes <- status
	for {
		select {
		case err := <-done:
			if err != nil {
				service.logger.Printf("service loop stopped: %v", err)
				return true, 1
			}
			return false, 0
		case request := <-requests:
			switch request.Cmd {
			case svc.Interrogate:
				changes <- status
			case svc.Stop, svc.Shutdown:
				changes <- svc.Status{State: svc.StopPending}
				cancel()
				if err := <-done; err != nil {
					service.logger.Printf("service shutdown failed: %v", err)
					return true, 1
				}
				return false, 0
			}
		}
	}
}
