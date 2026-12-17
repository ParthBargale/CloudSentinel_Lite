package com.cloudsentinel.app;

import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Failure injection used for the recovery-time demo. Disabled unless CHAOS_ENABLED=true. */
@RestController
@RequestMapping("/api/chaos")
public class ChaosController {
    private static final Logger log = LoggerFactory.getLogger(ChaosController.class);
    private final ChaosState state;
    private final boolean enabled;
    private final String token;

    public ChaosController(ChaosState state, @Value("${cloudsentinel.chaos.enabled}") boolean enabled,
                           @Value("${cloudsentinel.chaos.token}") String token) {
        this.state = state;
        this.enabled = enabled;
        this.token = token;
    }

    private boolean allowed(String header) {
        return enabled && (token.isBlank() || token.equals(header));
    }

    private static ResponseEntity<Map<String, String>> forbidden() {
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "chaos endpoints are disabled"));
    }

    /** The app keeps running but /health returns 503. A restart clears it. */
    @PostMapping("/fail")
    public ResponseEntity<Map<String, String>> fail(@RequestHeader(value = "X-Chaos-Token", required = false) String t) {
        if (!allowed(t)) return forbidden();
        log.warn("CHAOS: health check set to failing");
        state.setFailing(true);
        return ResponseEntity.ok(Map.of("chaos", "failing"));
    }

    @PostMapping("/recover")
    public ResponseEntity<Map<String, String>> recover(@RequestHeader(value = "X-Chaos-Token", required = false) String t) {
        if (!allowed(t)) return forbidden();
        state.setFailing(false);
        return ResponseEntity.ok(Map.of("chaos", "recovered"));
    }

    /** Kills the JVM. systemd restarts the container, which also tests the repair path. */
    @PostMapping("/crash")
    public ResponseEntity<Map<String, String>> crash(@RequestHeader(value = "X-Chaos-Token", required = false) String t) {
        if (!allowed(t)) return forbidden();
        log.error("CHAOS: crashing the JVM in one second");
        new Thread(() -> {
            try { Thread.sleep(1000); } catch (InterruptedException ignored) { }
            Runtime.getRuntime().halt(1);
        }, "chaos-crash").start();
        return ResponseEntity.accepted().body(Map.of("chaos", "crashing"));
    }
}
