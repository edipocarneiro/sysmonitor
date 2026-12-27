//go:build windows

package agent

import (
	"context"
	"testing"
)

func TestWindowsCollectorReadsHostSnapshot(t *testing.T) {
	snapshot, err := Collect(context.Background(), nil)
	if err != nil {
		t.Fatalf("Collect() error = %v", err)
	}
	if snapshot.Hostname == "" {
		t.Fatal("Collect() returned an empty hostname")
	}
	if snapshot.OperatingSystem == "" {
		t.Fatal("Collect() returned an empty operating system")
	}
	if snapshot.MemoryTotalBytes == 0 {
		t.Fatal("Collect() returned zero total memory")
	}
	if snapshot.UptimeSeconds == 0 {
		t.Fatal("Collect() returned zero uptime")
	}
	if len(snapshot.Disks) == 0 {
		t.Fatal("Collect() returned no fixed disks")
	}
}

func TestNormalizeWindowsProductNameUsesBuildForWindows11(t *testing.T) {
	if value := normalizeWindowsProductName("Windows 10 Pro", "26200"); value != "Windows 11 Pro" {
		t.Fatalf("normalizeWindowsProductName() = %q, want Windows 11 Pro", value)
	}
	if value := normalizeWindowsProductName("Windows 10 Pro", "19045"); value != "Windows 10 Pro" {
		t.Fatalf("normalizeWindowsProductName() changed a Windows 10 build to %q", value)
	}
}
