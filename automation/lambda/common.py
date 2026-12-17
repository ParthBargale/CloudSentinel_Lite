"""Shared helpers for the CloudSentinel Lite self-healing engine."""
import json
import os
import time
import urllib.request
import uuid
from decimal import Decimal

import boto3

OPEN_STATUSES = ("detected", "repairing")
APP_PORT = os.environ.get("APP_PORT", "80")
ASG_NAME = os.environ.get("ASG_NAME", "")


def now() -> int:
    return int(time.time())


def _aws(service):
    return boto3.client(service)


def table():
    return boto3.resource("dynamodb").Table(os.environ["INCIDENT_TABLE"])


class JsonEncoder(json.JSONEncoder):
    def default(self, o):
        if isinstance(o, Decimal):
            return int(o) if o % 1 == 0 else float(o)
        return super().default(o)


def dumps(obj) -> str:
    return json.dumps(obj, cls=JsonEncoder)


# ---------- policy engine (pure, unit tested) ----------
def decide(attempts: int, max_restarts: int, allow_replace: bool, replaced: bool = False) -> dict:
    """Pick the next repair action.

    restart (up to max_restarts) -> replace instance (only if allowed, once) -> escalate.
    Destructive actions never run when allow_replace is False.
    """
    if attempts < max_restarts:
        return {"action": "restart", "reason": f"restart attempt {attempts + 1} of {max_restarts}"}
    if allow_replace and not replaced:
        return {"action": "replace", "reason": "restarts exhausted, replacing instance via Auto Scaling"}
    why = "automatic replacement is disabled" if not allow_replace else "replacement already tried"
    return {"action": "escalate", "reason": f"manual approval required: {why}"}


def compute_stats(incidents: list) -> dict:
    resolved = [i for i in incidents if i.get("status") == "resolved" and i.get("recovery_seconds") is not None]
    mttr = round(sum(int(i["recovery_seconds"]) for i in resolved) / len(resolved)) if resolved else None
    return {
        "total": len(incidents),
        "resolved": len(resolved),
        "escalated": sum(1 for i in incidents if i.get("status") == "escalated"),
        "open": sum(1 for i in incidents if i.get("status") in OPEN_STATUSES),
        "mttr_seconds": mttr,
        "fastest_seconds": min((int(i["recovery_seconds"]) for i in resolved), default=None),
    }


# ---------- incidents ----------
def create_incident(alarm: str, instance_id: str, details: dict) -> dict:
    ts = now()
    inc = {
        "incident_id": uuid.uuid4().hex[:12],
        "status": "detected",
        "alarm": alarm,
        "instance_id": instance_id or "none",
        "created_at": ts,
        "updated_at": ts,
        "attempts": 0,
        "replaced": False,
        "details": details,
        "timeline": [{"ts": ts, "event": "detected", "detail": f"Alarm {alarm} entered ALARM state"}],
    }
    table().put_item(Item=inc)
    return inc


def get_incident(incident_id: str):
    return table().get_item(Key={"incident_id": incident_id}).get("Item")


def find_open_incident(alarm: str, max_age: int = 3600):
    items = table().scan().get("Items", [])
    for i in sorted(items, key=lambda x: x["created_at"], reverse=True):
        if i.get("alarm") == alarm and i.get("status") in OPEN_STATUSES and now() - int(i["created_at"]) < max_age:
            return i
    return None


def log_event(incident_id: str, event: str, detail: str, status: str = None, **fields):
    """Append a timeline event and optionally move the incident to a new status."""
    ts = now()
    names, values, sets = {"#t": "timeline", "#u": "updated_at"}, {":e": [{"ts": ts, "event": event, "detail": detail}], ":ts": ts, ":empty": []}, [
        "#t = list_append(if_not_exists(#t, :empty), :e)", "#u = :ts"]
    if status:
        names["#s"], values[":s"] = "status", status
        sets.append("#s = :s")
    for k, v in fields.items():
        names[f"#{k}"], values[f":{k}"] = k, v
        sets.append(f"#{k} = :{k}")
    table().update_item(Key={"incident_id": incident_id}, UpdateExpression="SET " + ", ".join(sets),
                        ExpressionAttributeNames=names, ExpressionAttributeValues=values)


def resolve(incident: dict, detail: str):
    seconds = now() - int(incident["created_at"])
    log_event(incident["incident_id"], "resolved", detail, status="resolved", resolved_at=now(), recovery_seconds=seconds)
    return seconds


def notify(subject: str, message: str):
    _aws("sns").publish(TopicArn=os.environ["TOPIC_ARN"], Subject=subject[:99], Message=message)


def enqueue(body: dict, delay: int = 0):
    _aws("sqs").send_message(QueueUrl=os.environ["QUEUE_URL"], MessageBody=json.dumps(body), DelaySeconds=delay)


# ---------- infrastructure lookups ----------
def find_instance():
    """Return the running instance of the app Auto Scaling group, or None."""
    groups = _aws("autoscaling").describe_auto_scaling_groups(AutoScalingGroupNames=[ASG_NAME])["AutoScalingGroups"]
    ids = [i["InstanceId"] for g in groups for i in g["Instances"] if i["LifecycleState"] == "InService"]
    if not ids:
        return None
    res = _aws("ec2").describe_instances(InstanceIds=ids)["Reservations"]
    for r in res:
        for inst in r["Instances"]:
            if inst["State"]["Name"] == "running":
                return {"id": inst["InstanceId"], "ip": inst.get("PublicIpAddress"),
                        "launched": inst["LaunchTime"].isoformat(), "type": inst["InstanceType"]}
    return None


def probe(ip: str, timeout: float = 3.0):
    """HTTP health probe. Returns (healthy, latency_ms)."""
    if not ip:
        return False, None
    start = time.time()
    try:
        with urllib.request.urlopen(f"http://{ip}:{APP_PORT}/health", timeout=timeout) as r:
            return r.status == 200, int((time.time() - start) * 1000)
    except Exception:
        return False, None
