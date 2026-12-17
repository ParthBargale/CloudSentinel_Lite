variable "region" {
  type    = string
  default = "ap-south-1"
}
variable "project" {
  type    = string
  default = "cloudsentinel-lite"
}
variable "alert_email" {
  type        = string
  description = "Receives SNS incident emails and Budgets alerts"
}
variable "instance_type" {
  type        = string
  default     = "t3.micro" # use a type your plan allows
  description = "EC2 type for the app instance"
}
variable "image_tag" {
  type    = string
  default = "latest"
}
variable "allowed_cidr" {
  type        = string
  default     = "0.0.0.0/0"
  description = "Who may reach the app on port 80 (the canary Lambda needs public access)"
}
variable "max_restarts" {
  type    = number
  default = 2
}
variable "allow_auto_replace" {
  type        = bool
  default     = true
  description = "false = replacing the instance needs manual approval (incident is escalated instead)"
}
variable "github_repo" {
  type        = string
  default     = ""
  description = "owner/repo allowed to deploy through GitHub OIDC. Empty disables the role."
}
variable "create_github_oidc_provider" {
  type    = bool
  default = true
}
variable "budget_alerts_usd" {
  type    = list(number)
  default = [5, 20]
}
