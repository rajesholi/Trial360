#!/bin/bash
# Trial360 OS — Pre-Commit Check. Run from the repo root: bash scripts/pre-commit-check.sh
echo "=== Trial360 OS Pre-Commit Check ==="
PASS=true

echo "1. Build check..."
# Cron routes create the service client at import, so the local build needs a placeholder key.
BUILD=$(SUPABASE_SERVICE_ROLE_KEY="${SUPABASE_SERVICE_ROLE_KEY:-placeholder}" npm run build 2>&1)
BUILD_EXIT=$?
if [ $BUILD_EXIT -ne 0 ]; then
  echo "❌ FAIL: Build errors"
  echo "$BUILD" | tail -20
  PASS=false
else
  echo "✅ PASS: Build clean"
fi

echo "2. No browser dialogs..."
# Fix 7: bare alert( / confirm( / prompt( too, not only window.*. A call to a component's own function of that
# name (e.g. `async function confirm()` in a signing dialog) is allowed.
DIALOGS=$(grep -rnE "(^|[^.a-zA-Z_])(alert|confirm|prompt)\(|window\.(alert|confirm|prompt)\(" app/ lib/ --include="*.tsx" --include="*.ts" \
  | grep -vE "function (alert|confirm|prompt)\(" \
  | while IFS=: read -r file line rest; do
      name=$(echo "$rest" | grep -oE "(alert|confirm|prompt)\(" | head -1 | tr -d '(')
      grep -qE "function $name\(" "$file" || echo "$file:$line:$rest"
    done)
if [ -n "$DIALOGS" ]; then
  echo "$DIALOGS" | cut -c1-200
  echo "❌ FAIL: Found a browser dialog (alert/confirm/prompt) — show it on the page instead"
  PASS=false
else
  echo "✅ PASS"
fi

echo "3. Site360 agent isolation..."
if grep -rn "\.from([\"']demo_requests[\"'])" app/site360/ --include="*.tsx" 2>/dev/null; then
  echo "❌ FAIL: Site360 reading from demo_requests"
  PASS=false
else
  echo "✅ PASS"
fi

echo "4. ISF agent isolation..."
if grep -rni "\.from([\"']documents[\"'])" app/site360/isf/ --include="*.tsx" 2>/dev/null; then
  echo "❌ FAIL: ISF reading from documents"
  PASS=false
else
  echo "✅ PASS"
fi

echo "5. No className in page files..."
# Tabler icon-font classes (className="ti ti-...") are allowed; anything else is Tailwind.
if grep -n "className=" app/platform/page.tsx app/site360/page.tsx 2>/dev/null | grep -v "className=[\"{\`]*ti "; then
  echo "❌ FAIL: Tailwind className in inline-style page"
  PASS=false
else
  echo "✅ PASS"
fi

echo "6. Document Intake not bypassed..."
if grep -n "from([\"']documents[\"'])\.insert" app/platform/page.tsx 2>/dev/null; then
  echo "⚠ WARNING: Direct documents insert — new documents should go through Document Intake first"
fi

echo "7. Due-diligence answers match the evidence (Part 32)..."
if ! node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/trust-check.mjs > /tmp/trust-check.out 2>&1; then
  echo "❌ FAIL: An answer in docs/trust/question-bank.csv claims more than the evidence supports"
  grep ERROR /tmp/trust-check.out
  PASS=false
else
  echo "✅ PASS: $(tail -1 /tmp/trust-check.out)"
fi

# SOP-007 §9 / Fix 10: no known high or critical vulnerability in runtime dependencies.
echo "8. Runtime dependencies have no high or critical advisories..."
if ! npm audit --omit=dev --audit-level=high > /tmp/npm-audit.out 2>&1; then
  if grep -q "vulnerabilit" /tmp/npm-audit.out; then
    echo "❌ FAIL: npm audit found high or critical advisories (fix them, or record the reason under SOP-007)"
    grep -E "^[a-z@].*|Severity" /tmp/npm-audit.out | head -20
    PASS=false
  else
    echo "⚠️  npm audit could not run (offline?): run it before pushing"
  fi
else
  echo "✅ PASS"
fi

if [ "$PASS" = true ]; then
  echo "=== ALL CHECKS PASSED ==="
  exit 0
else
  echo "=== CHECKS FAILED — fix before pushing ==="
  exit 1
fi
