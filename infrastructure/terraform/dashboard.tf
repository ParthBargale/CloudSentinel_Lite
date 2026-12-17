resource "aws_s3_bucket" "dashboard" {
  bucket        = "${var.project}-dashboard-${data.aws_caller_identity.me.account_id}"
  force_destroy = true
}
resource "aws_s3_bucket_website_configuration" "dashboard" {
  bucket = aws_s3_bucket.dashboard.id
  index_document { suffix = "index.html" }
  error_document { key = "index.html" }
}
resource "aws_s3_bucket_public_access_block" "dashboard" {
  bucket                  = aws_s3_bucket.dashboard.id
  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = false
  restrict_public_buckets = false
}
resource "aws_s3_bucket_policy" "dashboard" {
  bucket     = aws_s3_bucket.dashboard.id
  depends_on = [aws_s3_bucket_public_access_block.dashboard]
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = "*"
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.dashboard.arn}/*"
    }]
  })
}

resource "aws_lambda_function" "dashboard_api" {
  function_name    = "${var.project}-dashboard-api"
  role             = aws_iam_role.dashboard.arn
  runtime          = "python3.12"
  handler          = "dashboard_api.handler"
  timeout          = 10
  filename         = data.archive_file.lambdas.output_path
  source_code_hash = data.archive_file.lambdas.output_base64sha256
  environment { variables = { INCIDENT_TABLE = aws_dynamodb_table.incidents.name } }
}
resource "aws_lambda_function_url" "dashboard_api" {
  function_name      = aws_lambda_function.dashboard_api.function_name
  authorization_type = "NONE" # read-only, no secrets in the response
  cors {
    allow_origins = ["http://${aws_s3_bucket_website_configuration.dashboard.website_endpoint}"]
    allow_methods = ["GET"]
    max_age       = 300
  }
}
resource "aws_lambda_permission" "url" {
  statement_id           = "FunctionURLAllowPublicAccess"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.dashboard_api.function_name
  principal              = "*"
  function_url_auth_type = "NONE"
}
resource "aws_lambda_permission" "url_invoke" {
  statement_id             = "FunctionURLInvokeAllowPublicAccess"
  action                   = "lambda:InvokeFunction"
  function_name            = aws_lambda_function.dashboard_api.function_name
  principal                = "*"
  invoked_via_function_url = true
}

# The dashboard reads its API address at runtime, so the build is reusable.
resource "aws_s3_object" "config" {
  bucket       = aws_s3_bucket.dashboard.id
  key          = "config.json"
  content_type = "application/json"
  content      = jsonencode({ apiUrl = aws_lambda_function_url.dashboard_api.function_url })
}
