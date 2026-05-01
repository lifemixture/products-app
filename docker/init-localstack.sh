#!/bin/bash
set -euo pipefail

echo "[init-localstack] creating products-events-dlq..."
awslocal sqs create-queue --queue-name products-events-dlq

DLQ_URL=$(awslocal sqs get-queue-url --queue-name products-events-dlq --query QueueUrl --output text)
DLQ_ARN=$(awslocal sqs get-queue-attributes \
  --queue-url "$DLQ_URL" \
  --attribute-names QueueArn \
  --query Attributes.QueueArn \
  --output text)

echo "[init-localstack] creating products-events with redrive to DLQ..."
awslocal sqs create-queue \
  --queue-name products-events \
  --attributes "{\"RedrivePolicy\":\"{\\\"deadLetterTargetArn\\\":\\\"$DLQ_ARN\\\",\\\"maxReceiveCount\\\":\\\"3\\\"}\"}"

echo "[init-localstack] queues ready."
