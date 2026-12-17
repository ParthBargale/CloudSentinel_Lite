const DAY = 24 * 60 * 60;

function RecoveryChart({ incidents }) {
  const completed = incidents
    .filter((incident) => incident.status === "resolved" && incident.recovery_seconds != null && Number.isFinite(Number(incident.recovery_seconds)))
    .slice(0, 8)
    .reverse();

  if (!completed.length) {
    return <p className="chart-empty">Recovery data will appear when an incident is resolved.</p>;
  }

  const average = completed.reduce((sum, item) => sum + Number(item.recovery_seconds), 0) / completed.length;
  const max = Math.max(average, ...completed.map((item) => Number(item.recovery_seconds)), 1);
  const chartHeight = 126;
  const chartWidth = Math.max(280, completed.length * 52);
  const averageY = chartHeight - (average / max) * 102;

  return (
    <div className="chart-scroll">
      <svg className="recovery-chart" viewBox={`0 0 ${chartWidth} 158`} role="img" aria-label={`Recovery time per incident. Average ${Math.round(average)} seconds.`}>
        <line x1="0" x2={chartWidth} y1={averageY} y2={averageY} className="average-line" />
        <text x="4" y={Math.max(11, averageY - 5)} className="average-label">AVG {Math.round(average)}s</text>
        {completed.map((incident, index) => {
          const value = Number(incident.recovery_seconds);
          const barHeight = Math.max(4, (value / max) * 102);
          const x = index * 52 + 14;
          const y = chartHeight - barHeight;
          return (
            <g key={incident.incident_id}>
              <rect className="recovery-bar" x={x} y={y} width="26" height={barHeight} rx="5">
                <title>{`INC-${incident.incident_id.slice(0, 6).toUpperCase()}: ${value}s recovery`}</title>
              </rect>
              <text x={x + 13} y="148" textAnchor="middle" className="chart-label">{incident.incident_id.slice(0, 4)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function UptimeChart({ incidents }) {
  const now = Math.floor(Date.now() / 1000);
  const start = now - DAY;
  const size = DAY / 48;
  const outages = [];
  const buckets = Array.from({ length: 48 }, (_, index) => ({
    start: start + index * size,
    end: start + (index + 1) * size,
    down: false,
  }));

  incidents.forEach((incident) => {
    const incidentStart = Number(incident.created_at);
    if (!Number.isFinite(incidentStart)) return;
    let incidentEnd = now;
    if (incident.status === "resolved") {
      const recovery = Number(incident.recovery_seconds);
      const resolvedEvent = Array.isArray(incident.timeline) ? [...incident.timeline].reverse().find((event) => event.event === "resolved") : null;
      if (incident.recovery_seconds != null && Number.isFinite(recovery)) incidentEnd = incidentStart + recovery;
      else if (resolvedEvent) incidentEnd = Number(resolvedEvent.ts);
      else return;
    }
    const clippedStart = Math.max(start, incidentStart);
    const clippedEnd = Math.min(now, incidentEnd);
    if (clippedEnd > clippedStart) outages.push([clippedStart, clippedEnd]);
  });

  outages.sort((a, b) => a[0] - b[0]);
  let downSeconds = 0;
  let intervalStart = null;
  let intervalEnd = null;
  outages.forEach(([outageStart, outageEnd]) => {
    if (intervalEnd == null || outageStart > intervalEnd) {
      if (intervalStart != null) downSeconds += intervalEnd - intervalStart;
      intervalStart = outageStart;
      intervalEnd = outageEnd;
    } else {
      intervalEnd = Math.max(intervalEnd, outageEnd);
    }
    buckets.forEach((bucket) => {
      if (outageStart < bucket.end && outageEnd > bucket.start) bucket.down = true;
    });
  });
  if (intervalStart != null) downSeconds += intervalEnd - intervalStart;
  const uptime = Math.round(((DAY - downSeconds) / DAY) * 1000) / 10;

  if (!incidents.length) return <p className="chart-empty">Availability data will appear when incident data is received.</p>;

  return (
    <div className="uptime-visual">
      <div className="uptime-value">{uptime}<span>%</span></div>
      <div className="uptime-strip" role="img" aria-label={`Estimated uptime over the last 24 hours: ${uptime} percent`}>
        {buckets.map((bucket, index) => (
          <span key={index} className={bucket.down ? "uptime-segment down" : "uptime-segment"} title={`${new Date(bucket.start * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}: ${bucket.down ? "incident" : "healthy"}`} />
        ))}
      </div>
      <div className="uptime-labels"><span>24 hours ago</span><span>Now</span></div>
    </div>
  );
}

export default function Charts({ incidents }) {
  return (
    <section className="charts" aria-label="Reliability charts">
      <article className="chart-card">
        <div className="chart-heading">
          <div><span className="section-kicker">Recovery</span><h2>Time per incident</h2></div>
          <span className="chart-unit">seconds</span>
        </div>
        <RecoveryChart incidents={incidents} />
      </article>
      <article className="chart-card">
        <div className="chart-heading">
          <div><span className="section-kicker">Availability</span><h2>Last 24 hours</h2></div>
          <span className="chart-unit">estimated</span>
        </div>
        <UptimeChart incidents={incidents} />
      </article>
    </section>
  );
}
