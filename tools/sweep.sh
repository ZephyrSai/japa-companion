#!/bin/bash
# usage: tools/sweep.sh <clipDir> '<tuneJSON>' ['<tuneJSON>' ...]  — runs variants in parallel, prints totals
CLIPS="$1"; shift
SCEN="${SCEN:-fluent,noisy15,noisy,noisy-ataxic,distract,ataxic,distract-ataxic}"
i=0
for t in "$@"; do
  ( r=$(node "$(dirname "$0")/eval.mjs" "$CLIPS" --scen "$SCEN" -q --tune "$t" $EXTRA 2>&1 | tail -1); echo "$t => $r" ) &
  i=$((i+1))
done
wait
