#!/usr/bin/env bash
# Failure injection for the recovery-time table. Usage: scripts/inject-failure.sh <fail|stop|crash|terminate> [asg-name]
set -euo pipefail
MODE=${1:?usage: inject-failure.sh <fail|stop|crash|terminate> [asg-name]}
ASG=${2:-cloudsentinel-lite-asg}

IID=$(aws ec2 describe-instances --filters "Name=tag:aws:autoscaling:groupName,Values=$ASG" "Name=instance-state-name,Values=running" \
      --query 'Reservations[0].Instances[0].InstanceId' --output text)
IP=$(aws ec2 describe-instances --instance-ids "$IID" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
echo "Target: $IID ($IP) at $(date -u +%H:%M:%S)Z"

case "$MODE" in
  fail)      curl -fsS -X POST "http://$IP/api/chaos/fail" ;;   # health returns 503
  crash)     curl -fsS -X POST "http://$IP/api/chaos/crash" ;;  # JVM dies
  stop)      aws ssm send-command --instance-ids "$IID" --document-name AWS-RunShellScript --parameters 'commands=["systemctl stop app"]' >/dev/null ;;
  terminate) aws ec2 terminate-instances --instance-ids "$IID" >/dev/null ;;
  *) echo "unknown mode $MODE"; exit 1 ;;
esac
echo "Failure injected. Watch the dashboard and note detection and repair times."
