"""Canary: probes the app every minute and publishes the AppHealthy metric (1 = healthy)."""
import boto3
from common import find_instance, probe


def handler(event, context):
    inst = find_instance()
    healthy, latency = probe(inst["ip"]) if inst else (False, None)
    data = [{"MetricName": "AppHealthy", "Value": 1.0 if healthy else 0.0, "Unit": "None"}]
    if latency is not None:
        data.append({"MetricName": "ProbeLatency", "Value": latency, "Unit": "Milliseconds"})
    boto3.client("cloudwatch").put_metric_data(Namespace="CloudSentinel", MetricData=data)
    return {"healthy": healthy, "latency_ms": latency, "instance": inst["id"] if inst else None}
