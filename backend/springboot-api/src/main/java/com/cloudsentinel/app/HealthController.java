package com.cloudsentinel.app;

import java.lang.management.ManagementFactory;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Endpoint probed by the CloudSentinel canary Lambda. */
@RestController
public class HealthController {
    private final ChaosState chaos;
    private final String version;

    public HealthController(ChaosState chaos, @Value("${cloudsentinel.version}") String version) {
        this.chaos = chaos;
        this.version = version;
    }

    @GetMapping("/health")
    public ResponseEntity<Map<String, Object>> health() {
        boolean down = chaos.isFailing();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", down ? "DOWN" : "UP");
        body.put("version", version);
        body.put("uptimeSeconds", ManagementFactory.getRuntimeMXBean().getUptime() / 1000);
        return ResponseEntity.status(down ? 503 : 200).body(body);
    }

    @GetMapping("/api/info")
    public Map<String, Object> info() {
        return Map.of("service", "cloudsentinel-api", "version", version, "javaVersion", System.getProperty("java.version"));
    }
}
