package com.cloudsentinel.app;

import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.stereotype.Component;

/** Holds the "degraded" flag toggled by the failure-injection endpoints. */
@Component
public class ChaosState {
    private final AtomicBoolean failing = new AtomicBoolean(false);

    public boolean isFailing() { return failing.get(); }
    public void setFailing(boolean value) { failing.set(value); }
}
