import { useEffect, useRef, useState } from "react";
import Monitor from "./Monitor.jsx";
import Charts from "./Charts.jsx";
import FailurePicker from "./FailurePicker.jsx";
import IncidentDetail from "./IncidentDetail.jsx";
import { summarize, useIncidents } from "./data.js";

const HEADLINE = { healthy: "Healthy", repairing: "Repairing", down: "Down" };
const SUBLINE = {
  healthy: "The app is answering its health check every minute.",
  repairing: "The self-healing engine is restarting or replacing the instance.",
  down: "The health check is failing. The engine has been alerted.",
};
const STEP_LABEL = {
  failure: "Failure", detected: "Detected", investigated: "Investigated", queued: "Queued", decision: "Policy decision",
  repair: "Repair", verified: "Verification", verifying: "Verification", waiting: "Waiting", resolved: "Resolved", escalated: "Escalated",
};

const fmtDur = (s) => (s == null ? "–" : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);
const ago = (ts) => {
  const d = Math.max(0, Math.floor(Date.now() / 1000) - Number(ts));
  return d < 60 ? "just now" : d < 3600 ? `${Math.floor(d / 60)} min ago` : d < 86400 ? `${Math.floor(d / 3600)} h ago` : `${Math.floor(d / 86400)} d ago`;
};

function useCountUp(value, ms = 900) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (value == null || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(value); return; }
    const start = performance.now(), a = from.current;
    let raf;
    const step = (t) => {
      const p = Math.min(1, (t - start) / ms), e = 1 - (1 - p) ** 3;
      setShown(Math.round(a + (value - a) * e));
      if (p < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

function Figure({ label, value, suffix = "" }) {
  const n = useCountUp(value);
  return (
    <div className="figure">
      <div>
        <div className="figure-label">{label}</div>
        <div className="figure-value">{value == null ? "—" : `${n}${suffix}`}</div>
      </div>
      <span className="figure-trend" aria-hidden="true">↗</span>
    </div>
  );
}

function Timeline({ incident }) {
  return (
    <ol className="timeline" key={incident.incident_id}>
      {incident.timeline.map((e, i) => (
        <li key={i} className={`step step-${e.event}`} style={{ "--i": i }}>
          <span className="step-dot" />
          <div>
            <div className="step-title">
              {STEP_LABEL[e.event] || e.event}
              <span className="step-time">+{Math.max(0, Number(e.ts) - Number(incident.created_at))}s</span>
            </div>
            <div className="step-detail">{e.detail}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function App() {
  const { mode, incidents, state, inject, error, decideIncident } = useIncidents();
  const [picked, setPicked] = useState(null);
  const [routeId, setRouteId] = useState(() => window.location.hash.match(/^#\/incident\/(.+)$/)?.[1] || null);
  const [filter, setFilter] = useState("all");
  const [, force] = useState(0);
  useEffect(() => { const id = setInterval(() => force((n) => n + 1), 15000); return () => clearInterval(id); }, []);
  useEffect(() => {
    const syncRoute = () => setRouteId(window.location.hash.match(/^#\/incident\/(.+)$/)?.[1] || null);
    window.addEventListener("hashchange", syncRoute);
    return () => window.removeEventListener("hashchange", syncRoute);
  }, []);

  const stats = summarize(incidents);
  const detailIncident = incidents.find((i) => i.incident_id === routeId);
  const selected = incidents.find((i) => i.incident_id === picked) || incidents[0];
  const activeCount = incidents.filter((i) => i.status !== "resolved").length;
  const filteredIncidents = incidents.filter((i) => {
    if (filter === "active") return i.status !== "resolved";
    if (filter === "resolved") return i.status === "resolved";
    return true;
  });
  const incidentLabel = selected?.status === "resolved" ? "Resolved incident" : "Active incident";

  return (
    <main className={`app is-${state}`}>
      <header className="top">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M12 2.5 20 6v5c0 5.1-3.3 8.8-8 10.5C7.3 19.8 4 16.1 4 11V6l8-3.5Z"/><path d="m8.5 12 2.2 2.2 4.8-5"/></svg>
          </span>
          <span>
            <strong>CloudSentinel</strong>
            <small>Operations Console</small>
          </span>
        </div>
        <div className="top-actions">
          <div className="mode" title={mode === "live" ? "Reading your AWS account" : "Simulated data. Deploy the stack to go live."} aria-live="polite">
            <span className="mode-dot" />
            {mode === "live" ? "Live" : mode === "demo" ? "Demo mode" : "Loading"}
          </div>
        </div>
      </header>

      {routeId && detailIncident && (
        <IncidentDetail
          incident={detailIncident}
          mode={mode}
          onBack={() => { window.location.hash = "/"; }}
          onDecision={decideIncident}
        />
      )}
      {routeId && !detailIncident && (
        <section className="detail-page">
          <button className="text-button" onClick={() => { window.location.hash = "/"; }}>← Dashboard</button>
          <p className="empty" role="status">{mode === "loading" ? "Loading incident…" : "This incident is not available in the current data set."}</p>
        </section>
      )}
      {!routeId && <>
      <section className="monitor" aria-live="polite">
        <div className="monitor-copy">
          <div className="eyebrow"><span className="status-orbit" /> System status</div>
          <h1 key={state} className="state">{HEADLINE[state]}</h1>
          <p className="state-description">{SUBLINE[state]}</p>
          {mode === "demo" && (
            <div className="monitor-actions">
              <FailurePicker onRun={inject} disabled={state !== "healthy"} />
              <span className="latency"><span /> Health check active</span>
            </div>
          )}
          {error && <p className="error">{error}. Check that the stack is deployed and the Function URL is reachable.</p>}
        </div>
        <div className="trace-wrap">
          <div className="trace-label"><span>Application heartbeat</span><span>Last 60 seconds</span></div>
          <Monitor state={state} />
        </div>
      </section>

      <section className="figures">
        <Figure label="Incidents handled" value={stats.total} />
        <Figure label="Healed automatically" value={stats.resolved} />
        <Figure label="Average recovery" value={stats.mttr} suffix="s" />
        <Figure label="Escalated to a human" value={stats.escalated} />
      </section>

      <Charts incidents={incidents} />

      <section className="split">
        <div className="list">
          <div className="section-heading">
            <div>
              <span className="section-kicker">Operations</span>
              <h2>Incidents <span className="count">{incidents.length}</span></h2>
            </div>
            <span className="active-count">{activeCount} active</span>
          </div>
          <div className="filters" aria-label="Filter incidents">
            {["all", "active", "resolved"].map((name) => (
              <button key={name} className={filter === name ? "filter on" : "filter"} onClick={() => setFilter(name)}>
                {name[0].toUpperCase() + name.slice(1)}
              </button>
            ))}
          </div>
          {filteredIncidents.length === 0 && <p className="empty">No incidents match this view.</p>}
          <div className="incident-list">
            {filteredIncidents.map((i) => (
              <button key={i.incident_id} className={`row ${selected?.incident_id === i.incident_id ? "on" : ""}`} onClick={() => {
                setPicked(i.incident_id);
                window.location.hash = `/incident/${encodeURIComponent(i.incident_id)}`;
              }}>
                <span className={`dot dot-${i.status}`} />
                <span className="row-main">
                  <span className="row-id">INC-{i.incident_id.slice(0, 6).toUpperCase()}</span>
                  <span className="row-sub">{ago(i.created_at)}</span>
                </span>
                <span className={`pill pill-${i.status}`}>{i.status === "resolved" ? fmtDur(i.recovery_seconds) : i.status}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="detail">
          <div className="detail-heading">
            <div>
              <span className="section-kicker">{selected ? incidentLabel : "Timeline"}</span>
              <h2>{selected ? `INC-${selected.incident_id.slice(0, 6).toUpperCase()}` : "Incident timeline"}</h2>
            </div>
            {selected && <span className={`pill pill-${selected.status}`}>{selected.status}</span>}
          </div>
          {selected ? <Timeline incident={selected} /> : <p className="empty">Select an incident to see every step the engine took.</p>}
        </div>
      </section>
      </>}
    </main>
  );
}
