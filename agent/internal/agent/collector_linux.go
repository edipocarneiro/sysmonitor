//go:build linux

package agent

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"syscall"
	"time"
)

func Collect(ctx context.Context, services []string) (Snapshot, error) {
	hostname, err := os.Hostname()
	if err != nil {
		return Snapshot{}, fmt.Errorf("hostname: %w", err)
	}
	cpu, err := cpuUsage(ctx)
	if err != nil {
		return Snapshot{}, err
	}
	memoryTotal, memoryAvailable, err := memory()
	if err != nil {
		return Snapshot{}, err
	}
	diskValues, err := disks()
	if err != nil {
		return Snapshot{}, err
	}
	uptime, err := uptimeSeconds()
	if err != nil {
		return Snapshot{}, err
	}
	load1, load5, load15, err := loadAverage()
	if err != nil {
		return Snapshot{}, err
	}
	osName, osVersion := operatingSystem()
	rootTotal, rootAvailable := rootDisk(diskValues)
	return Snapshot{Hostname: hostname, OperatingSystem: osName, OperatingSystemVersion: osVersion,
		AgentVersion: Version, CollectedAt: time.Now().UTC(), CPUUsagePercent: cpu,
		MemoryTotalBytes: memoryTotal, MemoryAvailableBytes: memoryAvailable,
		DiskTotalBytes: rootTotal, DiskAvailableBytes: rootAvailable, UptimeSeconds: uptime,
		LoadAverage1m: load1, LoadAverage5m: load5, LoadAverage15m: load15,
		Disks: diskValues, Services: serviceStatuses(ctx, services)}, nil
}

func cpuUsage(ctx context.Context) (float64, error) {
	return averageCPUUsage(ctx, cpuTimes, 12, 10*time.Second)
}

// averageCPUUsage weights every interval by its CPU ticks, so short idle gaps
// cannot dominate the result on hosts with periodic workloads.
func averageCPUUsage(ctx context.Context, read func() (uint64, uint64, error),
	intervals int, interval time.Duration) (float64, error) {
	if intervals < 1 || interval < 0 {
		return 0, errors.New("cpu: invalid sampling window")
	}
	idleBefore, totalBefore, err := read()
	if err != nil {
		return 0, err
	}
	var totalTicks, busyTicks uint64
	for i := 0; i < intervals; i++ {
		timer := time.NewTimer(interval)
		select {
		case <-ctx.Done():
			timer.Stop()
			return 0, ctx.Err()
		case <-timer.C:
		}
		idleAfter, totalAfter, err := read()
		if err != nil {
			return 0, err
		}
		if totalAfter <= totalBefore || idleAfter < idleBefore ||
			idleAfter-idleBefore > totalAfter-totalBefore {
			return 0, errors.New("cpu: invalid counter delta")
		}
		totalDelta := totalAfter - totalBefore
		busyTicks += totalDelta - (idleAfter - idleBefore)
		totalTicks += totalDelta
		idleBefore, totalBefore = idleAfter, totalAfter
	}
	return float64(busyTicks) * 100 / float64(totalTicks), nil
}

func cpuTimes() (uint64, uint64, error) {
	line, err := firstLine("/proc/stat")
	if err != nil {
		return 0, 0, fmt.Errorf("cpu: %w", err)
	}
	fields := strings.Fields(line)
	if len(fields) < 5 || fields[0] != "cpu" {
		return 0, 0, errors.New("cpu: invalid /proc/stat")
	}
	values := make([]uint64, 0, len(fields)-1)
	var total uint64
	for _, field := range fields[1:] {
		value, err := strconv.ParseUint(field, 10, 64)
		if err != nil {
			return 0, 0, errors.New("cpu: invalid value")
		}
		values = append(values, value)
		total += value
	}
	idle := values[3]
	if len(values) > 4 {
		idle += values[4]
	}
	return idle, total, nil
}

func memory() (uint64, uint64, error) {
	file, err := os.Open("/proc/meminfo")
	if err != nil {
		return 0, 0, fmt.Errorf("memory: %w", err)
	}
	defer file.Close()
	var total, available uint64
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 2 {
			continue
		}
		value, _ := strconv.ParseUint(fields[1], 10, 64)
		switch strings.TrimSuffix(fields[0], ":") {
		case "MemTotal":
			total = value * 1024
		case "MemAvailable":
			available = value * 1024
		}
	}
	if total == 0 {
		return 0, 0, errors.New("memory: MemTotal unavailable")
	}
	return total, available, scanner.Err()
}

func disks() ([]DiskSnapshot, error) {
	file, err := os.Open("/proc/mounts")
	if err != nil {
		return nil, fmt.Errorf("disks: %w", err)
	}
	defer file.Close()
	virtual := map[string]bool{"proc": true, "sysfs": true, "tmpfs": true, "devtmpfs": true, "devpts": true, "cgroup": true, "cgroup2": true, "overlay": true, "squashfs": true, "tracefs": true, "securityfs": true, "pstore": true, "debugfs": true, "mqueue": true, "hugetlbfs": true, "fusectl": true, "configfs": true, "autofs": true, "ramfs": true}
	seen := map[string]bool{}
	result := make([]DiskSnapshot, 0)
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 3 || virtual[fields[2]] || seen[fields[1]] {
			continue
		}
		mount := strings.ReplaceAll(fields[1], `\040`, " ")
		var stat syscall.Statfs_t
		if syscall.Statfs(mount, &stat) != nil {
			continue
		}
		total := stat.Blocks * uint64(stat.Bsize)
		if total == 0 {
			continue
		}
		disk := DiskSnapshot{MountPoint: mount, Filesystem: fields[2], TotalBytes: total, AvailableBytes: stat.Bavail * uint64(stat.Bsize)}
		if stat.Files > 0 && stat.Ffree <= stat.Files {
			disk.TotalInodes, disk.FreeInodes = &stat.Files, &stat.Ffree
		}
		result = append(result, disk)
		seen[fields[1]] = true
		if len(result) == 64 {
			break
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	if len(result) == 0 {
		return nil, errors.New("disks: no persistent filesystem found")
	}
	return result, nil
}

func rootDisk(values []DiskSnapshot) (uint64, uint64) {
	for _, value := range values {
		if value.MountPoint == "/" {
			return value.TotalBytes, value.AvailableBytes
		}
	}
	return values[0].TotalBytes, values[0].AvailableBytes
}
func uptimeSeconds() (uint64, error) {
	line, err := firstLine("/proc/uptime")
	if err != nil {
		return 0, fmt.Errorf("uptime: %w", err)
	}
	fields := strings.Fields(line)
	if len(fields) == 0 {
		return 0, errors.New("uptime: invalid value")
	}
	value, err := strconv.ParseFloat(fields[0], 64)
	if err != nil || value < 0 {
		return 0, errors.New("uptime: invalid value")
	}
	return uint64(value), nil
}
func loadAverage() (float64, float64, float64, error) {
	line, err := firstLine("/proc/loadavg")
	if err != nil {
		return 0, 0, 0, fmt.Errorf("load: %w", err)
	}
	fields := strings.Fields(line)
	if len(fields) < 3 {
		return 0, 0, 0, errors.New("load: invalid value")
	}
	values := [3]float64{}
	for index := range values {
		values[index], err = strconv.ParseFloat(fields[index], 64)
		if err != nil {
			return 0, 0, 0, errors.New("load: invalid value")
		}
	}
	return values[0], values[1], values[2], nil
}
func operatingSystem() (string, string) {
	data, err := os.ReadFile("/etc/os-release")
	if err != nil {
		return "Linux", ""
	}
	values := map[string]string{}
	for _, line := range strings.Split(string(data), "\n") {
		parts := strings.SplitN(line, "=", 2)
		if len(parts) == 2 {
			values[parts[0]] = strings.Trim(parts[1], `"`)
		}
	}
	name := values["NAME"]
	if name == "" {
		name = "Linux"
	}
	return name, values["VERSION_ID"]
}

func serviceStatuses(parent context.Context, names []string) []ServiceSnapshot {
	result := make([]ServiceSnapshot, 0, len(names))
	for _, name := range names {
		ctx, cancel := context.WithTimeout(parent, 3*time.Second)
		output, err := exec.CommandContext(ctx, "systemctl", "is-active", name).Output()
		cancel()
		status := strings.TrimSpace(string(output))
		if status == "" {
			if err != nil {
				status = "unknown"
			} else {
				status = "inactive"
			}
		}
		switch status {
		case "active", "inactive", "failed", "activating", "deactivating":
		default:
			status = "unknown"
		}
		result = append(result, ServiceSnapshot{Name: name, Status: status})
	}
	return result
}
func firstLine(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	scanner := bufio.NewScanner(file)
	if !scanner.Scan() {
		if scanner.Err() != nil {
			return "", scanner.Err()
		}
		return "", errors.New("empty file")
	}
	return scanner.Text(), nil
}
