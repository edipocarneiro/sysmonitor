//go:build windows

package agent

import (
	"os"
	"path/filepath"
)

func defaultConfigFile() string {
	programData := os.Getenv("ProgramData")
	if programData == "" {
		programData = `C:\ProgramData`
	}
	return filepath.Join(programData, "Monitor Platform", "Agent", "agent.env")
}
