data "archive_file" "lambdas" {
  type        = "zip"
  source_dir  = "${path.module}/../../automation/lambda"
  output_path = "${path.module}/.build/lambdas.zip"
  excludes    = ["__pycache__", "*.pyc"]
}

resource "aws_dynamodb_table" "incidents" {
  name         = "${var.project}-incidents"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "incident_id"
  attribute {
    name = "incident_id"
    type = "S"
  }
  server_side_encryption { enabled = true }
}

resource "aws_sqs_queue" "dlq" {
  name                      = "${var.project}-incidents-dlq"
  message_retention_seconds = 1209600
}
resource "aws_sqs_queue" "incidents" {
  name                       = "${var.project}-incidents"
  visibility_timeout_seconds = 180 # longer than the remediator timeout
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.dlq.arn, maxReceiveCount = 3 })
}

resource "aws_sns_topic" "alerts" { name = "${var.project}-alerts" }
resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

locals {
  healing_env = {
    ASG_NAME           = aws_autoscaling_group.app.name
    INCIDENT_TABLE     = aws_dynamodb_table.incidents.name
    QUEUE_URL          = aws_sqs_queue.incidents.url
    TOPIC_ARN          = aws_sns_topic.alerts.arn
    APP_LOG_GROUP      = aws_cloudwatch_log_group.app.name
    MAX_RESTARTS       = tostring(var.max_restarts)
    ALLOW_AUTO_REPLACE = tostring(var.allow_auto_replace)
  }
  fns = {
    probe        = { handler = "probe.handler", timeout = 20 }
    investigator = { handler = "investigator.handler", timeout = 30 }
    remediator   = { handler = "remediator.handler", timeout = 120 }
  }
}

resource "aws_lambda_function" "healing" {
  for_each         = local.fns
  function_name    = "${var.project}-${each.key}"
  role             = aws_iam_role.healing.arn
  runtime          = "python3.12"
  handler          = each.value.handler
  timeout          = each.value.timeout
  memory_size      = 256
  filename         = data.archive_file.lambdas.output_path
  source_code_hash = data.archive_file.lambdas.output_base64sha256
  environment { variables = local.healing_env }
}

resource "aws_cloudwatch_log_group" "healing" {
  for_each          = local.fns
  name              = "/aws/lambda/${var.project}-${each.key}"
  retention_in_days = 7
}

# 1. Canary probes the app every minute and publishes AppHealthy.
resource "aws_cloudwatch_event_rule" "canary" {
  name                = "${var.project}-canary"
  schedule_expression = "rate(1 minute)"
}
resource "aws_cloudwatch_event_target" "canary" {
  rule = aws_cloudwatch_event_rule.canary.name
  arn  = aws_lambda_function.healing["probe"].arn
}
resource "aws_lambda_permission" "canary" {
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.healing["probe"].function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.canary.arn
}

# 2. Alarm: two bad minutes in a row. Missing data counts as unhealthy.
resource "aws_cloudwatch_metric_alarm" "app_down" {
  alarm_name          = "${var.project}-app-down"
  namespace           = "CloudSentinel"
  metric_name         = "AppHealthy"
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 2
  datapoints_to_alarm = 2
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  treat_missing_data  = "breaching"
  alarm_description   = "Spring Boot app failed its health probe"
}

# 3. Alarm state change -> investigator Lambda.
resource "aws_cloudwatch_event_rule" "alarm" {
  name = "${var.project}-alarm-state"
  event_pattern = jsonencode({
    source        = ["aws.cloudwatch"]
    "detail-type" = ["CloudWatch Alarm State Change"]
    detail        = { alarmName = [aws_cloudwatch_metric_alarm.app_down.alarm_name] }
  })
}
resource "aws_cloudwatch_event_target" "alarm" {
  rule = aws_cloudwatch_event_rule.alarm.name
  arn  = aws_lambda_function.healing["investigator"].arn
}
resource "aws_lambda_permission" "alarm" {
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.healing["investigator"].function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.alarm.arn
}

# 4. SQS -> remediator.
resource "aws_lambda_event_source_mapping" "repair" {
  event_source_arn = aws_sqs_queue.incidents.arn
  function_name    = aws_lambda_function.healing["remediator"].arn
  batch_size       = 1
}
