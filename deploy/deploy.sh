#!/usr/bin/env bash
# Fallback: deploy over SSH (the normal path is the self-hosted runner on the VPS, see deploy/runner/).
#   IMAGE=ghcr.io/khalilksa33/basma-water:sha-abc1234 bash deploy/deploy.sh
set -euo pipefail
SERVER="${SERVER:-root@191.45.2.204}"
IMAGE="${IMAGE:?set IMAGE, e.g. ghcr.io/khalilksa33/basma-water:sha-abc1234}"
echo "== Deploying $IMAGE to $SERVER over SSH"
tar -czf - -C deploy k8s apply.sh | ssh "$SERVER" "rm -rf /opt/basma-water/k8s && mkdir -p /opt/basma-water && tar -xz -C /opt/basma-water"
ssh "$SERVER" "IMAGE='$IMAGE' KUBECONFIG=/etc/kubernetes/admin.conf bash /opt/basma-water/apply.sh"
