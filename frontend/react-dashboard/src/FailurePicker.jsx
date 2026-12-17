import { useState } from "react";

const FAILURE_TYPES = [
  ["service-stopped", "Service stopped"],
  ["jvm-crash", "JVM crash"],
  ["health-503", "Health returns 503"],
  ["instance-terminated", "Instance terminated"],
];

export default function FailurePicker({ disabled, onRun }) {
  const [failure, setFailure] = useState(FAILURE_TYPES[0][0]);

  return (
    <div className="failure-picker">
      <label className="sr-only" htmlFor="failure-type">Choose a demo failure</label>
      <select id="failure-type" value={failure} onChange={(event) => setFailure(event.target.value)} disabled={disabled}>
        {FAILURE_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <button className="btn" onClick={() => onRun(failure)} disabled={disabled}>
        <span aria-hidden="true">⚡</span>
        {disabled ? "Healing in progress" : "Simulate failure"}
      </button>
    </div>
  );
}
