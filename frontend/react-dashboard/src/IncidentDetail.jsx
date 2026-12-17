import { useState } from "react";

const STEP_LABEL = {
  failure: "Failure", detected: "Detected", investigated: "Investigated", queued: "Queued", decision: "Policy decision",
  repair: "Repair", verified: "Verification", verifying: "Verification", waiting: "Waiting", resolved: "Resolved", escalated: "Escalated",
  approval: "Approval",
};

const fmtDur = (seconds) => seconds == null ? "In progress" : seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;

function getLogTail(incident) {
  const logs = incident.logs ?? incident.log_tail ?? incident.logTail;
  if (Array.isArray(logs)) return logs.map((line) => typeof line === "string" ? line : JSON.stringify(line));
  if (typeof logs === "string") return logs.split(/\r?\n/).filter(Boolean);
  return [];
}

function getHealthHistory(incident) {
  const history = incident.health_history ?? incident.healthHistory;
  return Array.isArray(history) ? history : [];
}

function downloadIncident(incident) {
  const blob = new Blob([JSON.stringify(incident, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `incident-${incident.incident_id}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function IncidentDetail({ incident, mode, onBack, onDecision }) {
  const [approvalMessage, setApprovalMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = incident.pending_approval === true || incident.approval_status === "pending";
  const showApproval = pending || incident.status === "escalated" || (incident.status === "repairing" && incident.approval_status === "approved");
  const logs = getLogTail(incident);
  const health = getHealthHistory(incident);
  const actionEvent = incident.timeline?.filter((item) => ["repair", "decision"].includes(item.event)).slice(-1)[0];

  const decide = async (decision) => {
    setBusy(true);
    setApprovalMessage("");
    try {
      const result = await onDecision(incident.incident_id, decision);
      setApprovalMessage(result?.message || (decision === "approve" ? "Replacement approved." : "Replacement rejected."));
    } catch (error) {
      setApprovalMessage(error.message || "Approval request failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="detail-page">
      <div className="detail-toolbar">
        <button className="text-button" onClick={onBack} aria-label="Back to dashboard">← Dashboard</button>
        <button className="btn btn-top export-button" onClick={() => downloadIncident(incident)}>Export JSON</button>
      </div>
      <section className="incident-hero">
        <div>
          <span className="section-kicker">Incident detail · {mode === "demo" ? "Demo" : "Live"}</span>
          <h1>INC-{incident.incident_id.slice(0, 6).toUpperCase()}</h1>
          <p>{incident.alarm || "Service health alarm"}</p>
        </div>
        <span className={`pill pill-${incident.status}`}>{incident.status}</span>
      </section>
      <section className="incident-facts" aria-label="Incident summary">
        <div><span>Status</span><strong>{incident.status}</strong></div>
        <div><span>Duration</span><strong>{fmtDur(incident.recovery_seconds)}</strong></div>
        <div><span>Started</span><strong>{new Date(Number(incident.created_at) * 1000).toLocaleString()}</strong></div>
        <div><span>Action taken</span><strong>{incident.action_taken || incident.action || actionEvent?.detail || "Awaiting decision"}</strong></div>
      </section>
      {showApproval && (
        <section className="approval-panel" aria-labelledby="approval-heading">
          <div><span className="section-kicker">Human approval</span><h2 id="approval-heading">Replacement requires a decision</h2>
            <p>{pending
              ? "A destructive replace action is waiting for approval."
              : incident.approval_status === "approved"
                ? "Replacement was approved and is in progress."
                : "This incident was escalated and can be approved or rejected."}</p>
          </div>
          <div className="approval-actions">
            <button className="btn" disabled={busy} onClick={() => decide("approve")}>Approve replace</button>
            <button className="btn btn-reject" disabled={busy} onClick={() => decide("reject")}>Reject</button>
          </div>
          {approvalMessage && <p className="approval-message" role="status">{approvalMessage}</p>}
        </section>
      )}
      <section className="detail-columns">
        <article className="detail-card">
          <span className="section-kicker">Event history</span><h2>Full timeline</h2>
          {incident.timeline?.length ? (
            <ol className="timeline detail-timeline">
              {incident.timeline.map((event, index) => (
                <li key={`${event.ts}-${index}`} className={`step step-${event.event}`}>
                  <span className="step-dot" />
                  <div><div className="step-title">{STEP_LABEL[event.event] || event.event}<span className="step-time">{new Date(Number(event.ts) * 1000).toLocaleTimeString()}</span></div>
                    <div className="step-detail">{event.detail}</div></div>
                </li>
              ))}
            </ol>
          ) : <p className="empty">No timeline events were included with this incident.</p>}
        </article>
        <div className="detail-side">
          <article className="detail-card">
            <span className="section-kicker">Runtime output</span><h2>Log tail</h2>
            {logs.length ? <pre className="log-tail">{logs.join("\n")}</pre> : <p className="empty">No log tail is available for this incident.</p>}
          </article>
          <article className="detail-card">
            <span className="section-kicker">Service checks</span><h2>Health history</h2>
            {health.length ? <ul className="health-history">{health.map((entry, index) => {
              const time = entry.ts ?? entry.timestamp;
              const status = entry.status ?? entry.healthy ?? "check";
              return <li key={index}><span className={status === "healthy" || status === true || status === 200 ? "health-mark good" : "health-mark"} />{time ? new Date(Number(time) * (Number(time) < 1e12 ? 1000 : 1)).toLocaleTimeString() : "Health check"}<strong>{String(status)}</strong></li>;
            })}</ul> : <p className="empty">No health history is available for this incident.</p>}
          </article>
        </div>
      </section>
    </div>
  );
}
