# CloudSentinel Lite

A self-healing AWS + DevOps platform that fits inside the AWS Free Tier credits. A canary probes a Spring Boot app, CloudWatch raises an alarm, and a serverless engine investigates, repairs (restart, then replace), verifies, and reports. An animated React dashboard shows each incident and its recovery time.

```mermaid
flowchart LR
  GH[GitHub Actions<br/>build, test, Trivy, Checkov] --> ECR[(ECR)]
  ECR --> EC2[EC2 + Auto Scaling<br/>min 1 / max 1]
  EC2 --- CW[CloudWatch]
  Canary[Canary Lambda<br/>every minute] -->|AppHealthy metric| CW
  CW -->|alarm| EB[EventBridge] --> Inv[Investigator Lambda]
  Inv --> DDB[(DynamoDB incidents)]
  Inv --> SQS[SQS] --> Rem[Remediator Lambda]
  Rem -->|SSM restart / ASG replace| EC2
  Rem --> DDB
  Rem --> SNS[SNS email]
  S3[S3 React dashboard] --> API[Dashboard API Lambda] --> DDB
```

## Repository layout

| Path | What it holds |
|---|---|
| `backend/springboot-api` | Spring Boot 3 / Java 21 app with `/health` and guarded chaos endpoints |
| `automation/lambda` | `probe`, `investigator`, `remediator`, `dashboard_api`, shared `common` (policy engine) |
| `frontend/react-dashboard` | Vite + React dashboard (live heartbeat trace, animated timeline) |
| `infrastructure/terraform` | VPC, EC2 + ASG, IAM, ECR, SQS, SNS, DynamoDB, alarms, S3, Budgets, GitHub OIDC |
| `infrastructure/ansible` | Docker and app configuration over SSM (port 22 stays closed) |
| `.github/workflows` | `ci.yml` (tests, Checkov, Trivy) and `deploy.yml` (OIDC, ECR, S3) |
| `monitoring/grafana` | Local Grafana with CloudWatch as data source |
| `scripts` | Failure injection |
| `tests` | Pytest for the policy engine and stats |

## Try the dashboard now (no AWS needed)

```bash
make demo        # http://localhost:5173, press "Break the app"
```

Without a `config.json` the dashboard runs in demo mode with a simulated engine.

## Deploy

1. **Budget first.** Enable MFA on the root user, then deploy. Budgets alerts at $5 and $20 are created by Terraform.
2. **State bucket:** `cd infrastructure/terraform/bootstrap && terraform init && terraform apply`
3. **Configure:** copy `backend.hcl.example` to `backend.hcl` and `terraform.tfvars.example` to `terraform.tfvars` in `infrastructure/terraform`, fill in the bucket, your email and GitHub repo.
4. **Create:** `make up`. Confirm the SNS subscription email.
5. **Ship the app:** in GitHub, set repository variables `AWS_DEPLOY_ROLE_ARN`, `ECR_REPOSITORY`, `ASG_NAME`, `DASHBOARD_BUCKET` (all from `terraform output`), then run the **deploy** workflow. It builds and pushes the image, restarts the app, and uploads the dashboard.
6. Open `dashboard_url`. It reads `config.json` (written by Terraform) and switches to live mode.
7. **Destroy at the end of every session:** `make down`.

## Self-healing policy

`restart` up to `max_restarts` times, then `replace` the instance once through Auto Scaling, then `escalate` by SNS. Set `allow_auto_replace = false` to require manual approval for the destructive step. Every action is written to the incident timeline in DynamoDB, and the SQS queue has a dead-letter queue.

## Recovery-time evidence

Run `scripts/inject-failure.sh <fail|stop|crash|terminate>` and fill in the table with screenshots.

| Failure | Detected after | Repaired after | Total recovery | Action | Screenshot |
|---|---|---|---|---|---|
| `fail` (health returns 503) | | | | restart | |
| `stop` (service stopped) | | | | restart | |
| `crash` (JVM killed) | | | | restart | |
| `terminate` (instance gone) | | | | ASG replace | |

## Notes and known limits

- The canary Lambda probes the instance's public IP on port 80, so `allowed_cidr` must allow the internet. Tighten it only if you move the probe elsewhere.
- Chaos endpoints are enabled on the instance for demos (`CHAOS_ENABLED=true` in the unit file). Set `CHAOS_TOKEN` or remove the flag outside a lab.
- The dashboard API Function URL is public and read-only. Add auth before putting real data behind it.
- Terraform targets AWS provider 6.x. Run `terraform validate` and `terraform plan` before the first apply, and check prices in the AWS Pricing Calculator.
