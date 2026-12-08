output "alb_dns" {
  value = aws_lb.alb.dns_name
}
output "ecr_repo" {
  value = aws_ecr_repository.backend.repository_url
}
output "gh_role_arn" {
  value = aws_iam_role.gh_deploy.arn
}
output "private_subnets" {
  value = join(",", aws_subnet.private[*].id)
}
output "app_security_group" {
  value = aws_security_group.app.id
}
output "audit_queue_url" {
  value = aws_sqs_queue.audit.url
}
