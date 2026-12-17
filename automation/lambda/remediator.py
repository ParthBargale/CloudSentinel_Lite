"""SQS -> policy check -> repair (SSM restart, ASG replace) -> verify -> report."""
import json
import os
import time

import boto3

from common import (decide, enqueue, find_instance, get_incident, log_event, notify, now, probe, resolve)

MAX_RESTARTS = int(os.environ.get("MAX_RESTARTS", "2"))
ALLOW_REPLACE = os.environ.get("ALLOW_AUTO_REPLACE", "true") == "true"
VERIFY_TIMEOUT = int(os.environ.get("VERIFY_TIMEOUT", "600"))
RESTART_CMD = "systemctl restart app"


def handler(event, context):
    for record in event["Records"]:
        process(json.loads(record["body"]))


def process(msg: dict):
    inc = get_incident(msg["incident_id"])
    if not inc or inc["status"] in ("resolved", "escalated"):
        return
    if msg.get("phase") == "verify":
        return verify(inc)
    return repair(inc)


def escalate(inc: dict, reason: str):
    log_event(inc["incident_id"], "escalated", reason, status="escalated")
    notify(f"[CloudSentinel] ESCALATION: incident {inc['incident_id']}",
           f"Automatic repair stopped. {reason}\nOpen the dashboard and review the timeline.")


def repair(inc: dict):
    iid = inc["incident_id"]
    inst = find_instance()
    if not inst:
        log_event(iid, "waiting", "No instance in service; Auto Scaling is launching a replacement", status="repairing")
        return enqueue({"incident_id": iid, "phase": "verify"}, delay=30)

    policy = decide(int(inc["attempts"]), MAX_RESTARTS, ALLOW_REPLACE, bool(inc.get("replaced")))
    log_event(iid, "decision", f"{policy['action']}: {policy['reason']}", status="repairing")

    if policy["action"] == "escalate":
        return escalate(inc, policy["reason"])

    if policy["action"] == "replace":
        boto3.client("autoscaling").terminate_instance_in_auto_scaling_group(
            InstanceId=inst["id"], ShouldDecrementDesiredCapacity=False)
        log_event(iid, "repair", f"Terminated {inst['id']}; Auto Scaling group launches a replacement", replaced=True)
        return enqueue({"incident_id": iid, "phase": "verify"}, delay=60)

    # restart through Systems Manager Run Command
    ok, out = run_command(inst["id"], RESTART_CMD)
    log_event(iid, "repair", f"SSM Run Command '{RESTART_CMD}' on {inst['id']}: {out}")
    for _ in range(8):
        time.sleep(5)
        healthy, latency = probe(inst["ip"])
        if healthy:
            secs = resolve(inc, f"Health check passed after restart ({latency} ms)")
            return notify(f"[CloudSentinel] Incident {iid} resolved",
                          f"Service recovered automatically in {secs} seconds.")
    log_event(iid, "verified", "Health check still failing after restart", attempts=int(inc["attempts"]) + 1)
    enqueue({"incident_id": iid, "phase": "repair"}, delay=10)


def run_command(instance_id: str, command: str):
    ssm = boto3.client("ssm")
    try:
        cmd_id = ssm.send_command(InstanceIds=[instance_id], DocumentName="AWS-RunShellScript",
                                  Parameters={"commands": [command]}, TimeoutSeconds=60)["Command"]["CommandId"]
        for _ in range(10):
            time.sleep(3)
            r = ssm.get_command_invocation(CommandId=cmd_id, InstanceId=instance_id)
            if r["Status"] in ("Success", "Failed", "TimedOut", "Cancelled"):
                return r["Status"] == "Success", r["Status"]
        return False, "Timeout"
    except Exception as exc:  # instance not yet registered with SSM, etc.
        return False, f"error {type(exc).__name__}"


def verify(inc: dict):
    iid = inc["incident_id"]
    inst = find_instance()
    healthy, latency = probe(inst["ip"]) if inst else (False, None)
    if healthy:
        secs = resolve(inc, f"Replacement instance {inst['id']} is healthy ({latency} ms)")
        return notify(f"[CloudSentinel] Incident {iid} resolved", f"Recovered in {secs} seconds after instance replacement.")
    if now() - int(inc["created_at"]) > VERIFY_TIMEOUT:
        return escalate(inc, "Service did not recover within the verification window")
    log_event(iid, "verifying", "Waiting for the instance to pass the health check")
    enqueue({"incident_id": iid, "phase": "verify"}, delay=30)
