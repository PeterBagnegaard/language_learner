#!/usr/bin/env bash

set -Eeuo pipefail

repository_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repository_dir"

if [[ $# -gt 1 || ( $# -eq 1 && "$1" != "--open" ) ]]; then
  echo "Usage: $0 [--open]" >&2
  exit 2
fi

if [[ ! -f .env ]]; then
  echo "Missing .env. Create it with: cp .env.example .env" >&2
  exit 1
fi

for command_name in docker pnpm; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Missing required command: $command_name" >&2
    exit 1
  fi
done

if ! docker info >/dev/null 2>&1; then
  if command -v colima >/dev/null 2>&1; then
    echo "Starting Colima..."
    colima start
  else
    echo "Docker is not running. Start Docker Desktop or Colima, then retry." >&2
    exit 1
  fi
fi

if docker compose version >/dev/null 2>&1; then
  compose=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  compose=(docker-compose)
else
  echo "Docker Compose is not available." >&2
  exit 1
fi

echo "Starting PostgreSQL and MinIO..."
"${compose[@]}" -f infrastructure/compose.yaml up -d

echo "Applying database migrations..."
pnpm db:migrate

echo
echo "Local pages:"
echo "  Home:                 http://localhost:3000/"
echo "  Start a conversation: http://localhost:3000/practice"
echo "  Evaluation inspector: http://localhost:3000/evaluation-inspector"
echo "  API health:           http://localhost:3001/health"
echo "  MinIO console:        http://localhost:9001"
echo
echo "Starting web, API, and evaluation worker. Press Ctrl-C to stop the app processes."
echo "PostgreSQL and MinIO will keep running for the next launch."

if [[ "${1:-}" == "--open" ]]; then
  if command -v open >/dev/null 2>&1; then
    (sleep 2; open http://localhost:3000/ http://localhost:3000/practice) &
  else
    echo "The --open option is only supported when the macOS 'open' command is available."
  fi
fi

exec pnpm dev
