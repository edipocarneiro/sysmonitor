package com.monitorplatform.core.operations;

/** Stateless decisions shared by incident processing and the isolated security preview. */
enum SignalDecision {
    OPEN, CONTINUE, RECOVER, NONE;

    static SignalDecision forObservation(boolean open, boolean active) {
        if (active) return open ? CONTINUE : OPEN;
        return open ? RECOVER : NONE;
    }

    static String notification(boolean recovery, int occurrences, int minimum, boolean notifyRecovery) {
        if (recovery) return notifyRecovery ? "RECOVERY" : null;
        return occurrences >= minimum ? "TRIGGER" : null;
    }
}
