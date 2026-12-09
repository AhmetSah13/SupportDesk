variable "aws_region" {
  description = "AWS region for the attachments bucket."
  type        = string
  default     = "eu-central-1"
}

variable "environment" {
  description = "Deployment environment name, used in tags and the bucket name."
  type        = string
  default     = "dev"
}

variable "bucket_name" {
  description = "Globally unique S3 bucket name for private ticket attachments."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$", var.bucket_name))
    error_message = "bucket_name must be a valid S3 bucket name (3-63 lowercase letters, digits, dots, hyphens)."
  }
}

variable "kms_key_arn" {
  description = "Optional customer-managed KMS key ARN. When null, SSE-S3 (AES256) is used."
  type        = string
  default     = null
}
