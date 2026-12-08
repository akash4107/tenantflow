variable "region" {
  default = "ap-south-1"
}
variable "name" {
  default = "tenantflow"
}
variable "github_repo" {
  description = "owner/repo allowed to deploy via OIDC"
}
variable "certificate_arn" {
  default = ""
  description = "ACM cert for HTTPS; empty = HTTP only (dev)"
}
variable "image_tag" {
  default = "latest"
}
variable "stripe_secret_key" {
  default = "sk_test_placeholder"
  sensitive = true
}
variable "stripe_webhook_secret" {
  default = "whsec_placeholder"
  sensitive = true
}
variable "api_cpu" {
  default = 1024
}
variable "api_memory" {
  default = 2048
}
