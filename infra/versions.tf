terraform {
  required_version = ">= 1.7"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 5.50" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
  # Uncomment after creating the bucket + lock table once:
  # backend "s3" { bucket = "CHANGE-tfstate" key = "tenantflow/prod.tfstate" region = "ap-south-1" dynamodb_table = "tfstate-lock" encrypt = true }
}
provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "tenantflow" }
  }
}
