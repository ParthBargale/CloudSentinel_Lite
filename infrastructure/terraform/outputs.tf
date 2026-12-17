output "dashboard_url" { value = "http://${aws_s3_bucket_website_configuration.dashboard.website_endpoint}" }
output "dashboard_bucket" { value = aws_s3_bucket.dashboard.id }
output "api_url" { value = aws_lambda_function_url.dashboard_api.function_url }
output "ecr_repository_url" { value = aws_ecr_repository.app.repository_url }
output "asg_name" { value = aws_autoscaling_group.app.name }
output "github_deploy_role_arn" { value = try(aws_iam_role.github[0].arn, null) }
