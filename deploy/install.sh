#!/usr/bin/env bash
# Basma Water — Docker Compose install for a PLAIN Ubuntu server.
# !! Do NOT run this on a Kubernetes node: installing Docker can replace the containerd the cluster uses.
# !! For Kubernetes use deploy/k8s/deploy.sh instead.
#
#   curl -fsSL <url>/install.sh | sudo DOMAIN=example.com bash
#
# What it does (and does not do):
#   * installs Docker if missing; runs MongoDB + the app with Docker Compose in /opt/basma-water
#   * MongoDB is not published on any host port; the app listens on 127.0.0.1:$APP_PORT only
#   * runs the test suite against a throwaway database before switching to the new version
#   * if nginx already serves ports 80/443 (e.g. another site), ADDS one site file for $DOMAIN and
#     reloads nginx only after `nginx -t` passes — other sites' config is never edited
#   * gets a Let's Encrypt certificate for $DOMAIN when it resolves to this server
#   * stops without changing the web server if something other than nginx owns port 80
set -Eeuo pipefail

SRC_URL="${SRC_URL:-__SRC_URL__}"        # a .tgz, or a base URL holding bundle.part.1 … bundle.part.N
SRC_PARTS="${SRC_PARTS:-__SRC_PARTS__}"  # N for a text bundle; empty = plain .tgz at SRC_URL
SRC_SHA256="${SRC_SHA256:-__SRC_SHA256__}"
APP_DIR="${APP_DIR:-/opt/basma-water}"
APP_PORT="${APP_PORT:-3100}"
DOMAIN="${DOMAIN:-$(hostname -f 2>/dev/null || hostname)}"
CERT_EMAIL="${CERT_EMAIL:-}"
SITE_NAME="basma-water"

say()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31mxx %s\033[0m\n' "$*" >&2; exit 1; }
trap 'die "failed at line $LINENO — nothing else was changed after this point"' ERR

[ "$(id -u)" -eq 0 ] || die "run as root (sudo)"
if command -v kubelet >/dev/null 2>&1 || [ -f /etc/kubernetes/admin.conf ]; then
  die "this is a Kubernetes node — use deploy/k8s/deploy.sh instead"
fi
. /etc/os-release
[ "${ID:-}" = "ubuntu" ] || [ "${ID:-}" = "debian" ] || warn "tested on Ubuntu; this is ${PRETTY_NAME:-unknown}"
grep -Eq '^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' <<<"$DOMAIN" || die "DOMAIN looks wrong: '$DOMAIN'"

say "Basma Water → https://$DOMAIN (app on 127.0.0.1:$APP_PORT, files in $APP_DIR)"

# ---------- 1. Docker ----------
if ! command -v docker >/dev/null 2>&1; then
  say "Installing Docker (get.docker.com)"
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || die "docker compose plugin missing — install docker-compose-plugin"
systemctl enable --now docker >/dev/null 2>&1 || true

# ---------- 2. Port check ----------
if grep -q LISTEN <<<"$(ss -ltn "sport = :$APP_PORT")"; then
  if ! grep -q '^basma-water-app' <<<"$(docker ps --format '{{.Names}}')"; then
    die "port $APP_PORT is already used by something else — rerun with APP_PORT=<free port>"
  fi
fi

# ---------- 3. Code ----------
say "Downloading the app"
TMP="$(mktemp -d)"
if [ -n "$SRC_PARTS" ] && [ "${SRC_PARTS#__}" = "$SRC_PARTS" ]; then
  : > "$TMP/bundle.sh"
  for n in $(seq 1 "$SRC_PARTS"); do curl -fsSL "$SRC_URL/bundle.part.$n" >> "$TMP/bundle.sh"; done
  if [ -n "$SRC_SHA256" ] && [ "${SRC_SHA256#__}" = "$SRC_SHA256" ]; then
    echo "$SRC_SHA256  $TMP/bundle.sh" | sha256sum -c - >/dev/null || die "download checksum mismatch"
  fi
  mkdir -p "$TMP/basma-water"
  (cd "$TMP/basma-water" && bash "$TMP/bundle.sh")
  rm -f "$TMP/bundle.sh"
else
  curl -fsSL "$SRC_URL" -o "$TMP/src.tgz"
  if [ -n "$SRC_SHA256" ] && [ "${SRC_SHA256#__}" = "$SRC_SHA256" ]; then
    echo "$SRC_SHA256  $TMP/src.tgz" | sha256sum -c - >/dev/null || die "download checksum mismatch"
  fi
  tar -xzf "$TMP/src.tgz" -C "$TMP"
  rm -f "$TMP/src.tgz"
fi
mkdir -p "$APP_DIR"
SRC_DIR="$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1)"
[ -f "$SRC_DIR/docker-compose.yml" ] || die "archive does not look like the Basma Water app"
# replace code, keep .env
find "$APP_DIR" -mindepth 1 -maxdepth 1 ! -name .env -exec rm -rf {} +
cp -a "$SRC_DIR"/. "$APP_DIR"/
rm -rf "$TMP"
cd "$APP_DIR"

if [ ! -f .env ]; then
  say "Creating $APP_DIR/.env (secrets stay on this server)"
  umask 077
  cat > .env <<ENV
NODE_ENV=production
JWT_SECRET=$(openssl rand -hex 48)
APP_PORT=$APP_PORT
ENV
fi
chmod 600 .env
grep -q '^APP_PORT=' .env || echo "APP_PORT=$APP_PORT" >> .env
export APP_PORT

# ---------- 4. Build, database, tests ----------
say "Building the app image"
docker compose build app

say "Starting MongoDB"
docker compose up -d mongo
for i in $(seq 1 30); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' basma-water-mongo-1 2>/dev/null)" = "healthy" ] && break
  sleep 3
  [ "$i" -eq 30 ] && die "MongoDB did not become healthy — check: docker compose logs mongo"
done

say "Running tests against a throwaway database (basma_test)"
docker compose run --rm --no-deps -e TEST_MONGO_URL="mongodb://mongo:27017/basma_test?replicaSet=rs0" app \
  node --test server/test/api.test.js || die "tests failed — the running version (if any) was left untouched"

say "Starting the app"
docker compose up -d app
for i in $(seq 1 30); do
  curl -fsS "http://127.0.0.1:$APP_PORT/api/health" >/dev/null 2>&1 && break
  sleep 2
  [ "$i" -eq 30 ] && die "app did not answer on 127.0.0.1:$APP_PORT — check: docker compose logs app"
done
echo "app is up on 127.0.0.1:$APP_PORT"

# ---------- 5. Reverse proxy ----------
OWNER80="$(ss -ltnpH 'sport = :80' 2>/dev/null | grep -o 'users:(("[^"]*"' | head -1 | cut -d'"' -f2 || true)"
NGINX_OK=0
if [ -z "$OWNER80" ]; then
  say "Nothing listens on port 80 — installing nginx"
  apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nginx
  NGINX_OK=1
elif [ "$OWNER80" = "nginx" ]; then
  NGINX_OK=1
else
  warn "Port 80 is served by '$OWNER80', not nginx. The web server was NOT changed."
  warn "Point $DOMAIN at http://127.0.0.1:$APP_PORT in that proxy (keep the Host header and X-Forwarded-Proto)."
fi

if [ "$NGINX_OK" = 1 ]; then
  if [ -d /etc/nginx/sites-available ]; then CONF="/etc/nginx/sites-available/$SITE_NAME.conf"; LINK="/etc/nginx/sites-enabled/$SITE_NAME.conf"
  else CONF="/etc/nginx/conf.d/$SITE_NAME.conf"; LINK=""; fi
  OTHER_SITES="$(grep -RIlE "server_name[^;]*[[:space:]]${DOMAIN//./\\.}([[:space:]]|;)" /etc/nginx 2>/dev/null | grep -v "$SITE_NAME.conf" || true)"
  if [ -n "$OTHER_SITES" ]; then
    echo "$OTHER_SITES"
    die "$DOMAIN is already configured in another nginx site — refusing to touch it"
  fi
  say "Adding nginx site $CONF"
  BACKUP=""
  [ -f "$CONF" ] && BACKUP="$(mktemp)" && cp "$CONF" "$BACKUP"
  if [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ] && grep -q "ssl_certificate" "$CONF" 2>/dev/null; then
    : # certbot already manages this file; keep it
  else
    cat > "$CONF" <<NGINX
# Basma Water — added by deploy/install.sh
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;
    client_max_body_size 6m;

    location / {
        proxy_pass http://127.0.0.1:$APP_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 60s;
    }
}
NGINX
  fi
  [ -n "$LINK" ] && ln -sf "$CONF" "$LINK"
  if ! nginx -t >/dev/null 2>&1; then
    if [ -n "$BACKUP" ]; then cp "$BACKUP" "$CONF"; else rm -f "$CONF"; [ -n "$LINK" ] && rm -f "$LINK"; fi
    nginx -t || true
    die "nginx config test failed — Basma's site file was removed, nginx was not reloaded"
  fi
  systemctl reload nginx

  # ---------- 6. HTTPS ----------
  SERVER_IPS="$(hostname -I 2>/dev/null || true)"
  RESOLVED="$(getent ahostsv4 "$DOMAIN" | awk '{print $1; exit}' || true)"
  if [ -n "$RESOLVED" ] && [[ " $SERVER_IPS " == *" $RESOLVED "* ]]; then
    if ! command -v certbot >/dev/null 2>&1; then
      say "Installing certbot"
      apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq certbot python3-certbot-nginx
    fi
    say "Requesting a certificate for $DOMAIN"
    if [ -n "$CERT_EMAIL" ]; then EMAIL_ARG=(-m "$CERT_EMAIL"); else EMAIL_ARG=(--register-unsafely-without-email); fi
    certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect "${EMAIL_ARG[@]}" --cert-name "$DOMAIN" \
      || warn "certbot failed — the site works on http://$DOMAIN; rerun the installer to retry"
  else
    warn "$DOMAIN does not resolve to this server yet ($RESOLVED); skipped HTTPS. Rerun after DNS points here."
  fi
fi

# ---------- 7. First admin ----------
HAS_ADMIN="$(docker compose exec -T app node -e "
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
  docker compose exec -T -e ADMIN_NAME="$ADMIN_NAME" -e ADMIN_PHONE="$ADMIN_PHONE" -e ADMIN_PASSWORD="$ADMIN_PASSWORD" \
    app node server/scripts/create-admin.js
  unset ADMIN_PASSWORD
elif [ "$HAS_ADMIN" != "yes" ]; then
  warn "No admin yet. Create one: cd $APP_DIR && docker compose exec app node server/scripts/create-admin.js \"Name\" 05XXXXXXXX 'password'"
fi

say "Done"
echo "  App:      http(s)://$DOMAIN"
echo "  Files:    $APP_DIR   (secrets in $APP_DIR/.env)"
echo "  Logs:     cd $APP_DIR && docker compose logs -f app"
echo "  Update:   rerun the same install command"
