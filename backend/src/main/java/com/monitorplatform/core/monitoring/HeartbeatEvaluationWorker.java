package com.monitorplatform.core.monitoring;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class HeartbeatEvaluationWorker {
    private final MonitorWorkerProperties properties;private final HeartbeatService heartbeats;
    public HeartbeatEvaluationWorker(MonitorWorkerProperties properties,HeartbeatService heartbeats){this.properties=properties;this.heartbeats=heartbeats;}
    @Scheduled(fixedDelayString="${app.heartbeat-worker.poll-delay:30s}")
    public void evaluate(){if(properties.isEnabled())heartbeats.evaluateDue();}
}
