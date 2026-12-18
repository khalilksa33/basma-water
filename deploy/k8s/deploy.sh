#!/usr/bin/env bash
# Deploy or update Basma Water on a Kubernetes cluster (built for a single-node kubeadm cluster).
# Run on the control-plane node (or anywhere kubectl points at the cluster):
#
#   curl -fsSL https://raw.githubusercontent.com/khalilksa33/basma-water/main/deploy/k8s/deploy.sh | sudo bash
#
# Everything lives in the `basma` namespace. The script only READS cluster-wide objects
# (IngressClass, StorageClass, ClusterIssuer); the one cluster-wide thing it may create is a
# local StorageClass + PersistentVolume for MongoDB when the cluster has no default StorageClass.
#
# Options (environment variables):
#   DOMAIN=basmawater.net        IMAGE=ghcr.io/khalilksa33/basma-water:latest
#   INGRESS_CLASS=<name>         STORAGE_CLASS=<name>      CLUSTER_ISSUER=<name> | none
#   GHCR_USER / GHCR_TOKEN       only if the image package is private (read:packages token)
#   REF=main                     git ref the manifests are read from
set -Eeuo pipefail

DOMAIN="${DOMAIN:-basmawater.net}"
IMAGE="${IMAGE:-ghcr.io/khalilksa33/basma-water:latest}"
REF="${REF:-main}"
RAW="${RAW:-https://raw.githubusercontent.com/khalilksa33/basma-water/$REF/deploy/k8s}"
NS=basma
LOCAL_DIR="${LOCAL_DIR:-/var/lib/basma-water/mongo}"

say()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31mxx %s\033[0m\n' "$*" >&2; exit 1; }
trap 'die "failed at line $LINENO"' ERR

if [ -z "${KUBECONFIG:-}" ] && [ ! -f "$HOME/.kube/config" ] && [ -f /etc/kubernetes/admin.conf ]; then
  export KUBECONFIG=/etc/kubernetes/admin.conf
fi
command -v kubectl >/dev/null || die "kubectl not found"
kubectl version >/dev/null 2>&1 || die "kubectl cannot reach the cluster (set KUBECONFIG)"
grep -Eq '^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' <<<"$DOMAIN" || die "DOMAIN looks wrong: '$DOMAIN'"

# Manifests: next to this script when run from a checkout, else downloaded from GitHub.
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-.}")" 2>/dev/null && pwd || echo .)"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
for f in mongo.yaml app.yaml ingress.yaml test-job.yaml; do
  if [ -f "$SRC_DIR/$f" ]; then cp "$SRC_DIR/$f" "$WORK/$f"; else curl -fsSL "$RAW/$f" -o "$WORK/$f"; fi
done

say "Inspecting the cluster (read-only)"
kubectl get nodes -o wide

# ---- ingress class
if [ -z "${INGRESS_CLASS:-}" ]; then
  INGRESS_CLASS="$(kubectl get ingressclass -o jsonpath='{range .items[?(@.metadata.annotations.ingressclass\.kubernetes\.io/is-default-class=="true")]}{.metadata.name}{"\n"}{end}' | head -1)"
  if [ -z "$INGRESS_CLASS" ]; then
    mapfile -t CLASSES < <(kubectl get ingressclass -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}')
    [ "${#CLASSES[@]}" -eq 1 ] && INGRESS_CLASS="${CLASSES[0]}"
    [ "${#CLASSES[@]}" -gt 1 ] && die "several IngressClasses (${CLASSES[*]}): rerun with INGRESS_CLASS=<name>"
  fi
fi
[ -n "$INGRESS_CLASS" ] || die "no IngressClass found — how does LazeezGo receive traffic? Rerun with INGRESS_CLASS=<name>"
echo "IngressClass: $INGRESS_CLASS"

# ---- TLS via cert-manager
if [ -z "${CLUSTER_ISSUER:-}" ]; then
  CLUSTER_ISSUER=none
  if kubectl get crd clusterissuers.cert-manager.io >/dev/null 2>&1; then
    mapfile -t ISSUERS < <(kubectl get clusterissuer -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}')
    for i in "${ISSUERS[@]}"; do [[ "$i" == *prod* ]] && CLUSTER_ISSUER="$i" && break; done
    [ "$CLUSTER_ISSUER" = none ] && [ "${#ISSUERS[@]}" -eq 1 ] && CLUSTER_ISSUER="${ISSUERS[0]}"
  fi
fi
if [ "$CLUSTER_ISSUER" = none ]; then
  warn "no cert-manager ClusterIssuer found: the site will be served over HTTP only. Rerun with CLUSTER_ISSUER=<name> once you have one."
  TLS_ANNOTATION="basma-water/tls: none"
  TLS_BLOCK="tls: []"
  HTTPS=false
else
  echo "ClusterIssuer: $CLUSTER_ISSUER"
  TLS_ANNOTATION="cert-manager.io/cluster-issuer: $CLUSTER_ISSUER"
  TLS_BLOCK="tls: [{hosts: [$DOMAIN, www.$DOMAIN], secretName: basma-tls}]"
  HTTPS=true
fi

# ---- storage for MongoDB
if [ -z "${STORAGE_CLASS:-}" ]; then
  if kubectl -n "$NS" get pvc data-mongo-0 >/dev/null 2>&1; then
    STORAGE_CLASS="$(kubectl -n "$NS" get pvc data-mongo-0 -o jsonpath='{.spec.storageClassName}')"
  else
    STORAGE_CLASS="$(kubectl get storageclass -o jsonpath='{range .items[?(@.metadata.annotations.storageclass\.kubernetes\.io/is-default-class=="true")]}{.metadata.name}{"\n"}{end}' | head -1)"
  fi
fi
if [ -z "$STORAGE_CLASS" ]; then
  STORAGE_CLASS=basma-local
  NODE="$(kubectl get nodes -o jsonpath='{.items[0].metadata.name}')"
  say "No default StorageClass — using a local volume at $LOCAL_DIR on node $NODE"
  mkdir -p "$LOCAL_DIR" && chown 999:999 "$LOCAL_DIR" && chmod 700 "$LOCAL_DIR"
  kubectl apply -f - <<YAML
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata: { name: basma-local }
provisioner: kubernetes.io/no-provisioner
volumeBindingMode: WaitForFirstConsumer
reclaimPolicy: Retain
---
apiVersion: v1
kind: PersistentVolume
metadata: { name: basma-mongo-data }
spec:
  capacity: { storage: 10Gi }
  accessModes: [ReadWriteOnce]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: basma-local
  claimRef: { namespace: $NS, name: data-mongo-0 }
  local: { path: $LOCAL_DIR }
  nodeAffinity:
    required:
      nodeSelectorTerms:
        - matchExpressions:
            - { key: kubernetes.io/hostname, operator: In, values: [$NODE] }
YAML
fi
echo "StorageClass: $STORAGE_CLASS"

# ---- refuse to steal a host another Ingress already serves
OTHER="$(kubectl get ingress -A -o jsonpath='{range .items[*]}{.metadata.namespace}/{.metadata.name} {.spec.rules[*].host}{"\n"}{end}' \
  | awk -v d="$DOMAIN" -v ns="$NS" '{split($1,a,"/"); if (a[1]!=ns) for(i=2;i<=NF;i++) if ($i==d || $i=="www."d) print $1}')"
[ -z "$OTHER" ] || die "$DOMAIN is already used by Ingress $OTHER — refusing to take it over"

# ---- namespace, secrets
say "Namespace $NS and secrets"
kubectl create namespace "$NS" --dry-run=client -o yaml | kubectl apply -f -
if ! kubectl -n "$NS" get secret basma-env >/dev/null 2>&1; then
  kubectl -n "$NS" create secret generic basma-env \
    --from-literal=NODE_ENV=production --from-literal=JWT_SECRET="$(openssl rand -hex 48)"
  echo "created secret basma-env (JWT_SECRET generated, stays in the cluster)"
fi
PULL_SECRETS=""
if [ -n "${GHCR_TOKEN:-}" ]; then
  kubectl -n "$NS" create secret docker-registry ghcr --docker-server=ghcr.io \
    --docker-username="${GHCR_USER:-khalilksa33}" --docker-password="$GHCR_TOKEN" --dry-run=client -o yaml | kubectl apply -f -
  PULL_SECRETS="imagePullSecrets: [{name: ghcr}]"
elif kubectl -n "$NS" get secret ghcr >/dev/null 2>&1; then
  PULL_SECRETS="imagePullSecrets: [{name: ghcr}]"
fi

render() {
  sed -e "s#__IMAGE__#$IMAGE#g" -e "s#__DOMAIN__#$DOMAIN#g" -e "s#__INGRESS_CLASS__#$INGRESS_CLASS#g" \
      -e "s#__STORAGE_CLASS__#$STORAGE_CLASS#g" -e "s#__TLS_ANNOTATION__#$TLS_ANNOTATION#g" \
      -e "s#__TLS_BLOCK__#$TLS_BLOCK#g" -e "s#__IMAGE_PULL_SECRETS__#$PULL_SECRETS#g" -e "s#__JOB_NAME__#${JOB_NAME:-x}#g" \
      -e "s#__HTTPS__#$HTTPS#g" "$1"
}

# ---- MongoDB
say "MongoDB"
render "$WORK/mongo.yaml" | kubectl apply -f -
kubectl -n "$NS" rollout status statefulset/mongo --timeout=300s
kubectl -n "$NS" wait --for=condition=Ready pod/mongo-0 --timeout=300s

# ---- tests with the new image (the running app is untouched if they fail)
JOB_NAME="basma-tests-$(date +%Y%m%d%H%M%S)"
say "Running tests with $IMAGE ($JOB_NAME)"
render "$WORK/test-job.yaml" | kubectl apply -f -
for _ in $(seq 1 120); do
  S="$(kubectl -n "$NS" get job "$JOB_NAME" -o jsonpath='{.status.succeeded}/{.status.failed}')"
  [ "$S" = "1/" ] && break
  if [ "${S#*/}" = "1" ]; then
    kubectl -n "$NS" logs "job/$JOB_NAME" --tail=80 || true
    die "tests failed — the running version was left untouched"
  fi
  sleep 5
done
[ "$S" = "1/" ] || { kubectl -n "$NS" describe job "$JOB_NAME" | tail -20; die "tests did not finish in 10 minutes (image pull? see above)"; }
kubectl -n "$NS" logs "job/$JOB_NAME" | grep -E '^# (pass|fail)' || true

# ---- app + ingress
say "App and Ingress"
render "$WORK/app.yaml" | kubectl apply -f -
render "$WORK/ingress.yaml" | kubectl apply -f -
kubectl -n "$NS" rollout restart deployment/basma-app >/dev/null   # pull the new :latest
kubectl -n "$NS" rollout status deployment/basma-app --timeout=300s

# ---- first admin
HAS_ADMIN="$(kubectl -n "$NS" exec deploy/basma-app -- node -e "
import('./server/db.js').then(async ({connect,disconnect})=>{await connect();const {User}=await import('./server/models.js');
console.log(await User.exists({role:'admin'})?'yes':'no');await disconnect();})" 2>/dev/null | tail -1 || echo no)"
if [ "$HAS_ADMIN" != "yes" ] && [ -r /dev/tty ]; then
  say "Create the first admin account"
  read -r -p "Name: " ADMIN_NAME </dev/tty
  read -r -p "Mobile (05XXXXXXXX): " ADMIN_PHONE </dev/tty
  while :; do
    read -r -s -p "Password (8+ characters): " ADMIN_PASSWORD </dev/tty; echo
    [ "${#ADMIN_PASSWORD}" -ge 8 ] && break
    echo "too short"
  done
  kubectl -n "$NS" exec deploy/basma-app -- env ADMIN_NAME="$ADMIN_NAME" ADMIN_PHONE="$ADMIN_PHONE" ADMIN_PASSWORD="$ADMIN_PASSWORD" \
    node server/scripts/create-admin.js
  unset ADMIN_PASSWORD
fi

say "Done"
kubectl -n "$NS" get pods,svc,ingress
[ "$CLUSTER_ISSUER" = none ] && echo "  App: http://$DOMAIN" || echo "  App: https://$DOMAIN (certificate may take a minute: kubectl -n $NS get certificate)"
echo "  Logs:   kubectl -n $NS logs deploy/basma-app -f"
echo "  Update: push to main (GitHub builds the image), then rerun this command"
