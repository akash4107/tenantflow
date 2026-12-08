#!/usr/bin/env bash
# bash scripts/run-load.sh https://<alb-dns>   (run from an EC2 instance in the same VPC)
set -e
BASE_URL=${1:?base url}
mkdir -p results
for v in 50 100 250 500 750 1000; do
  echo "== $v VUs"; k6 run -q -e BASE_URL="$BASE_URL" -e VUS=$v load/k6-test.js || true
  sleep 60   # let autoscaling settle / token buckets refill
done
python3 scripts/aggregate.py
