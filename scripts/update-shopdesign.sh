#!/usr/bin/env bash
# Brings this checkout up to date with GitHub (RoboticLego/ShopDesign):
#   1. pulls the latest main (fast-forward only; local edits are stashed and re-applied)
#   2. installs dependencies (npm, matching package-lock.json)
#   3. starts Postgres + storage in Docker and applies database migrations
#
#   pnpm run update:shopdesign            # or: npm run update:shopdesign
#   pnpm run update:shopdesign --skip-db  # code + dependencies only
set -euo pipefail

cd "$(dirname "$0")/.."

SKIP_DB=false
for arg in "$@"; do
  case "$arg" in
    --skip-db) SKIP_DB=true ;;
    -h|--help) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 1 ;;
  esac
done

step() { printf '\n\033[1;36m▶ %s\033[0m\n' "$1"; }

step "Pulling latest code from GitHub"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "Not a git repository: $(pwd)" >&2; exit 1; }
branch=$(git rev-parse --abbrev-ref HEAD)
before=$(git rev-parse HEAD)
git fetch origin
# --autostash keeps uncommitted edits; --ff-only refuses to create merge commits.
if ! git pull --ff-only --autostash origin "$branch"; then
  echo "Could not fast-forward '$branch' (it has diverged from origin/$branch)." >&2
  echo "Commit or rebase your work, then run this again." >&2
  exit 1
fi
after=$(git rev-parse HEAD)
if [ "$before" = "$after" ]; then
  echo "Already up to date ($(git log -1 --format='%h %s'))."
else
  echo "New commits:"
  git log --oneline "$before..$after"
fi

step "Installing dependencies"
# The repo is locked with npm (package-lock.json); pnpm install would ignore it.
npm install --no-audit --no-fund

if [ "$SKIP_DB" = true ]; then
  echo "Skipping database (--skip-db)."
elif ! docker info >/dev/null 2>&1; then
  echo "Docker is not running: skipped database update. Start Docker and run: npm run db:up && npm run migrate -w @shopdesign/api"
else
  step "Starting Postgres + storage and applying migrations"
  [ -f .env ] || { cp .env.example .env; echo "Created .env from .env.example"; }
  npm run db:up
  npm run migrate -w @shopdesign/api
fi

step "Done"
echo "Start the app with:  npm run dev:api   (and in another terminal)  npm run dev:web"
