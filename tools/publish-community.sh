#!/bin/sh
# Writes what the robot decided to the branch community, as one new commit.
#
#   sh tools/publish-community.sh <folder> <remote> [<branch>]
#
#   <folder>  what tools/robot.mjs wrote (--out).
#   <remote>  the repository to push to: a git remote's name or address.
#   <branch>  "community" when left out. It is made with its first commit when
#             it does not exist.
#
# The branch holds data and nothing else, and this script takes nothing else:
# a place outside items/<id>/<file>, authors/<id>.json and apps/<id>.json, a
# link, or another account's name on an id that has one stops it. An item's
# folder is replaced whole.
#
# The push is never forced. When the branch moved meanwhile, because another
# form was shared, the change is made again on top of it, five times at most.
#
# This is a step that may write, and it uses git alone: it runs no program of
# this repository and installs nothing. Who commits is GIT_AUTHOR_NAME and
# GIT_AUTHOR_EMAIL when they are set, else "homesm-marketplace".
#
# Exits 0 when the branch holds it, 1 when it does not, 2 when it was called
# wrongly.
set -eu

if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
    echo "usage: sh tools/publish-community.sh <folder> <remote> [<branch>]" >&2
    exit 2
fi
given=$1
remote=$2
branch=${3:-community}
# An empty folder is not handed from one job to the next, so "answers" may be
# missing; the list "edit" is always there.
if [ ! -f "$given/edit" ]; then
    echo "publish-community.sh: $given is not what tools/robot.mjs wrote" >&2
    exit 2
fi
given=$(cd "$given" && pwd)

item='[a-z0-9][a-z0-9_-]{0,38}\.[a-z][a-z0-9_]{0,63}'
places=""
if [ -d "$given/files" ]; then
    if [ -n "$(find "$given/files" ! -type f ! -type d)" ]; then
        echo "publish-community.sh: a link or another thing that is no file was given" >&2
        exit 1
    fi
    places=$(cd "$given/files" && find . -type f | sed 's|^\./||' | sort)
fi
removed=$(cat "$given/remove" 2>/dev/null || true)
if printf '%s\n' "$places" | grep . | grep -Evq "^(items/$item/[A-Za-z0-9_][A-Za-z0-9_.-]*|(authors|apps)/$item\.json)\$"; then
    echo "publish-community.sh: a place that is not one of the branch was given" >&2
    exit 1
fi
if printf '%s\n' "$removed" | grep . | grep -Evq "^$item\$"; then
    echo "publish-community.sh: what is to be removed is not an item's id" >&2
    exit 1
fi
if [ -z "$places$removed" ]; then
    echo "publish-community.sh: nothing to write"
    exit 0
fi

# The number of the account a file of authors/ or apps/ belongs to: the first "id" of an
# author's file, the "owner" of an app's repository.
account() {
    case "$1" in
        authors/*) sed -n 's/^  "id": \([0-9][0-9]*\),\{0,1\}$/\1/p' "$2/$1" | head -n 1 ;;
        *) sed -n 's/^    "owner": \([0-9][0-9]*\),\{0,1\}$/\1/p' "$2/$1" | head -n 1 ;;
    esac
}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

turn=1
while :; do
    # Each turn begins from nothing but what the repository holds now.
    cd "$work"
    rm -rf repo
    git init --quiet repo
    cd repo
    git config user.name "${GIT_AUTHOR_NAME:-homesm-marketplace}"
    git config user.email "${GIT_AUTHOR_EMAIL:-homesm-marketplace@users.noreply.github.com}"
    git config core.autocrlf false
    git remote add origin "$remote"

    # Whether the branch exists is asked first: 2 says that the repository
    # answered and has none.
    asked=0
    git ls-remote --exit-code --heads origin "refs/heads/$branch" >/dev/null || asked=$?
    case "$asked" in
        0)
            git fetch --quiet --depth 1 origin "refs/heads/$branch:refs/remotes/origin/$branch"
            git checkout --quiet -b "$branch" "origin/$branch"
            ;;
        2)
            git checkout --quiet --orphan "$branch"
            ;;
        *)
            echo "publish-community.sh: $remote could not be asked for its branch $branch (git ls-remote ended with $asked); nothing is written" >&2
            exit 1
            ;;
    esac

    for place in $places; do
        case "$place" in
            items/*)
                folder=${place%/*}
                rm -rf "$folder"
                ;;
            *)
                if [ -f "$place" ] && [ "$(account "$place" .)" != "$(account "$place" "$given/files")" ]; then
                    echo "publish-community.sh: $place belongs to another account; nothing is written" >&2
                    exit 1
                fi
                ;;
        esac
    done
    for id in $removed; do rm -rf "items/$id"; done
    for place in $places; do
        mkdir -p "${place%/*}"
        cp "$given/files/$place" "$place"
    done
    git add --all .
    if git diff --cached --quiet; then
        echo "publish-community.sh: $branch already holds this"
        exit 0
    fi
    ids=$(printf '%s\n%s\n' "$places" "$removed" | grep . | sed -E "s|^items/($item)/.*|\\1|; s|^(authors\|apps)/($item)\\.json\$|\\2|" | sort -u | head -n 5 | tr '\n' ' ')
    git commit --quiet -m "Community: ${ids% }"
    if git push --quiet origin "$branch:refs/heads/$branch" 2>/dev/null; then
        echo "publish-community.sh: wrote $(git rev-parse --short HEAD) to $branch: ${ids% }"
        exit 0
    fi
    if [ "$turn" -ge 5 ]; then
        echo "publish-community.sh: $branch could not be written in $turn tries" >&2
        exit 1
    fi
    sleep "$turn"
    turn=$((turn + 1))
done
