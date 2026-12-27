//go:build linux

package agent

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestAverageCPUUsageCoversAlternatingLoad(t *testing.T) {
	samples := [][2]uint64{{0, 0}, {0, 100}, {100, 200}, {100, 300}, {200, 400}}
	next := 0
	read := func() (uint64, uint64, error) {
		value := samples[next]
		next++
		return value[0], value[1], nil
	}
	usage, err := averageCPUUsage(context.Background(), read, 4, 0)
	if err != nil || usage != 50 {
		t.Fatalf("averageCPUUsage() = %v, %v; want 50%%", usage, err)
	}
}

func TestAverageCPUUsageRejectsInvalidCounters(t *testing.T) {
	samples := [][2]uint64{{50, 100}, {51, 100}}
	next := 0
	read := func() (uint64, uint64, error) {
		value := samples[next]
		next++
		return value[0], value[1], nil
	}
	if _, err := averageCPUUsage(context.Background(), read, 1, 0); err == nil {
		t.Fatal("averageCPUUsage() accepted unchanged total ticks")
	}
}

func TestAverageCPUUsageStopsWhenCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	read := func() (uint64, uint64, error) {
		cancel()
		return 0, 100, nil
	}
	if _, err := averageCPUUsage(ctx, read, 1, time.Hour); !errors.Is(err, context.Canceled) {
		t.Fatalf("averageCPUUsage() error = %v; want cancellation", err)
	}
}
