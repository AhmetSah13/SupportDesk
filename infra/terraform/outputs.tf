output "bucket_name" {
  description = "Value for the API's S3_BUCKET."
  value       = aws_s3_bucket.attachments.bucket
}

output "bucket_arn" {
  value = aws_s3_bucket.attachments.arn
}

output "api_access_policy_json" {
  description = "IAM policy granting the API object access; attach it to the API role."
  value       = data.aws_iam_policy_document.api_access.json
}
