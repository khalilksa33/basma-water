#!/usr/bin/env bash
# Apply Basma Water to the cluster: MongoDB → tests with the new image → app.
# Runs on the VPS, either from the self-hosted runner (limited to the basma namespace) or via deploy.sh over SSH.
#   IMAGE=ghcr.io/khalilksa33/basma-water:sha-abc1234 bash deploy/apply.sh
set -euo pipefail
IMAGE="${IMAGE:?set IMAGE}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/k8s"
NS=basma
render() { sed -e "s#IMAGE_REF#$IMAGE#g" -e "s#JOB_NAME#${JOB:-x}#g" "$1"; }

kubectl get namespace "$NS" >/dev/null 2>&1 || kubectl create namespace "$NS" >/dev/null 2>&1 || true   # the limited runner account may not see namespaces
for f in basma.yaml app.yaml test-job.yaml; do render "$DIR/$f" | kubectl apply --dry-run=client -o name -f - >/dev/null; done

# Secrets: created once with random values, kept in the cluster only
if ! kubectl -n "$NS" get secret basma-secrets >/dev/null 2>&1; then
    echo "== Creating secrets"
    kubectl -n "$NS" create secret generic basma-secrets --from-literal=JWT_SECRET="$(openssl rand -hex 48)"
fi

echo "== MongoDB"
render "$DIR/basma.yaml" | kubectl apply -f -
kubectl -n "$NS" rollout status statefulset/mongo --timeout=300s
kubectl -n "$NS" wait --for=condition=Ready pod/mongo-0 --timeout=300s

JOB="basma-tests-$(date +%Y%m%d%H%M%S)"
echo "== Tests ($JOB)"
render "$DIR/test-job.yaml" | kubectl apply -f -
STATE=""
for _ in $(seq 1 120); do
    STATE="$(kubectl -n "$NS" get job "$JOB" -o jsonpath='{.status.succeeded}/{.status.failed}')"
    [ "$STATE" = "1/" ] && break
    [ "${STATE#*/}" = "1" ] && break
    sleep 5
done
if [ "$STATE" != "1/" ]; then
    kubectl -n "$NS" logs "job/$JOB" --tail=100 || kubectl -n "$NS" describe "job/$JOB" | tail -30
    echo "== Tests failed or timed out: the running version was left untouched"
    exit 1
fi
kubectl -n "$NS" logs "job/$JOB" | grep -E '^# (tests|pass|fail)' || true

echo "== Rolling out the app"
render "$DIR/app.yaml" | kubectl apply -f -
kubectl -n "$NS" rollout status deployment/basma-app --timeout=300s
kubectl -n "$NS" get pods -o wide
echo "== Done"
