#!/usr/bin/env bash
# One-time setup for the worker, checker and proxy on a fresh Ubuntu 24.04 VM (Oracle A1, aarch64).
# Safe to run again. Usage: bash deploy/setup-vm.sh [branch]   (default: main)
set -euo pipefail

main() {
  local branch="${1:-main}"
  local dir="$HOME/trustguard"
  local repo="https://github.com/Yash150406/TrustGuard.git"

  # Docker Engine and the compose plugin from Docker's apt repo (Ubuntu's own is older than the 28 we need).
  if ! dpkg -s docker-ce docker-compose-plugin >/dev/null 2>&1; then
    # No prompts, including needrestart's "restart services?" dialog.
    apt_get() { sudo DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get -yq "$@"; }
    apt_get update
    apt_get install ca-certificates curl git
    sudo install -m 0755 -d /etc/apt/keyrings
    sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    sudo chmod a+r /etc/apt/keyrings/docker.asc
    sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Signed-By: /etc/apt/keyrings/docker.asc
EOF
    apt_get update
    apt_get install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  fi
  sudo systemctl enable --now docker
  # Takes effect at the next login; this script uses sudo for docker meanwhile.
  sudo usermod -aG docker "$USER"

  # 2 GB of swap if there is none, so a big build doesn't run out of memory.
  if [ -z "$(swapon --show --noheadings)" ]; then
    [ -f /swapfile ] || sudo fallocate -l 2G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile >/dev/null
    sudo swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  fi

  # Clone or update. init + fetch also works when .env was copied into the folder first.
  if [ ! -d "$dir/.git" ]; then
    git init -q "$dir"
    git -C "$dir" remote add origin "$repo"
  fi
  git -C "$dir" fetch -q origin "$branch"
  git -C "$dir" checkout -q -B "$branch" "origin/$branch"
  cd "$dir"

  # Never print .env, only check for it.
  if [ ! -f .env ] || ! grep -q '^DATABASE_URL=.' .env; then
    echo "Missing $dir/.env with DATABASE_URL. It needs:" >&2
    echo "  DATABASE_URL=...           required (Supabase transaction pooler string)" >&2
    echo "  VIRUSTOTAL_API_KEY=...     optional" >&2
    echo "  SAFE_BROWSING_API_KEY=...  optional" >&2
    echo "  URLHAUS_AUTH_KEY=...       optional" >&2
    echo "See docs/environment.md. Copy it in, then run this again." >&2
    exit 1
  fi
  chmod 600 .env

  sudo docker compose up -d --build

  # The build is done by now; wait for all three to say they're ready.
  local deadline=$((SECONDS + 600)) logs
  while :; do
    logs="$(sudo docker compose logs --no-color 2>/dev/null)"
    if grep -q "worker ready" <<<"$logs" && grep -q "checker ready" <<<"$logs" &&
      grep -q "proxy ready" <<<"$logs"; then
      echo "OK: worker, checker and proxy are running."
      return
    fi
    if [ "$SECONDS" -ge "$deadline" ]; then
      sudo docker compose ps >&2
      echo "FAILED: not all services said ready within 10 minutes. See: docker compose logs" >&2
      exit 1
    fi
    sleep 5
  done
}

# Wrapped in main so bash reads the whole file before git can change it.
main "$@"
