# Deploy (ap-south-1)
```bash
cd infra
terraform init
terraform apply -var github_repo=OWNER/REPO -target=aws_ecr_repository.backend   # 1) repo first
# build + push first image manually (ECS service needs an image to start):
aws ecr get-login-password | docker login --username AWS --password-stdin $(terraform output -raw ecr_repo | cut -d/ -f1)
docker build -t $(terraform output -raw ecr_repo):latest .. && docker push $(terraform output -raw ecr_repo):latest
terraform apply -var github_repo=OWNER/REPO                                       # 2) everything else
```
Then set GitHub repo **variables**: `AWS_DEPLOY_ROLE_ARN` (gh_role_arn), `PRIVATE_SUBNETS` (private_subnets), `APP_SG` (app_security_group).
First pipeline run executes the migration task (creates `tenantflow_app`, applies schema).
After migration, verify in the task log: `admin role bypasses RLS: true`. If false, the RDS master can't bypass RLS: auth/webhook/worker queries will return zero rows.
Set `STRIPE_*` via `-var` and point the Stripe webhook at `https://<alb>/api/v1/billing/webhook` (needs `certificate_arn` for HTTPS).
