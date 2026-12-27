package com.monitorplatform.core.web;

import com.monitorplatform.core.monitoring.HeartbeatService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/heartbeat")
public class HeartbeatReceiptController {
    private final HeartbeatService heartbeats;

    public HeartbeatReceiptController(HeartbeatService heartbeats) {
        this.heartbeats = heartbeats;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.ACCEPTED)
    HeartbeatService.Receipt receive(
            @RequestHeader("X-Heartbeat-Token") @Size(max = 256) String token,
            @Valid @RequestBody(required = false) PowerObservation observation) {
        if (observation == null) {
            return heartbeats.receive(token);
        }
        return heartbeats.receivePower(token, observation.powerPresent(), observation.volts());
    }

    record PowerObservation(
            @NotNull Boolean powerPresent,
            @NotNull @DecimalMin("0") @DecimalMax("600") @Digits(integer = 3, fraction = 2)
            BigDecimal volts) {}
}
