#!/bin/sh
# Publishes a built folder: makes it the whole content of the branch
# `published`, as one new commit on it. Homes read it from there.
#
#   sh tools/publish-branch.sh <built folder> <remote> [<commit>]
#
#   <built folder>  what tools/build-site.mjs made (out/site).
#   <remote>        the repository to push to: a git remote's name or address.
#   <commit>        the branch's commit whose record the folder was built from.
#                   Left out, or empty, when there was no such branch: it is
#                   made with this commit.
#
# The branch holds the published folder and nothing else, and its history is
# the history of what was published: every catalogue, and the record the
# next build numbers its versions from (record.json).
#
# The new commit follows the one the folder was built from, and the push is
# never forced: when something else was published meanwhile, git refuses it,
# and no record is overwritten by one that does not know of it.
#
# This is a step that may write to the repository, and it uses git alone: it
# runs no program of this repository and installs nothing
# (tools/check-rules.mjs holds the workflow to that). Who commits is
# GIT_AUTHOR_NAME and GIT_AUTHOR_EMAIL when they are set, else
# "homesm-marketplace".
set -eu

if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
    echo "usage: sh tools/publish-branch.sh <built folder> <remote> [<commit>]" >&2
    exit 2
fi
built=$1
remote=$2
from=${3:-}
branch=published
if [ ! -f "$built/catalogue.json" ] || [ ! -f "$built/record.json" ]; then
    echo "publish-branch.sh: $built is not a built folder: it holds no catalogue.json and record.json" >&2
    exit 2
fi
built=$(cd "$built" && pwd)

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

git init --quiet "$work/repo"
cd "$work/repo"
git config user.name "${GIT_AUTHOR_NAME:-homesm-marketplace}"
git config user.email "${GIT_AUTHOR_EMAIL:-homesm-marketplace@users.noreply.github.com}"
git config core.autocrlf false
git remote add origin "$remote"
if [ -n "$from" ]; then
    git fetch --quiet --depth 1 origin "$from"
    git checkout --quiet -b "$branch" FETCH_HEAD
    # The folder is the whole content: what it no longer holds goes.
    git rm --quiet -r --ignore-unmatch .
else
    git checkout --quiet --orphan "$branch"
fi
cp -R "$built"/. .
git add --all .
items=$(find items -type f -name '*.tar' 2>/dev/null | wc -l | tr -d ' ')
git commit --quiet --allow-empty -m "Published: $items item file(s)"
if ! git push --quiet origin "$branch:refs/heads/$branch"; then
    echo "publish-branch.sh: the branch $branch was not written. When git says that it was refused, something else was published after this folder was built" >&2
    exit 1
fi
echo "publish-branch.sh: published $(git rev-parse --short HEAD) to $branch: $items item file(s)"
