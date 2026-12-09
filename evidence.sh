#!/usr/bin/env bash
# Runs every capability we have not yet shown, and saves the evidence in ./evidence
# Usage:  bash evidence.sh            (exact tests only, no AI tokens)
#         WITH_AI=1 bash evidence.sh  (also runs the 3 AI-step tests twice, about 30k tokens)
#         WITH_AI=1 EXPLORE=1 bash evidence.sh  (also a 3-step explore, about 150k tokens)
set -u
cd "$(dirname "$0")"
export OWNER_PASSWORD="${OWNER_PASSWORD:-ledger123}"
OUT=evidence; rm -rf "$OUT" .e2e/results; mkdir -p "$OUT"
R="--reporter list,markdown,junit"

stage() {  # stage <folder> <title> <command...>
  local dir="$OUT/$1" title="$2"; shift 2
  mkdir -p "$dir"; echo; echo "=== $title"
  "$@" 2>&1 | tee "$dir/console.txt"
  cp .e2e/summary.md "$dir/summary.md" 2>/dev/null
  cp .e2e/report.json "$dir/report.json" 2>/dev/null
  cp .e2e/junit.xml "$dir/junit.xml" 2>/dev/null
  cp -r .e2e/results "$dir/results" 2>/dev/null
  rm -rf .e2e/results
}

stage 01-first-run-and-baselines "1. Capabilities: first run writes the screenshot baselines" \
  npx e2e run --tag capabilities --update-snapshots --trace on $R
stage 02-second-run "2. Same tests again: screenshots must now match (phone layout is expected to fail)" \
  npx e2e run --tag capabilities --trace on $R
cp public/styles.css "$OUT/styles.before-fix.css"
cat phone-fix.css >> public/styles.css
stage 03-after-fix "3. After the one-block CSS fix" npx e2e run --tag capabilities --trace on $R
stage 04-repeat "4. Stability: every capability test 3 times" npx e2e run --tag capabilities --repeat-each 3 $R
stage 05-selection "5. Selection by tag, then by name" bash -c 'npx e2e list --tag capabilities; npx e2e list --grep "phone"; npx e2e list --exclude-tag capabilities --tag ai'
stage 06-full-suite "6. The whole exact suite" npx e2e run --exclude-tag ai $R
if [ "${WITH_AI:-0}" = "1" ]; then
  stage 07-ai-first "7. AI steps, first run (uses tokens)" npx e2e run --tag ai --debug $R
  stage 08-ai-second "8. AI steps, second run (cache replays free)" npx e2e run --tag ai --debug $R
  npx e2e cache stats > "$OUT/08-ai-second/cache-stats.txt" 2>&1
fi
if [ "${EXPLORE:-0}" = "1" ]; then
  stage 09-explore "9. Explore: the AI tests the app on its own (3 steps)" \
    npx e2e explore --session owner --max-steps 3 "Review the invoice list and a single invoice on this invoicing app. Report anything wrong, confusing or inconsistent." 
fi
mkdir -p "$OUT/snapshots"; cp tests/*-snapshots/*.png "$OUT/snapshots/" 2>/dev/null
zip -qr evidence.zip "$OUT" tests/*-snapshots 2>/dev/null
echo; echo "Done. Send me: $(pwd)/evidence.zip"
