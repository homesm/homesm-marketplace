#!/bin/sh
# Fetches the content of one of this repository's two branches of data into a
# folder outside the checkout: "published", the folder that was published
# before, for its record (record.json), or "community", what everyone shared.
#
#   sh tools/fetch-published.sh <remote> <folder> [<branch>]
#
#   <remote>  the repository: a git remote's address.
#   <folder>  where the branch's content is put. It does not exist yet, or
#             is empty: nothing that lay there before is ever read as the
#             record.
#   <branch>  "published" when left out.
#
# It first asks the repository whether the branch exists, and tells the two
# answers apart:
#
#   exit 0  the branch exists, and <folder> holds its content; of "published",
#           with record.json;
#   exit 3  the repository answered, and it has no such branch: nothing was
#           published, or shared, yet;
#   exit 1  anything else: the repository could not be asked, the branch could
#           not be fetched, or "published" holds no record.json.
#
# A failed fetch is never taken for "nothing was published": a build from an
# empty record would number every item 1.0.0 again, with other bytes than the
# first 1.0.0, and name every author anew. At exit 3 the record is an empty
# one, for the pull request's check and for the publishing alike.
#
# It uses git alone and writes only into <folder>.
set -eu

if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
    echo "usage: sh tools/fetch-published.sh <remote> <folder> [<branch>]" >&2
    exit 2
fi
remote=$1
folder=$2
branch=${3:-published}
if [ -e "$folder" ] && [ -n "$(ls -A "$folder" 2>/dev/null)" ]; then
    echo "fetch-published.sh: $folder is not empty; the record is read only from what this fetch puts there" >&2
    exit 2
fi

# git ls-remote --exit-code answers 2 when the repository has no such branch,
# and something else when it could not be asked.
asked=0
git ls-remote --exit-code --heads "$remote" "refs/heads/$branch" >/dev/null || asked=$?
case "$asked" in
    0) ;;
    2)
        echo "fetch-published.sh: $remote has no branch $branch yet"
        exit 3
        ;;
    *)
        echo "fetch-published.sh: $remote could not be asked for its branch $branch (git ls-remote ended with $asked)" >&2
        exit 1
        ;;
esac

mkdir -p "$folder"
git init --quiet "$folder"
if ! git -C "$folder" fetch --quiet --depth 1 "$remote" "refs/heads/$branch"; then
    echo "fetch-published.sh: the branch $branch of $remote exists and could not be fetched" >&2
    exit 1
fi
git -C "$folder" -c core.autocrlf=false checkout --quiet FETCH_HEAD
if [ "$branch" = published ] && [ ! -f "$folder/record.json" ]; then
    echo "fetch-published.sh: the branch $branch of $remote holds no record.json" >&2
    exit 1
fi
echo "fetch-published.sh: fetched $(git -C "$folder" rev-parse --short HEAD) of $branch into $folder"
