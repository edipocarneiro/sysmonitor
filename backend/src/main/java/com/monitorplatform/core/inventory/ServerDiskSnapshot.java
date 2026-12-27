package com.monitorplatform.core.inventory;

public record ServerDiskSnapshot(String mountPoint, String filesystem,
        long totalBytes, long availableBytes, Long totalInodes, Long freeInodes) {}
