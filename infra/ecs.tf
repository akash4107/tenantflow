resource "aws_ecr_repository" "backend" {
  name                 = "${var.name}-backend"
  image_tag_mutability = "MUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}
resource "aws_ecr_lifecycle_policy" "backend" {
  repository = aws_ecr_repository.backend.name
  policy = jsonencode({ rules = [{ rulePriority = 1, description = "keep 20", selection = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 20 }, action = { type = "expire" } }] })
}

resource "aws_cloudwatch_log_group" "app" {
  name = "/ecs/${var.name}"
  retention_in_days = 14
}
resource "aws_ecs_cluster" "main" {
  name = "${var.name}-prod-cluster"
}

# ---- IAM ----
data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}
resource "aws_iam_role" "exec" {
  name = "${var.name}-exec"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}
resource "aws_iam_role_policy_attachment" "exec" {
  role = aws_iam_role.exec.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}
resource "aws_iam_role_policy" "exec_secrets" {
  role = aws_iam_role.exec.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = aws_secretsmanager_secret.app.arn }] })
}
resource "aws_iam_role" "task" {
  name = "${var.name}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}
resource "aws_iam_role_policy" "task_sqs" {
  role = aws_iam_role.task.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:DeleteMessageBatch", "sqs:GetQueueAttributes"], Resource = aws_sqs_queue.audit.arn }] })
}

# ---- Task definitions ----
locals {
  image = "${aws_ecr_repository.backend.repository_url}:${var.image_tag}"
  secret_ref = { for k in ["DATABASE_URL", "ADMIN_DATABASE_URL", "JWT_SECRET", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] : k => "${aws_secretsmanager_secret.app.arn}:${k}::" }
  common_env = [
    { name = "NODE_ENV", value = "production" },
    { name = "AWS_REGION", value = var.region },
    { name = "AUDIT_QUEUE_URL", value = aws_sqs_queue.audit.url },
    { name = "REDIS_URL", value = "redis://${aws_elasticache_replication_group.redis.primary_endpoint_address}:6379" },
  ]
  log = { logDriver = "awslogs", options = { awslogs-group = aws_cloudwatch_log_group.app.name, awslogs-region = var.region } }
}

resource "aws_ecs_task_definition" "api" {
  family = "${var.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode = "awsvpc"
  cpu = var.api_cpu
  memory = var.api_memory
  execution_role_arn = aws_iam_role.exec.arn
  task_role_arn = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name = "api", image = local.image, essential = true,
    portMappings = [{ containerPort = 3000 }],
    environment = concat(local.common_env, [{ name = "PORT", value = "3000" }]),
    secrets = [for k, v in local.secret_ref : { name = k, valueFrom = v }],
    logConfiguration = merge(local.log, { options = merge(local.log.options, { awslogs-stream-prefix = "api" }) })
  }])
}
resource "aws_ecs_task_definition" "worker" {
  family = "${var.name}-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode = "awsvpc"
  cpu = 256
  memory = 512
  execution_role_arn = aws_iam_role.exec.arn
  task_role_arn = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name = "worker", image = local.image, essential = true,
    command = ["node", "dist/worker.js"],
    environment = local.common_env,
    secrets = [for k in ["ADMIN_DATABASE_URL"] : { name = k, valueFrom = local.secret_ref[k] }],
    logConfiguration = merge(local.log, { options = merge(local.log.options, { awslogs-stream-prefix = "worker" }) })
  }])
}
resource "aws_ecs_task_definition" "migrate" {
  family = "${var.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode = "awsvpc"
  cpu = 256
  memory = 512
  execution_role_arn = aws_iam_role.exec.arn
  task_role_arn = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name = "migrate", image = local.image, essential = true,
    command = ["node", "dist/migrate.js"],
    secrets = [{ name = "ADMIN_DATABASE_URL", valueFrom = local.secret_ref["ADMIN_DATABASE_URL"] }, { name = "APP_DB_PASSWORD", valueFrom = "${aws_secretsmanager_secret.app.arn}:APP_DB_PASSWORD::" }],
    logConfiguration = merge(local.log, { options = merge(local.log.options, { awslogs-stream-prefix = "migrate" }) })
  }])
}

# ---- ALB ----
resource "aws_lb" "alb" {
  name = "${var.name}-alb"
  load_balancer_type = "application"
  security_groups = [aws_security_group.alb.id]
  subnets = aws_subnet.public[*].id
}
resource "aws_lb_target_group" "api" {
  name = "${var.name}-api"
  port = 3000
  protocol = "HTTP"
  target_type = "ip"
  vpc_id = aws_vpc.main.id
  deregistration_delay = 30
  health_check {
    path = "/health"
    matcher = "200"
    interval = 15
    healthy_threshold = 2
    unhealthy_threshold = 3
  }
}
resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.alb.arn
  port = 80
  protocol = "HTTP"
  default_action {
    type = var.certificate_arn == "" ? "forward" : "redirect"
    target_group_arn = var.certificate_arn == "" ? aws_lb_target_group.api.arn : null
    dynamic "redirect" {
      for_each = var.certificate_arn == "" ? [] : [1]
      content {
        port = "443"
        protocol = "HTTPS"
        status_code = "HTTP_301"
      }
    }
  }
}
resource "aws_lb_listener" "https" {
  count = var.certificate_arn == "" ? 0 : 1
  load_balancer_arn = aws_lb.alb.arn
  port = 443
  protocol = "HTTPS"
  ssl_policy = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn = var.certificate_arn
  default_action {
    type = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}

# ---- Services ----
resource "aws_ecs_service" "api" {
  name = "${var.name}-backend-service"
  cluster = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count = 2
  launch_type = "FARGATE"
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent = 200
  health_check_grace_period_seconds = 30
  network_configuration {
    subnets = aws_subnet.private[*].id
    security_groups = [aws_security_group.app.id]
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name = "api"
    container_port = 3000
  }
  lifecycle {
    ignore_changes = [desired_count]
  }
  depends_on = [aws_lb_listener.http]
}
resource "aws_ecs_service" "worker" {
  name = "${var.name}-worker-service"
  cluster = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.worker.arn
  desired_count = 1
  launch_type = "FARGATE"
  network_configuration {
    subnets = aws_subnet.private[*].id
    security_groups = [aws_security_group.app.id]
  }
}

# ---- Autoscaling (Annexure A) ----
resource "aws_appautoscaling_target" "api" {
  max_capacity = 10
  min_capacity = 2
  resource_id = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.api.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace = "ecs"
}
resource "aws_appautoscaling_policy" "cpu" {
  name = "${var.name}-cpu"
  policy_type = "TargetTrackingScaling"
  resource_id = aws_appautoscaling_target.api.resource_id
  scalable_dimension = aws_appautoscaling_target.api.scalable_dimension
  service_namespace = aws_appautoscaling_target.api.service_namespace
  target_tracking_scaling_policy_configuration {
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
    target_value = 70
    scale_in_cooldown = 300
    scale_out_cooldown = 60
  }
}
