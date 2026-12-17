"""Read-only API for the React dashboard (Lambda Function URL)."""
import time

import boto3

from common import compute_stats, dumps, table


def current_health():
    end = time.time()
    pts = boto3.client("cloudwatch").get_metric_statistics(
        Namespace="CloudSentinel", MetricName="AppHealthy", StartTime=end - 300, EndTime=end, Period=60, Statistics=["Minimum"])["Datapoints"]
    if not pts:
        return None
    return bool(sorted(pts, key=lambda p: p["Timestamp"])[-1]["Minimum"])


def handler(event, context):
    items = table().scan().get("Items", [])
    items.sort(key=lambda i: int(i["created_at"]), reverse=True)
    for i in items:
        i.pop("details", None)  # keep the payload small; raw details stay in DynamoDB
    body = {"healthy": current_health(), "stats": compute_stats(items), "incidents": items[:50], "generated_at": int(time.time())}
    return {"statusCode": 200, "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"}, "body": dumps(body)}
