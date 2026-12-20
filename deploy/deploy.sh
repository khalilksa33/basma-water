#!/usr/bin/env bash
# Deploy Basma Water to the VPS's Kubernetes cluster (same approach as LazeezGo's deploy/deploy.sh).
#   IMAGE=ghcr.io/khalilksa33/basma-water:sha-abc1234 bash deploy/deploy.sh
# Copies deploy/k8s to the server over SSH, then on the server:
#   creates the namespace and the secrets once (random), starts MongoDB,
#   runs the API tests as a Job with the new image, and only then rolls the app out.
# The image is pulled from GHCR (public package), so nothing is built on the server.
set -euo pipefail
SERVER="${SERVER:-root@191.45.2.204}"
IMAGE="${IMAGE:?set IMAGE, e.g. ghcr.io/khalilksa33/basma-water:sha-abc1234}"

echo "== Deploying $IMAGE to $SERVER"
tar -czf - -C deploy k8s | ssh "$SERVER" "rm -rf /opt/basma-water/k8s && mkdir -p /opt/basma-water && tar -xz -C /opt/basma-water"

ssh "$SERVER" IMAGE="$IMAGE" 'bash -s' <<'REMOTE'
set -euo pipefail
export KUBECONFIG=/etc/kubernetes/admin.conf
cd /opt/basma-water/k8s
render() { sed -e "s#IMAGE_REF#$IMAGE#g" -e "s#JOB_NAME#${JOB:-x}#g" "$1"; }

for f in basma.yaml app.yaml test-job.yaml; do render "$f" | kubectl apply --dry-run=client -o name -f - >/dev/null; done
kubectl get namespace basma >/dev/null 2>&1 || kubectl create namespace basma

# Secrets: created once with random values, kept on the server only
if ! kubectl -n basma get secret basma-secrets >/dev/null 2>&1; then
    echo "== Creating secrets"
    kubectl -n basma create secret generic basma-secrets --from-literal=JWT_SECRET="$(openssl rand -hex 48)"
fi

echo "== MongoDB"
render basma.yaml | kubectl apply -f -
kubectl -n basma rollout status statefulset/mongo --timeout=300s
kubectl -n basma wait --for=condition=Ready pod/mongo-0 --timeout=300s

JOB="basma-tests-$(date +%Y%m%d%H%M%S)"
echo "== Tests ($JOB)"
render test-job.yaml | kubectl apply -f -
STATE=""
for _ in $(seq 1 120); do
    STATE="$(kubectl -n basma get job "$JOB" -o jsonpath='{.status.succeeded}/{.status.failed}')"
    [ "$STATE" = "1/" ] && break
    [ "${STATE#*/}" = "1" ] && break
    sleep 5
done
if [ "$STATE" != "1/" ]; then
    kubectl -n basma logs "job/$JOB" --tail=100 || kubectl -n basma describe "job/$JOB" | tail -30
    echo "== Tests failed or timed out: the running version was left untouched"
    exit 1
fi
kubectl -n basma logs "job/$JOB" | grep -E '^# (tests|pass|fail)' || true

echo "== Rolling out the app"
render app.yaml | kubectl apply -f -
kubectl -n basma rollout status deployment/basma-app --timeout=300s
kubectl -n basma get pods -o wide
kubectl -n basma exec deploy/basma-app -- wget -qO- http://127.0.0.1:3000/api/health; echo
REMOTE
echo "== Done"
