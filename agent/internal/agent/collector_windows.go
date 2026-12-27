//go:build windows

package agent

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

var (
	kernel32Memory       = windows.NewLazySystemDLL("kernel32.dll").NewProc("GlobalMemoryStatusEx")
	kernel32SystemTimes  = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetSystemTimes")
	kernel32GetTickCount = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetTickCount64")
)

type memoryStatusEx struct {
	Length            uint32
	MemoryLoad        uint32
	TotalPhysical     uint64
	AvailablePhysical uint64
	TotalPageFile     uint64
	AvailablePageFile uint64
	TotalVirtual      uint64
	AvailableVirtual  uint64
	AvailableExtended uint64
}

func Collect(ctx context.Context, services []string) (Snapshot, error) {
	hostname, err := os.Hostname()
	if err != nil {
		return Snapshot{}, fmt.Errorf("hostname: %w", err)
	}
	cpu, err := windowsCPUUsage(ctx)
	if err != nil {
		return Snapshot{}, err
	}
	memoryTotal, memoryAvailable, err := windowsMemory()
	if err != nil {
		return Snapshot{}, err
	}
	diskValues, err := windowsDisks()
	if err != nil {
		return Snapshot{}, err
	}
	osName, osVersion := windowsOperatingSystem()
	rootTotal, rootAvailable := windowsRootDisk(diskValues)
	return Snapshot{
		Hostname: hostname, OperatingSystem: osName, OperatingSystemVersion: osVersion,
		AgentVersion: Version, CollectedAt: time.Now().UTC(), CPUUsagePercent: cpu,
		MemoryTotalBytes: memoryTotal, MemoryAvailableBytes: memoryAvailable,
		DiskTotalBytes: rootTotal, DiskAvailableBytes: rootAvailable,
		UptimeSeconds: windowsUptimeSeconds(), Disks: diskValues,
		Services: windowsServiceStatuses(services),
	}, nil
}

func windowsCPUUsage(ctx context.Context) (float64, error) {
	idleBefore, totalBefore, err := windowsCPUTimes()
	if err != nil {
		return 0, err
	}
	timer := time.NewTimer(250 * time.Millisecond)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return 0, ctx.Err()
	case <-timer.C:
	}
	idleAfter, totalAfter, err := windowsCPUTimes()
	if err != nil {
		return 0, err
	}
	totalDelta, idleDelta := totalAfter-totalBefore, idleAfter-idleBefore
	if totalDelta == 0 || idleDelta > totalDelta {
		return 0, nil
	}
	return float64(totalDelta-idleDelta) * 100 / float64(totalDelta), nil
}

func windowsCPUTimes() (uint64, uint64, error) {
	var idle, kernel, user windows.Filetime
	result, _, callErr := kernel32SystemTimes.Call(
		uintptr(unsafe.Pointer(&idle)), uintptr(unsafe.Pointer(&kernel)), uintptr(unsafe.Pointer(&user)),
	)
	if result == 0 {
		return 0, 0, fmt.Errorf("cpu: GetSystemTimes: %w", callErr)
	}
	idleTicks := filetimeTicks(idle)
	return idleTicks, filetimeTicks(kernel) + filetimeTicks(user), nil
}

func filetimeTicks(value windows.Filetime) uint64 {
	return uint64(value.HighDateTime)<<32 | uint64(value.LowDateTime)
}

func windowsMemory() (uint64, uint64, error) {
	status := memoryStatusEx{Length: uint32(unsafe.Sizeof(memoryStatusEx{}))}
	result, _, callErr := kernel32Memory.Call(uintptr(unsafe.Pointer(&status)))
	if result == 0 {
		return 0, 0, fmt.Errorf("memory: GlobalMemoryStatusEx: %w", callErr)
	}
	if status.TotalPhysical == 0 {
		return 0, 0, errors.New("memory: total physical memory unavailable")
	}
	return status.TotalPhysical, status.AvailablePhysical, nil
}

func windowsDisks() ([]DiskSnapshot, error) {
	required, err := windows.GetLogicalDriveStrings(0, nil)
	if err != nil || required == 0 {
		return nil, fmt.Errorf("disks: list logical drives: %w", err)
	}
	buffer := make([]uint16, required+1)
	if _, err := windows.GetLogicalDriveStrings(uint32(len(buffer)), &buffer[0]); err != nil {
		return nil, fmt.Errorf("disks: list logical drives: %w", err)
	}
	result := make([]DiskSnapshot, 0, 8)
	for _, drive := range splitUTF16MultiString(buffer) {
		pointer, err := windows.UTF16PtrFromString(drive)
		if err != nil || windows.GetDriveType(pointer) != windows.DRIVE_FIXED {
			continue
		}
		var available, total, free uint64
		if err := windows.GetDiskFreeSpaceEx(pointer, &available, &total, &free); err != nil || total == 0 {
			continue
		}
		result = append(result, DiskSnapshot{MountPoint: drive, Filesystem: "fixed", TotalBytes: total, AvailableBytes: available})
		if len(result) == 64 {
			break
		}
	}
	if len(result) == 0 {
		return nil, errors.New("disks: no fixed drive found")
	}
	sort.Slice(result, func(left, right int) bool { return result[left].MountPoint < result[right].MountPoint })
	return result, nil
}

func splitUTF16MultiString(value []uint16) []string {
	result := make([]string, 0)
	start := 0
	for index, current := range value {
		if current != 0 {
			continue
		}
		if index == start {
			break
		}
		result = append(result, windows.UTF16ToString(value[start:index]))
		start = index + 1
	}
	return result
}

func windowsRootDisk(values []DiskSnapshot) (uint64, uint64) {
	root := strings.ToUpper(strings.TrimSpace(os.Getenv("SystemDrive")))
	if root != "" {
		root += `\`
		for _, value := range values {
			if strings.EqualFold(value.MountPoint, root) {
				return value.TotalBytes, value.AvailableBytes
			}
		}
	}
	return values[0].TotalBytes, values[0].AvailableBytes
}

func windowsUptimeSeconds() uint64 {
	result, _, _ := kernel32GetTickCount.Call()
	return uint64(result) / 1000
}

func windowsOperatingSystem() (string, string) {
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows NT\CurrentVersion`, registry.QUERY_VALUE)
	if err == nil {
		defer key.Close()
		product, _, _ := key.GetStringValue("ProductName")
		display, _, _ := key.GetStringValue("DisplayVersion")
		build, _, _ := key.GetStringValue("CurrentBuildNumber")
		if product != "" {
			product = normalizeWindowsProductName(product, build)
			version := strings.TrimSpace(strings.Join([]string{display, build}, " build "))
			return product, version
		}
	}
	version := windows.RtlGetVersion()
	return "Windows", fmt.Sprintf("%d.%d build %d", version.MajorVersion, version.MinorVersion, version.BuildNumber)
}

func normalizeWindowsProductName(product, build string) string {
	buildNumber, err := strconv.ParseUint(strings.TrimSpace(build), 10, 32)
	if err == nil && buildNumber >= 22000 && strings.Contains(product, "Windows 10") {
		return strings.Replace(product, "Windows 10", "Windows 11", 1)
	}
	return product
}

func windowsServiceStatuses(names []string) []ServiceSnapshot {
	result := make([]ServiceSnapshot, 0, len(names))
	manager, err := mgr.Connect()
	if err != nil {
		for _, name := range names {
			result = append(result, ServiceSnapshot{Name: name, Status: "unknown"})
		}
		return result
	}
	defer manager.Disconnect()
	for _, name := range names {
		status := "unknown"
		service, err := manager.OpenService(name)
		if err == nil {
			current, queryErr := service.Query()
			service.Close()
			if queryErr == nil {
				status = windowsServiceState(current.State)
			}
		}
		result = append(result, ServiceSnapshot{Name: name, Status: status})
	}
	return result
}

func windowsServiceState(state svc.State) string {
	switch state {
	case svc.Running:
		return "active"
	case svc.StartPending, svc.ContinuePending:
		return "activating"
	case svc.StopPending, svc.PausePending:
		return "deactivating"
	case svc.Stopped, svc.Paused:
		return "inactive"
	default:
		return "unknown"
	}
}
