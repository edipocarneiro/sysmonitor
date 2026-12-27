//go:build !windows

package agent

import "log"

func RunAsWindowsService(Config, *log.Logger) (bool, error) { return false, nil }
