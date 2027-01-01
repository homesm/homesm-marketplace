#!/bin/sh
# Checks the whole repository. Run from anywhere:
#
#   sh tools/check.sh
#
# 1. the tools' own tests: the item check and the app check refuse what they
#    must, the robot's answers, the pull request's check and its summary, the
#    build and its record, the apps, and the whole
#    marketplace: this repository's workflows, run against a stand-in for GitHub, from a
#    form to the published branch (some minutes: tools/local-marketplace.mjs
#    tells the same story and leaves its folders);
# 2. the pinned copy of HomeSM's contracts, compared with the main project
#    when it is beside this repository (HOMESM_TREE, or ../homesm);
# 3. every item;
# 4. the published folder, built twice with the same time and compared byte
#    for byte, and once more as the publishing after it: no version moves;
# 5. the built folder: the catalogue against HomeSM's schemas, every
#    item's file against the catalogue and opened as the archive it is, the
#    record;
# 6. the same check on a copy with one item file changed: it must fail;
# 7. the rules for the whole repository (tools/check-rules.mjs);
# 8. the workflow files and the shell scripts, linted.
#
# It needs nothing but this repository, git and bash: no other repository and
# no token. It leaves the published folder in out/site.
#
# Steps 1 to 7 run with Node.js 24 or later. Where it is not installed, or
# with CHECK_IN_DOCKER=1, they run in Docker, in the image named below. Step 8
# always runs in Docker and is passed over, with a line that says so, where
# Docker is not installed.
#
# Containers are named <prefix><step>-<process id> and removed when they end;
# CHECK_PREFIX changes the prefix on a machine that shares its Docker.
set -eu
cd "$(dirname "$0")/.."

NODE_IMAGE=node:24.22.3-alpine3.24
ACTIONLINT_IMAGE=rhysd/actionlint:1.7.12
prefix="${CHECK_PREFIX:-pf-market-}"

# The time the check's catalogue says it was made: 2026-09-21T14:13:20Z. It is
# fixed, so that two builds are the same and nothing depends on the day.
ISSUED=1790000000

steps() {
    # The two packages the tools use, exactly as the lock file names them.
    if [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
        npm ci --no-audit --no-fund --silent --ignore-scripts
    fi

    # Through npm, so that the command a contributor types is the one checked.
    echo "== Tests of the tools"
    npm test --silent

    echo "== The pinned contracts"
    node tools/pin-contracts.mjs --check

    echo "== Items"
    node tools/check-items.mjs

    echo "== Published folder, built twice with the same time"
    rm -rf out/site out/site-again out/site-next
    node tools/build-site.mjs --issued "$ISSUED" --first
    node tools/build-site.mjs --issued "$ISSUED" --first --out out/site-again > /dev/null
    diff -r out/site out/site-again
    rm -rf out/site-again
    echo "The two builds are the same, byte for byte"
    # The publishing after it, from the record of this one: nothing changed,
    # so no version moves and the record is the same.
    node tools/build-site.mjs --issued "$((ISSUED + 3600))" --published out/site --out out/site-next > /dev/null
    cmp out/site/record.json out/site-next/record.json
    rm -rf out/site-next
    echo "A second publishing of the same items moves no version"

    # An item's file is a tar archive that any tar reads: the manifest first,
    # then the files it lists.
    first=$(find out/site/items -type f -name '*.tar' | sort | head -n 1)
    listed=$(tar -tf "$first" | tr '\n' ' ')
    case "$listed" in
        "manifest.json "?*) echo "tar lists $first: $listed" ;;
        *)
            echo "check.sh: tar does not list $first as an item's file: $listed" >&2
            exit 1
            ;;
    esac

    echo "== Built folder: schemas, labels, files, record"
    node tools/check-site.mjs

    echo "== A changed item file is found"
    rm -rf out/site-changed
    cp -R out/site out/site-changed
    changed=$(find out/site-changed/items -type f | sort | head -n 1)
    printf 'x' >> "$changed"
    if node tools/check-site.mjs --site out/site-changed > out/site-changed.log 2>&1; then
        echo "check.sh: the check of the built folder passed although $changed was changed" >&2
        exit 1
    fi
    # It failed for that file, and for nothing else.
    grep -F "${changed#out/site-changed/}: its SHA-256 is" out/site-changed.log
    grep -q "^out/site-changed: 1 problem(s)$" out/site-changed.log
    rm -rf out/site-changed out/site-changed.log

    echo "== Rules"
    node tools/check-rules.mjs
}

# Inside the container: the steps, and nothing else.
if [ "${1:-}" = "--steps" ]; then
    steps
    exit 0
fi

have_docker=false
if command -v docker >/dev/null 2>&1; then have_docker=true; fi

# A folder's full path as Docker wants it: on Windows the drive form.
full() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }

node24=false
if command -v node >/dev/null 2>&1 && node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
    node24=true
fi

if [ "$node24" = true ] && [ -z "${CHECK_IN_DOCKER:-}" ]; then
    steps
elif [ "$have_docker" = true ]; then
    # On Linux the files the container writes belong to whoever runs the check.
    user=""
    case "$(uname -s)" in
        MINGW* | MSYS* | CYGWIN*) ;;
        *) user="--user $(id -u):$(id -g)" ;;
    esac
    echo "== Node.js 24 in Docker ($NODE_IMAGE)"
    # The tests make repositories of their own and run the workflows' scripts:
    # the image brings neither git nor bash.
    # shellcheck disable=SC2086  # $user is empty or two words
    MSYS_NO_PATHCONV=1 docker run --rm --name "${prefix}check-$$" $user \
        -e HOME=/tmp \
        -v "$(full .):/work" \
        -w /work "$NODE_IMAGE" sh -c 'command -v git >/dev/null 2>&1 && command -v bash >/dev/null 2>&1 || apk add --no-cache --quiet git bash; sh tools/check.sh --steps'
else
    echo "check.sh: Node.js 24 or Docker is needed, and neither was found" >&2
    exit 1
fi

echo "== Workflows and scripts"
if [ "$have_docker" = true ]; then
    MSYS_NO_PATHCONV=1 docker run --rm --name "${prefix}actionlint-$$" \
        -v "$(full .):/repo:ro" -w /repo "$ACTIONLINT_IMAGE" -color
    MSYS_NO_PATHCONV=1 docker run --rm --name "${prefix}shellcheck-$$" \
        -v "$(full .):/repo:ro" -w /repo --entrypoint shellcheck "$ACTIONLINT_IMAGE" tools/check.sh tools/publish-branch.sh tools/publish-community.sh tools/answer.sh tools/fetch-published.sh
    echo "actionlint and shellcheck found nothing"
else
    echo "Docker was not found: the workflow files were parsed (step 7), not linted"
fi

echo "== The check passed"
