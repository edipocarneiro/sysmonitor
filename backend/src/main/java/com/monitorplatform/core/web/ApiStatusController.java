package com.monitorplatform.core.web;

import java.time.Instant;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/public")
public class ApiStatusController {

    @GetMapping("/status")
    Map<String, Object> status() {
        return Map.of(
                "service", "monitor-core",
                "status", "UP",
                "timestamp", Instant.now().toString());
    }
}
