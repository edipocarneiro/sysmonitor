//go:build !linux && !windows

package agent

import (
	"context"
	"errors"
)

func Collect(context.Context, []string) (Snapshot, error) {
	return Snapshot{}, errors.New("host collection is currently supported only on Linux")
}
