#!/usr/bin/env bash
set -eu
log=$(mktemp)
if "$@" >"$log" 2>&1; then
  cat "$log"
else
  cat "$log"
  while IFS= read -r line; do
    printf '::error::%s\n' "$line"
  done < <(tail -n 20 "$log")
  exit 1
fi
