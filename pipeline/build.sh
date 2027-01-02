#!/bin/bash
# Runs every step after fetch.py. Give the name of a step to start from there: ./build.sh match
set -e
cd "$(dirname "$0")"
go=${1:+no}
for step in fossils living split_groups complete catalogue duke dated_trees dates match graft settle place names apart layout write; do
  [ "$step" = "$1" ] && go=
  [ "$go" = no ] && continue
  echo "== $step"
  python3 "$step.py"
done
echo "== landmarks"
node landmarks.mjs
echo "== changes"
node changes.mjs
echo "== facts"
node points.mjs
python3 facts.py
echo "== dna"
python3 dna.py
echo "== virus_hosts"
python3 virus_hosts.py
echo "== search"
node everyday.mjs
node spelling.mjs
