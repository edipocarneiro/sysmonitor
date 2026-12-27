package agent

import "time"

type DiskSnapshot struct {
	FreeInodes     *uint64 `json:"freeInodes,omitempty"`
	TotalInodes    *uint64 `json:"totalInodes,omitempty"`
	MountPoint     string  `json:"mountPoint"`
	Filesystem     string  `json:"filesystem"`
	TotalBytes     uint64  `json:"totalBytes"`
	AvailableBytes uint64  `json:"availableBytes"`
}

type ServiceSnapshot struct {
	Name   string `json:"name"`
	Status string `json:"status"`
}

type Snapshot struct {
	Hostname               string            `json:"hostname"`
	OperatingSystem        string            `json:"operatingSystem"`
	OperatingSystemVersion string            `json:"operatingSystemVersion,omitempty"`
	AgentVersion           string            `json:"agentVersion"`
	CollectedAt            time.Time         `json:"collectedAt"`
	CPUUsagePercent        float64           `json:"cpuUsagePercent"`
	MemoryTotalBytes       uint64            `json:"memoryTotalBytes"`
	MemoryAvailableBytes   uint64            `json:"memoryAvailableBytes"`
	DiskTotalBytes         uint64            `json:"diskTotalBytes"`
	DiskAvailableBytes     uint64            `json:"diskAvailableBytes"`
	UptimeSeconds          uint64            `json:"uptimeSeconds"`
	LoadAverage1m          float64           `json:"loadAverage1m"`
	LoadAverage5m          float64           `json:"loadAverage5m"`
	LoadAverage15m         float64           `json:"loadAverage15m"`
	Disks                  []DiskSnapshot    `json:"disks"`
	Services               []ServiceSnapshot `json:"services"`
}
