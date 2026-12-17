// Data layer: talks to the dashboard Lambda in live mode, simulates the engine in demo mode.
import { useCallback, useEffect, useRef, useState } from "react";

const now = () => Math.floor(Date.now() / 1000);

async function loadConfig() {
  try {
    const r = await fetch("./config.json", { cache: "no-store" });
    if (!r.ok) return null;
    const config = await r.json();
    return config.apiUrl ? { apiUrl: config.apiUrl, approvalUrl: config.approvalUrl || null } : null;
  } catch {
    return null;
  }
}

function seedIncidents() {
  const t = now();
  const mk = (id, ago, secs, steps, status = "resolved") => ({
    incident_id: id, status, alarm: "cloudsentinel-lite-app-down", created_at: t - ago, recovery_seconds: secs,
    timeline: steps.map(([off, event, detail]) => ({ ts: t - ago + off, event, detail })),
  });
  return [
    mk("a41f09c2d7e1", 5400, 47, [
      [0, "detected", "Alarm cloudsentinel-lite-app-down entered ALARM state"],
      [4, "investigated", "Instance i-0b3c91 running, 15 log lines collected"],
      [9, "decision", "restart: restart attempt 1 of 2"],
      [18, "repair", "SSM Run Command 'systemctl restart app': Success"],
      [47, "resolved", "Health check passed after restart (38 ms)"],
    ]),
    mk("7be2d0183c55", 86400, 163, [
      [0, "detected", "Alarm cloudsentinel-lite-app-down entered ALARM state"],
      [5, "investigated", "Instance i-07a2de running, 12 log lines collected"],
      [11, "decision", "replace: restarts exhausted, replacing instance via Auto Scaling"],
      [20, "repair", "Terminated i-07a2de; Auto Scaling group launches a replacement"],
      [163, "resolved", "Replacement instance i-0e51ab is healthy (61 ms)"],
    ]),
  ];
}

const FLOWS = {
  "service-stopped": {
    alarm: "cloudsentinel-service-stopped",
    failure: "Application service stopped responding",
    action: "Restarted the application service",
    steps: [
      [2, "detected", "Service process stopped responding", "detected"],
      [5, "investigated", "Instance i-0demo01 is healthy; application process is stopped", "detected"],
      [7, "decision", "restart: restart the stopped service", "repairing"],
      [10, "repair", "systemctl restart app completed successfully", "repairing"],
      [15, "resolved", "Health check passed after service restart (41 ms)", "resolved"],
    ],
  },
  "jvm-crash": {
    alarm: "cloudsentinel-jvm-crash",
    failure: "JVM process exited unexpectedly",
    action: "Restarted the JVM, then replaced the instance",
    steps: [
      [2, "detected", "JVM process exited unexpectedly", "detected"],
      [5, "investigated", "Crash detected; collecting JVM diagnostics", "detected"],
      [8, "decision", "restart: first recovery attempt for the JVM", "repairing"],
      [12, "repair", "JVM restart did not restore the health check", "repairing"],
      [17, "decision", "replace: restart failed, replacing the instance", "repairing"],
      [22, "repair", "Replacement instance launched by the Auto Scaling group", "repairing"],
      [30, "resolved", "Replacement instance passed the health check", "resolved"],
    ],
  },
  "health-503": {
    alarm: "cloudsentinel-health-check-failed",
    failure: "Health endpoint returned HTTP 503",
    action: "Replaced the unhealthy instance",
    steps: [
      [2, "detected", "Health endpoint returned HTTP 503", "detected"],
      [5, "investigated", "Repeated health checks confirmed the instance is unhealthy", "detected"],
      [8, "decision", "replace: health check failure exceeded the recovery threshold", "repairing"],
      [12, "repair", "Unhealthy instance replaced by the Auto Scaling group", "repairing"],
      [22, "resolved", "Replacement instance returned HTTP 200", "resolved"],
    ],
  },
  "instance-terminated": {
    alarm: "cloudsentinel-instance-terminated",
    failure: "The monitored EC2 instance was terminated",
    action: "Replacement is awaiting human approval",
    steps: [
      [2, "detected", "The monitored EC2 instance was terminated", "detected"],
      [5, "investigated", "No healthy replacement is available; manual approval is required", "detected"],
      [8, "decision", "replace: destructive action escalated for human approval", "escalated"],
    ],
  },
};

export function useIncidents() {
  const [mode, setMode] = useState("loading");
  const [apiUrl, setApiUrl] = useState(null);
  const [approvalUrl, setApprovalUrl] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [healthy, setHealthy] = useState(true);
  const [error, setError] = useState(null);
  const timers = useRef([]);

  useEffect(() => {
    loadConfig().then((url) => {
      if (url) { setApiUrl(url.apiUrl); setApprovalUrl(url.approvalUrl); setMode("live"); }
      else { setIncidents(seedIncidents()); setMode("demo"); }
    });
  }, []);

  useEffect(() => {
    if (mode !== "live") return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch(apiUrl, { cache: "no-store" });
        const d = await r.json();
        if (stop) return;
        setIncidents(d.incidents);
        setHealthy(d.healthy !== false);
        setError(null);
      } catch (e) {
        if (!stop) setError("Cannot reach the dashboard API");
      }
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => { stop = true; clearInterval(id); };
  }, [mode, apiUrl]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const inject = useCallback((failureType = "service-stopped") => {
    if (mode !== "demo") return;
    const flow = FLOWS[failureType] || FLOWS["service-stopped"];
    const start = now();
    const id = Math.random().toString(16).slice(2, 14);
    const base = {
      incident_id: id,
      alarm: flow.alarm,
      created_at: start,
      status: "detected",
      action_taken: flow.action,
      pending_approval: false,
      logs: [`${new Date(start * 1000).toISOString()} failure detected: ${failureType}`, "health probe failed; recovery workflow started"],
      health_history: [{ ts: start, status: "503" }],
      timeline: [],
    };
    setHealthy(false);
    setIncidents((list) => [{ ...base, timeline: [{ ts: start, event: "failure", detail: flow.failure }] }, ...list]);
    flow.steps.forEach(([delay, event, detail, status]) => {
      timers.current.push(setTimeout(() => {
        const ts = now();
        setIncidents((list) => list.map((i) => i.incident_id !== id ? i : {
          ...i, status, timeline: [...i.timeline, { ts, event, detail }],
          ...(status === "escalated" ? { pending_approval: true } : {}),
          ...(status === "resolved" ? {
            recovery_seconds: ts - start,
            pending_approval: false,
            health_history: [...i.health_history, { ts, status: "healthy" }],
          } : {}),
        }));
        if (status === "resolved") setHealthy(true);
      }, delay * 1000));
    });
  }, [mode]);

  const decideIncident = useCallback(async (incidentId, decision) => {
    if (mode === "demo") {
      const ts = now();
      if (decision === "reject") {
        setIncidents((list) => list.map((incident) => incident.incident_id !== incidentId ? incident : {
          ...incident,
          pending_approval: false,
          approval_status: "rejected",
          action_taken: "Replacement rejected by operator",
          timeline: [...incident.timeline, { ts, event: "approval", detail: "Operator rejected the replacement action" }],
        }));
        return { message: "Replacement rejected. The incident remains escalated." };
      }

      setIncidents((list) => list.map((incident) => incident.incident_id !== incidentId ? incident : {
        ...incident,
        status: "repairing",
        pending_approval: false,
        approval_status: "approved",
        action_taken: "Replacement approved and started",
        timeline: [...incident.timeline, { ts, event: "approval", detail: "Operator approved replacement; Auto Scaling launch started" }],
      }));
      timers.current.push(setTimeout(() => {
        const resolvedAt = now();
        setIncidents((list) => list.map((incident) => incident.incident_id !== incidentId ? incident : {
          ...incident,
          status: "resolved",
          recovery_seconds: resolvedAt - Number(incident.created_at),
          action_taken: "Replaced the unhealthy instance",
          health_history: [...(incident.health_history || []), { ts: resolvedAt, status: "healthy" }],
          timeline: [...incident.timeline,
            { ts: now(), event: "repair", detail: "Replacement instance launched by Auto Scaling" },
            { ts: resolvedAt, event: "resolved", detail: "Replacement instance passed the health check" }],
        }));
        setHealthy(true);
      }, 5000));
      return { message: "Replacement approved. The instance is being replaced." };
    }

    if (!approvalUrl) return { message: "Approval endpoint is not configured. Set approvalUrl in config.json to enable live approvals." };
    const response = await fetch(approvalUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ incident_id: incidentId, decision }),
    });
    if (!response.ok) throw new Error(`Approval request failed (${response.status}).`);
    return { message: `Replacement ${decision === "approve" ? "approved" : "rejected"} successfully.` };
  }, [mode, approvalUrl]);

  const open = incidents.find((i) => i.status === "detected" || i.status === "repairing");
  const state = open ? (open.status === "repairing" ? "repairing" : "down") : healthy ? "healthy" : "down";
  return { mode, incidents, state, inject, error, open, decideIncident };
}

export function summarize(incidents) {
  const done = incidents.filter((i) => i.status === "resolved" && i.recovery_seconds != null);
  const secs = done.map((i) => Number(i.recovery_seconds));
  return {
    total: incidents.length,
    resolved: done.length,
    escalated: incidents.filter((i) => i.status === "escalated").length,
    mttr: secs.length ? Math.round(secs.reduce((a, b) => a + b, 0) / secs.length) : null,
    fastest: secs.length ? Math.min(...secs) : null,
  };
}
