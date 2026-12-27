package com.monitorplatform.core.monitoring;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Component
@ConfigurationProperties(prefix = "app.monitor-worker")
public class MonitorWorkerProperties {
    private boolean enabled; private int threads = 4; private int queueCapacity = 100;
    private int claimLimit = 20; private String workerId = "worker";
    public boolean isEnabled() { return enabled; } public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public int getThreads() { return threads; } public void setThreads(int threads) { this.threads = threads; }
    public int getQueueCapacity() { return queueCapacity; } public void setQueueCapacity(int value) { queueCapacity = value; }
    public int getClaimLimit() { return claimLimit; } public void setClaimLimit(int value) { claimLimit = value; }
    public String getWorkerId() { return workerId; } public void setWorkerId(String value) { workerId = value; }
}
