package com.monitorplatform.core.shared;

import java.security.SecureRandom;
import java.time.Clock;
import java.util.UUID;

public final class UuidV7 {

    private static final SecureRandom RANDOM = new SecureRandom();

    private UuidV7() {
    }

    public static UUID randomUuid() {
        return randomUuid(Clock.systemUTC().millis());
    }

    static UUID randomUuid(long unixMillis) {
        long randomA = RANDOM.nextInt(1 << 12);
        long mostSignificantBits = ((unixMillis & 0xFFFFFFFFFFFFL) << 16)
                | 0x7000L
                | randomA;
        long leastSignificantBits = (RANDOM.nextLong() & 0x3FFFFFFFFFFFFFFFL)
                | 0x8000000000000000L;
        return new UUID(mostSignificantBits, leastSignificantBits);
    }
}
