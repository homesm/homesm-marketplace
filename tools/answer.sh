#!/bin/sh
# Gives the robot's answers, each in its form's own thread, and closes the
# forms that are done.
#
#   sh tools/answer.sh <folder>
#   sh tools/answer.sh --failed <number>
#
#   <folder>   what tools/robot.mjs wrote (--out).
#   --failed   says in the form <number> that the robot itself failed.
#
# REPOSITORY is this repository, <owner>/<name>; GH_TOKEN may write issues.
#
# A refusal takes the place of the robot's last answer in that thread, so that
# someone who corrects a file five times reads one answer; everything else is a
# new answer, which GitHub tells its author about.
#
# This is a step that may write. It uses GitHub's own command line alone, and
# hands it every answer as a file: no word of an answer is ever part of a
# command.
set -eu

usage() {
    echo "usage: sh tools/answer.sh <folder> | --failed <number>" >&2
    exit 2
}
[ "$#" -ge 1 ] || usage
: "${REPOSITORY:?REPOSITORY is this repository, <owner>/<name>}"
mark='<!-- homesm-robot -->'

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [ "$1" = --failed ]; then
    [ "$#" -eq 2 ] || usage
    given=$work/given
    mkdir -p "$given/answers"
    printf '%s\n**This was not checked.** Something went wrong on our side, not on yours. Edit the text above a little later, and it is checked again; if that does not help, say so here.\n' "$mark" > "$given/answers/$2.md"
    echo "$2" > "$given/edit"
    : > "$given/close"
else
    # Without an answer to give there is no folder "answers": an empty one is
    # not handed from one job to the next.
    [ "$#" -eq 1 ] && [ -f "$1/edit" ] || usage
    given=$1
fi

for file in "$given"/answers/*.md; do
    [ -f "$file" ] || continue
    number=$(basename "$file" .md)
    case "$number" in
        '' | *[!0-9]*)
            echo "answer.sh: $number is not the number of a form" >&2
            exit 1
            ;;
    esac
    last=""
    if grep -qx "$number" "$given/edit"; then
        last=$(gh api "repos/$REPOSITORY/issues/$number/comments?per_page=100" --paginate \
            --jq '.[] | select(.user.login == "github-actions[bot]" and (.body | startswith("<!-- homesm-robot -->"))) | .id' | tail -n 1)
    fi
    if [ -n "$last" ]; then
        gh api --method PATCH "repos/$REPOSITORY/issues/comments/$last" -F "body=@$file" --silent
    else
        gh api --method POST "repos/$REPOSITORY/issues/$number/comments" -F "body=@$file" --silent
    fi
    if grep -qx "$number" "$given/close"; then
        gh api --method PATCH "repos/$REPOSITORY/issues/$number" -f state=closed -f state_reason=completed --silent
    fi
    echo "answer.sh: answered in $number"
done
