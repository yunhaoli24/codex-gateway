#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project_dir="$(cd "$script_dir/../.." && pwd)"
compose_file="$script_dir/docker-compose.yml"
project_name="${E2E_COMPOSE_PROJECT_NAME:-codex-gateway-e2e}"
compose=(docker compose --ansi never --progress quiet -p "$project_name" -f "$compose_file")
summary_file="$project_dir/test-results/e2e-summary.txt"
mkdir -p "$project_dir/test-results"
printf 'E2E started: %s\n' "$(date -Is)" >"$summary_file"

if [ "${1:-}" = "--turn" ]; then
  export E2E_CODEX_TURN=1
  shift
fi

if [ "${1:-}" = "--" ]; then
  shift
fi

export E2E_UID="${E2E_UID:-12345}"
export E2E_GID="${E2E_GID:-12345}"
export E2E_CODEX_HOME="${E2E_CODEX_HOME:-$HOME/.codex}"
# Keep the MFA fixture on the same Codex version as the application protocol gate. The dedicated
# legacy fixtures own upgrade coverage; mixing a 130 MB upgrade into the MFA browser flow makes
# authentication timing depend on installation work that the test is not exercising.
export E2E_SUPPORTED_CODEX_VERSION="$(
  node --experimental-strip-types --input-type=module -e \
    "import('./server/utils/gateway/infra/codex/codex-version.ts').then(({ SUPPORTED_CODEX_VERSION }) => process.stdout.write(SUPPORTED_CODEX_VERSION))"
)"

cleanup() {
  local status=$?
  printf 'E2E exit code: %s\n' "$status" >>"$summary_file"
  if [ "$status" -ne 0 ]; then
    "${compose[@]}" logs --no-color \
      gateway-under-test ssh-target ssh-target-legacy-node ssh-target-npm-codex \
      ssh-target-mfa >&2 || true
  fi
  "${compose[@]}" down --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT

"${compose[@]}" build --quiet \
  build-runner ssh-target ssh-target-legacy-node ssh-target-npm-codex ssh-target-mfa
# Build, application server, and browser runner use separate 2 GiB cgroups. Sharing only the
# gateway network namespace preserves the production-like nip.io subdomain routing used by browser
# preview tests without coupling process memory.
"${compose[@]}" run --rm build-runner \
  bash -lc 'rm -rf .output .nuxt .data-e2e/* /e2e-output/* && pnpm exec nuxt build --logLevel=silent --extends ./tests/e2e/nuxt-layer && cp -a .output/. /e2e-output/ && node scripts/create-user.mjs "$E2E_GATEWAY_USERNAME" "$E2E_GATEWAY_PASSWORD"'
"${compose[@]}" up -d --wait \
  gateway-under-test browser-preview-ingress
"${compose[@]}" run --rm test-runner \
  bash -lc 'pnpm exec playwright test --reporter=line "$@" | tee /workspace/codex-gateway/test-results/e2e-live.log; status=${PIPESTATUS[0]}; printf "Playwright exit code: %s\\n" "$status" >> /workspace/codex-gateway/test-results/e2e-summary.txt; exit "$status"' \
  e2e "$@"
