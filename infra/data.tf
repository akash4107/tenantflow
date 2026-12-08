resource "random_password" "master" {
  length = 32
  special = false
}
resource "random_password" "app" {
  length = 32
  special = false
}
resource "random_password" "jwt" {
  length = 48
  special = false
}

resource "aws_db_subnet_group" "db" {
  name = "${var.name}-db"
  subnet_ids = aws_subnet.db[*].id
}
resource "aws_db_instance" "pg" {
  identifier              = "${var.name}-pg"
  engine                  = "postgres"
  engine_version          = "16"
  instance_class          = "db.t4g.medium"
  allocated_storage       = 50
  storage_type            = "gp3" # gp3 baseline = 3,000 IOPS at this size
  storage_encrypted       = true
  multi_az                = true
  db_name                 = "tenantflow"
  username                = "tfmaster"
  password                = random_password.master.result
  db_subnet_group_name    = aws_db_subnet_group.db.name
  vpc_security_group_ids  = [aws_security_group.db.id]
  publicly_accessible     = false
  backup_retention_period = 7
  deletion_protection     = true
  skip_final_snapshot     = false
  final_snapshot_identifier = "${var.name}-final"
  performance_insights_enabled = false
}

resource "aws_elasticache_subnet_group" "redis" {
  name = "${var.name}-redis"
  subnet_ids = aws_subnet.db[*].id
}
resource "aws_elasticache_replication_group" "redis" {
  replication_group_id       = "${var.name}-redis"
  description                = "rate limiter + refresh token families"
  engine                     = "redis"
  engine_version             = "7.1"
  node_type                  = "cache.t4g.micro"
  num_cache_clusters         = 1
  subnet_group_name          = aws_elasticache_subnet_group.redis.name
  security_group_ids         = [aws_security_group.redis.id]
  at_rest_encryption_enabled = true
}

resource "aws_sqs_queue" "audit_dlq" {
  name = "${var.name}-audit-dlq.fifo"
  fifo_queue = true
  message_retention_seconds = 1209600
}
resource "aws_sqs_queue" "audit" {
  name                        = "${var.name}-audit.fifo"
  fifo_queue                  = true
  visibility_timeout_seconds  = 60
  receive_wait_time_seconds   = 20
  sqs_managed_sse_enabled     = true
  redrive_policy = jsonencode({ deadLetterTargetArn = aws_sqs_queue.audit_dlq.arn, maxReceiveCount = 5 })
}

locals {
  db_host = aws_db_instance.pg.address
  app_env = {
    DATABASE_URL       = "postgres://tenantflow_app:${random_password.app.result}@${local.db_host}:5432/tenantflow?sslmode=no-verify"
    ADMIN_DATABASE_URL = "postgres://tfmaster:${random_password.master.result}@${local.db_host}:5432/tenantflow?sslmode=no-verify"
    APP_DB_PASSWORD    = random_password.app.result
    JWT_SECRET         = random_password.jwt.result
    STRIPE_SECRET_KEY  = var.stripe_secret_key
    STRIPE_WEBHOOK_SECRET = var.stripe_webhook_secret
  }
}
resource "aws_secretsmanager_secret" "app" {
  name = "${var.name}/app"
  recovery_window_in_days = 7
}
resource "aws_secretsmanager_secret_version" "app" {
  secret_id     = aws_secretsmanager_secret.app.id
  secret_string = jsonencode(local.app_env)
}
