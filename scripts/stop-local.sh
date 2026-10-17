#!/usr/bin/env bash
set -Eeuo pipefail
repository_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$repository_dir/scripts/local-processes.mjs" stop
