#!/usr/bin/env bash
# Pushes the commit a workflow just made, on top of whatever other jobs pushed meanwhile.
# If two jobs changed the same file (e.g. data/feed.xml), this job's version wins, then the feed is rebuilt
# from both jobs' data. Exits 1 if it still cannot push, so lost results never look like a success.
set -u
for i in 1 2 3 4 5 6; do
  if git pull --rebase -q -X theirs; then
    if [ -f tools/feed.mjs ] && [ -f data/feed.xml ]; then
      node tools/feed.mjs
      if ! git diff --quiet -- data/feed.xml; then git add data/feed.xml && git commit -qm "Rebuild feed"; fi
    fi
    git push -q && exit 0
  else
    git rebase --abort 2>/dev/null
  fi
  sleep $((i * 5))
done
echo "::error::Could not push the results after 6 tries"
exit 1
