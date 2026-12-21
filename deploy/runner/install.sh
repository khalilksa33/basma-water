#!/usr/bin/env bash
# Install a locked-down GitHub Actions runner on the VPS for basma-water deploys.
#
#   curl -fsSL https://raw.githubusercontent.com/khalilksa33/basma-water/main/deploy/runner/install.sh | sudo bash -s -- <REGISTRATION_TOKEN>
#
# The token comes from GitHub: repo Settings → Actions → Runners → New self-hosted runner (valid 1 hour).
#
# Lock-down (the repository is public, so pull requests from strangers must never run here):
#   1. A job-started hook on this server refuses every job that is not a push to main or a manual
#      run of khalilksa33/basma-water — pull requests (including from forks) are stopped before
#      their first step. A pull request cannot change this hook: it lives on the server.
#   2. The runner runs as the unprivileged user "basma-runner" (no sudo, not root).
#   3. Its Kubernetes access is a ServiceAccount limited to the "basma" namespace — it cannot see
#      or change LazeezGo or anything else in the cluster.
set -Eeuo pipefail

TOKEN="${1:-${RUNNER_TOKEN:-}}"
REPO_URL="https://github.com/khalilksa33/basma-water"
REPO_NAME="khalilksa33/basma-water"
RUNNER_USER="basma-runner"
RUNNER_DIR="/opt/basma-runner"
RUNNER_NAME="${RUNNER_NAME:-basma-vps}"
LABEL="basma-deploy"
NS="basma"
export KUBECONFIG=/etc/kubernetes/admin.conf

say() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mxx %s\033[0m\n' "$*" >&2; exit 1; }
trap 'die "failed at line $LINENO"' ERR

[ "$(id -u)" -eq 0 ] || die "run as root (sudo)"
[ -n "$TOKEN" ] || die "usage: install.sh <REGISTRATION_TOKEN>  (GitHub → Settings → Actions → Runners → New self-hosted runner)"
command -v kubectl >/dev/null || die "kubectl not found"
kubectl get ns "$NS" >/dev/null || die "namespace $NS not found — deploy Basma once first"
command -v jq >/dev/null || { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq jq; }

# ---------- 1. unprivileged user ----------
say "User $RUNNER_USER (no sudo)"
id "$RUNNER_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir "/home/$RUNNER_USER" --shell /bin/bash "$RUNNER_USER"
if grep -qwE 'sudo|admin|wheel|docker' <<<"$(id -nG "$RUNNER_USER")"; then die "$RUNNER_USER must not be in sudo/admin/wheel/docker"; fi

# ---------- 2. Kubernetes access limited to the basma namespace ----------
say "Kubernetes ServiceAccount limited to namespace $NS"
kubectl apply -f - <<YAML
apiVersion: v1
kind: ServiceAccount
metadata: { name: github-deployer, namespace: $NS }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: { name: github-deployer, namespace: $NS }
rules:
  - apiGroups: [""]
    resources: [configmaps, services, secrets, persistentvolumeclaims, pods, pods/log, events]
    verbs: [get, list, watch, create, update, patch]
  - apiGroups: [apps]
    resources: [deployments, statefulsets, replicasets]
    verbs: [get, list, watch, create, update, patch]
  - apiGroups: [batch]
    resources: [jobs]
    verbs: [get, list, watch, create, update, patch, delete]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata: { name: github-deployer, namespace: $NS }
subjects: [{ kind: ServiceAccount, name: github-deployer, namespace: $NS }]
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: Role, name: github-deployer }
---
apiVersion: v1
kind: Secret
metadata:
  name: github-deployer-token
  namespace: $NS
  annotations: { kubernetes.io/service-account.name: github-deployer }
type: kubernetes.io/service-account-token
YAML
for _ in $(seq 1 30); do
  SA_TOKEN="$(kubectl -n "$NS" get secret github-deployer-token -o jsonpath='{.data.token}' 2>/dev/null | base64 -d || true)"
  [ -n "$SA_TOKEN" ] && break; sleep 1
done
[ -n "$SA_TOKEN" ] || die "ServiceAccount token was not created"
SERVER="$(kubectl config view --raw --minify -o jsonpath='{.clusters[0].cluster.server}')"
CA="$(kubectl config view --raw --minify -o jsonpath='{.clusters[0].cluster.certificate-authority-data}')"
install -d -m 700 -o "$RUNNER_USER" -g "$RUNNER_USER" "/home/$RUNNER_USER/.kube"
umask 077
cat > "/home/$RUNNER_USER/.kube/config" <<KCFG
apiVersion: v1
kind: Config
clusters: [{ name: cluster, cluster: { server: "$SERVER", certificate-authority-data: "$CA" } }]
users: [{ name: github-deployer, user: { token: "$SA_TOKEN" } }]
contexts: [{ name: basma, context: { cluster: cluster, user: github-deployer, namespace: $NS } }]
current-context: basma
KCFG
chown "$RUNNER_USER:$RUNNER_USER" "/home/$RUNNER_USER/.kube/config"
unset SA_TOKEN
# prove the limits: may deploy in basma, may not read other namespaces
can() { sudo -u "$RUNNER_USER" env HOME="/home/$RUNNER_USER" KUBECONFIG="/home/$RUNNER_USER/.kube/config" kubectl auth can-i "$@" 2>/dev/null || true; }
[ "$(can patch deployments -n "$NS")" = yes ] || die "deployer cannot patch deployments in $NS"
[ "$(can get pods -n lazeezgo)" = yes ] && die "deployer can see lazeezgo — refusing"
[ "$(can get pods -n kube-system)" = yes ] && die "deployer can see kube-system — refusing"
[ "$(can create pods/exec -n "$NS")" = yes ] && die "deployer can exec into pods — refusing"
echo "deployer: basma namespace only ✓"

# ---------- 3. the gatekeeper hook ----------
say "Job gatekeeper (runs before every job, cannot be changed by a pull request)"
install -d -m 755 "$RUNNER_DIR"
cat > "$RUNNER_DIR/job-gate.sh" <<'GATE'
#!/usr/bin/env bash
# Refuse anything that is not a push to main or a manual run of khalilksa33/basma-water.
ok_repo="khalilksa33/basma-water"
if [ "${GITHUB_REPOSITORY:-}" != "$ok_repo" ]; then echo "gate: wrong repository ${GITHUB_REPOSITORY:-?}"; exit 1; fi
case "${GITHUB_EVENT_NAME:-}" in
  push|workflow_dispatch) ;;
  *) echo "gate: event '${GITHUB_EVENT_NAME:-?}' is not allowed on this runner"; exit 1 ;;
esac
if [ "${GITHUB_REF:-}" != "refs/heads/main" ]; then echo "gate: only refs/heads/main may deploy (got ${GITHUB_REF:-?})"; exit 1; fi
if [ -n "${GITHUB_EVENT_PATH:-}" ] && [ -f "$GITHUB_EVENT_PATH" ] && command -v jq >/dev/null; then
  head_repo="$(jq -r '.repository.full_name // empty' "$GITHUB_EVENT_PATH")"
  [ -z "$head_repo" ] || [ "$head_repo" = "$ok_repo" ] || { echo "gate: event from $head_repo"; exit 1; }
fi
echo "gate: ${GITHUB_EVENT_NAME} on ${GITHUB_REF} by ${GITHUB_ACTOR:-?} — allowed"
GATE
chmod 755 "$RUNNER_DIR/job-gate.sh"; chown root:root "$RUNNER_DIR/job-gate.sh"

# ---------- 4. the runner ----------
say "GitHub Actions runner"
RUNNER_HOME="$RUNNER_DIR/runner"
if [ -f "$RUNNER_HOME/.runner" ]; then
  say "Runner already configured — reconfiguring with the new token"
  (cd "$RUNNER_HOME" && ./svc.sh stop >/dev/null 2>&1 || true; ./svc.sh uninstall >/dev/null 2>&1 || true)
  sudo -u "$RUNNER_USER" bash -c "cd '$RUNNER_HOME' && ./config.sh remove --token '$TOKEN'" || true
fi
install -d -m 750 -o "$RUNNER_USER" -g "$RUNNER_USER" "$RUNNER_HOME"
if [ ! -x "$RUNNER_HOME/config.sh" ]; then
  VER="$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | jq -r .tag_name | sed 's/^v//')"
  ARCH="$(uname -m)"; case "$ARCH" in x86_64) ARCH=x64;; aarch64) ARCH=arm64;; esac
  curl -fsSL "https://github.com/actions/runner/releases/download/v${VER}/actions-runner-linux-${ARCH}-${VER}.tar.gz" -o /tmp/actions-runner.tgz
  tar -xzf /tmp/actions-runner.tgz -C "$RUNNER_HOME" && rm -f /tmp/actions-runner.tgz
  chown -R "$RUNNER_USER:$RUNNER_USER" "$RUNNER_HOME"
  "$RUNNER_HOME/bin/installdependencies.sh" >/dev/null 2>&1 || true
fi
sudo -u "$RUNNER_USER" bash -c "cd '$RUNNER_HOME' && ./config.sh --unattended --replace \
  --url '$REPO_URL' --token '$TOKEN' --name '$RUNNER_NAME' --labels '$LABEL' --no-default-labels --work _work"
# hook + kubeconfig for every job; the .env file is root-owned so jobs cannot remove the hook
cat > "$RUNNER_HOME/.env" <<ENV
ACTIONS_RUNNER_HOOK_JOB_STARTED=$RUNNER_DIR/job-gate.sh
KUBECONFIG=/home/$RUNNER_USER/.kube/config
LANG=C.UTF-8
ENV
chown root:root "$RUNNER_HOME/.env"; chmod 644 "$RUNNER_HOME/.env"
(cd "$RUNNER_HOME" && ./svc.sh install "$RUNNER_USER" >/dev/null && ./svc.sh start >/dev/null)
sleep 3
(cd "$RUNNER_HOME" && ./svc.sh status | grep -E 'Active:' ) || true

say "Done"
echo "  Runner '$RUNNER_NAME' (label $LABEL) runs as $RUNNER_USER, limited to namespace $NS."
echo "  Only pushes to main / manual runs of $REPO_NAME are accepted; everything else is refused."
echo "  Check it: GitHub → Settings → Actions → Runners (should show Idle)."
