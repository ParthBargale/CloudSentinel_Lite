"""EventBridge -> investigate the alarm, open an incident, queue it for repair."""
import time

import boto3

from common import create_incident, enqueue, find_instance, find_open_incident, log_event, notify
import os


def recent_logs(limit: int = 15):
    try:
        events = boto3.client("logs").filter_log_events(
            logGroupName=os.environ["APP_LOG_GROUP"], startTime=int((time.time() - 600) * 1000), limit=limit)["events"]
        return [e["message"][:300] for e in events]
    except Exception:
        return []


def recent_metric():
    end = time.time()
    stats = boto3.client("cloudwatch").get_metric_statistics(
        Namespace="CloudSentinel", MetricName="AppHealthy", StartTime=end - 900, EndTime=end, Period=60, Statistics=["Minimum"])
    return [int(p["Minimum"]) for p in sorted(stats["Datapoints"], key=lambda p: p["Timestamp"])]


def handler(event, context):
    detail = event.get("detail", {})
    if detail.get("state", {}).get("value") != "ALARM":
        return {"ignored": True}
    alarm = detail.get("alarmName", "unknown")

    existing = find_open_incident(alarm)
    if existing:
        return {"incident_id": existing["incident_id"], "deduplicated": True}

    inst = find_instance()
    info = {"instance": inst, "health_history": recent_metric(), "log_tail": recent_logs()}
    inc = create_incident(alarm, inst["id"] if inst else None, info)
    log_event(inc["incident_id"], "investigated",
              f"Instance {inst['id'] if inst else 'none running'}; {len(info['log_tail'])} log lines collected")
    enqueue({"incident_id": inc["incident_id"], "phase": "repair"})
    log_event(inc["incident_id"], "queued", "Incident queued for the repair engine")
    notify(f"[CloudSentinel] Incident {inc['incident_id']} detected",
           f"Alarm {alarm} fired. Automatic repair is starting.")
    return {"incident_id": inc["incident_id"]}
