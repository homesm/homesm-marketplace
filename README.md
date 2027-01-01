# homesm-marketplace

What a person can add to a home from the Marketplace page of HomeSM: device
descriptions, recipes, cards, pages of the home screen and apps.

- **To share a device description, a recipe, a card or a page**, press **Share**
  in HomeSM, tick one box and submit. It is in the Marketplace a few minutes
  later.
- **To add an app of yours**, give the link of its GitHub repository in one
  form, once. Every release you make there is taken by itself.

[CONTRIBUTING.md](CONTRIBUTING.md) has the steps. A robot checks what is
sent and answers in the form's own thread; nobody waits for a person. HomeSM
is the program a home runs, its page is https://home-sm.com, and its
documents, the contracts among them, are at https://home-sm.com/docs/.

Who finds a mistake in a country's holidays reports it at
https://github.com/homesm/homesm/issues.

Its workflows also run on a PC, against a stand-in for GitHub
([On a PC](#on-a-pc)).

## What is here

| Path | What it holds |
|---|---|
| [`items/`](items/) | the project's own items, one folder each |
| [`publishers.json`](publishers.json) | the project's own publisher, and the GitHub accounts that maintain this repository |
| [`apps.json`](apps.json) | the repositories of the project's own apps |
| [`blocked.json`](blocked.json), [`withdrawn.json`](withdrawn.json) | the items and repositories that are blocked, and the single versions that are withdrawn, each with its reason |
| [`contracts/`](contracts/) | a pinned copy of what the checks read from HomeSM's contracts |
| [`tools/`](tools/) | the checks, the robot and the build |
| [`.github/`](.github/) | the two forms, the workflows |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | how to share something |
| [`REVIEWING.md`](REVIEWING.md) | what maintainers do: merge, block, withdraw, look at an app that waits; the two labels; the settings on GitHub |

Three branches:

| Branch | What it holds | Who writes it |
|---|---|---|
| `main` | the table above | maintainers, by pull request |
| `community` | what everyone shared: `items/<id>/<file>`, `authors/<id>.json`, `apps/<id>.json`. Data only: no tool, no workflow, no document | the robot |
| `published` | the catalogue and the data items' files, which every home reads from here ([What is published](#what-is-published)), one commit for each publishing | the workflow `publish` |

So nothing a stranger sent is ever on the branch whose tools run, and the
robot writes that one branch alone.

## How something gets in

| | A device description, a recipe, a card, a page | An app |
|---|---|---|
| The form | **Share** opens it filled in: the file's name, its text, one box | the repository's address, one box |
| Who may send it | anyone; the item is then theirs alone | the repository's owner; for an organisation's repository, anyone |
| Where the file stays | on the branch `community`, published from here | in the releases of the author's repository |
| Its id | `<login>.<name of the file>` | the manifest's: `<owner>.<name>` |
| A new version | **Share** again | a release in the repository; looked for every six hours |
| Who numbers it | the build: 1.0.0, 1.0.1, … | the author, by the release's tag `v<version>` |

The robot checks, writes the branch `community`, answers, and publishes. A form
that does not pass is answered with what to correct, line by line; the author
edits the form's text and it is checked again. A form that passed is closed.

**Whose an item is** goes by the account's permanent number, which stays when
a login changes. Another account's file under the same id is refused. A login
or an organisation that changes hands gets nothing: an app whose repository or
owner has another number than before keeps its versions and takes no new one
until a maintainer has looked ([REVIEWING.md](REVIEWING.md#an-app-that-waits)).

### What the robot checks

| Of | What |
|---|---|
| every form | the box is ticked; at most 3 forms open and 10 sent in 24 hours for one account; at most 100 items for one account; its login holds no reserved word; the id is free or the account's own; it is not blocked |
| a device description | HomeSM's schema and capability catalogue, how each value is written, and [what it may reach](#what-a-contributed-description-may-reach) |
| a recipe | HomeSM's schema and capability catalogue; that it names nothing of a home by its id; no labels, quiet hours or answers; no web request with a header |
| a card | HomeSM's schema and capability catalogue; that the file says once what it is, in the document between `<script type="application/json" id="card">` and `</script>`; at most 60 KiB ([a card is a stranger's page](#a-card-is-a-strangers-page)) |
| a page | HomeSM's schema and capability catalogue; that it names nothing of a home by its id, and uses each of its blanks; a web page only over `https` and never of the reader's own machine; at most 60 KiB ([shared pages](https://home-sm.com/docs/contracts/pages/)) |
| an app's release | the two files `homesm-app.json` and `homesm-app.tar` say the same; the file's SHA-256 and length; the manifest; the id's first half is the repository's owner; each program is a Linux program for the machine it is listed for; a version already taken still has the same file |
| every document a home reads | no half of a character (one of U+D800 to U+DFFF alone, `\ud800` in JSON): a home refuses the whole file that holds one, and would refuse the whole catalogue |
| every text a home shows | none of the words official, homesm, verified, tested, certified, and no letter that passes for another ([REVIEWING.md](REVIEWING.md#the-two-labels)) |

Nothing of an app is run here, and nobody reads its code. In a home it can do
whatever HomeSM can on that machine, and the home says so before it is
installed; a harmful one is [blocked](REVIEWING.md), which stops it in every
home ([apps](https://home-sm.com/docs/contracts/apps/)).

### A card is a stranger's page

A card is one HTML file with a script of its author's
([cards](https://home-sm.com/docs/contracts/cards/)). The check cuts its
document out of the file by the two texts it stands between and reads that
alone: nothing here runs the page, reads it as HTML, or looks for harm in its
script.

- **What holds a card is the home.** It shows a card in a sandbox of the
  browser that loads nothing and sends nothing, gives it the devices the
  person chose and no others, and takes commands from it only when its
  document says `controls`. The manifest says so before it is installed: the
  capabilities the card reads, and `controls`.
- **Its file is never served as a page.** It lies on the branch `community`,
  whose files GitHub hands out as plain text, and it is published only inside
  its item's `.tar`. The check of the published folder refuses every other file.
- **Of its texts** only those of its document are shown here: in the
  catalogue as JSON, and in a summary or an answer in a block of plain text.

## An item of the project's own

An item is the folder `items/homesm.<name>/` with its own files in it:
`<name>.device.yaml` (one to 32 device descriptions), `<name>.json` (one
recipe), `<name>.card.html` or `<name>.page.json` (one card or one page, whose
own id is the second half of the item's), and `item.json` for what the files
do not say. No subfolder, no manifest, no checksum and no version: the
build writes those. A community item is the same with one file and no
`item.json`, so its name and summary come from the file.

| `item.json`, every member optional | Meaning | When left out |
|---|---|---|
| `name`, `summary` | at most 60 and 200 characters | a description's `title`, or its maker and model; a recipe's `name` and `description`; a card's or a page's `name` and `summary` |
| `homesm` | the versions of HomeSM it works with | `">=0.1.0"` |
| `languages` | the languages its texts are in | not said |
| `replaces` | the id of an abandoned item this one takes over from | none |
| `tested_with` | what the item was tried on, each a device and its firmware | none |

A device description's id is in one item only, and so is a recipe's: a home
keeps one of each. A card's is too, so that one id means one card. A page's is
not: a home keeps pages by their items, and many people call one "Kitchen". Only the
project's own items carry the id of a description built into HomeSM
([`contracts/built-in-descriptions.json`](contracts/built-in-descriptions.json)).

An app of the project's own is a line in [`apps.json`](apps.json), the name of
its repository in the organisation `homesm`, such as `"homesm/porch-bridge"`.
Its releases are checked and taken as everyone's, and it is listed as Official
under the id `homesm.<name>`
([REVIEWING.md](REVIEWING.md#an-app-of-the-projects-own)).

## What a contributed description may reach

A description runs no code, but it tells a home which addresses to ask and
where a password goes. The check refuses one

- whose address, over `http://` or `https://`, is not exactly one setting
  the person fills in (`{host}`: text, with no default and no password
  format): a host written out, an address put together from a setting and
  other text, and by name the hub itself and loopback addresses. An Official
  item may write a host out under a home's rules (over HTTPS, a DNS name in
  lower case, a port written as digits, no setting sent there, and no
  commands: a host written out is only read); the summary names it first,
  directly under the item's heading;
- whose MQTT topic is not named by such a setting as one whole level of the
  topic (`tele/{topic}`), or holds a wildcard;
- with a setting of the password type that could go anywhere but in the
  sign-in to the address the person entered (`connection.http`'s `user`,
  `password` or `token`, or the header sign-in's `key`): in a path or a
  body, in an MQTT or a Modbus description, in the address itself, or with
  a default, which would publish a password;
- whose sign-in writes a password, a token or a key out
  (`password: "Sommer2024"`) instead of one setting the person fills in;
- whose header sign-in names a header that says how a request is carried
  (`Host`, `Content-Type`, `Cookie`, `Proxy-...`, `X-Forwarded-...` and the
  others HomeSM's contract lists), or whose key holds a line end or another
  control character;
- whose port is not a number up to 65535 or one setting that is no password;
- whose `match` mixes ways of finding in one entry (Zigbee, Matter, mDNS),
  writes a pattern of `mdns_name` or `mdns_txt` outside the module's pattern
  subset, of more than 200 instructions or not anchored in each of its
  alternatives (`^a$|^b$`, never `^a|b$`), names a generic service type such
  as `_http._tcp` without an exact TXT value or a pattern that begins with at
  least 3 fixed characters in each alternative, has more than 50 entries, or
  names a service type one of HomeSM's own modules finds its devices by, or
  a generic one with a start of a name such a module takes (`_http._tcp`
  named `tasmota…` or `shelly…`, or with no name) (`[module_service]`; the
  lists are in the pinned `contracts/mdns-services.json`); and an mDNS entry
  in a description whose host is not one setting.

Every value of the file is first held to HomeSM's rule of how a value is
written, by its letters
([HomeSM's description contract](https://home-sm.com/docs/contracts/device-descriptions/#how-a-value-is-written);
`tools/lib/written.mjs`): a text in quotes or as a block; without quotes a
number in plain decimal (`8080`, `-0.5`) or a whole number in hex (`0x0156`,
`0x` and one to eight hex digits), `true` or `false`, or a text that
begins with none of `0` to `9`, `+`, `-`, `.`, `~` and is none of `yes`,
`no`, `on`, `off`, `y`, `n`, `null`, `true`, `false` in any case; empty only
in a payload or a body; no tag, anchor, alias or merge key. What breaks it
is refused as `[schema]` with the field and one of HomeSM's four sentences.
Where only a text may stand, a number, a truth and any other value the rule
refuses (`model: 1000`, `model: 3EM`) get one sentence, that a text belongs
there: write `model: "1000"`. The check learns how a value is
written from js-yaml, which tells it where each node opens and closes in the
file's text.

This check is the first line and not the only one: a home holds every
description from the marketplace to rules of its own, whatever catalogue
offered it
([HomeSM's marketplace page](https://home-sm.com/docs/contracts/marketplace/#a-description-from-the-marketplace)).

A recipe is refused when it names a thing of a home by its id where a blank
belongs: a device, an online service or an AI model, a place, a zone, a
person (also as whom a notification goes to), a rule, a routine, a scene or
a webhook, in its rule or in a blank's default; when its rule carries labels, quiet hours, recipe answers or the
recipe it was made from; and when a web request sets a header. The summary
names each web request: its method, its path and the web service the person
picks, whose host is set up in their home.

## Codes

Every refusal of the checks begins with a code in brackets,
`[host_written_out] …`. The robot's answers leave it out and say the
sentence. Where HomeSM's own Share check refuses the same thing, the code is
HomeSM's, listed in
[HomeSM's marketplace page](https://home-sm.com/docs/contracts/marketplace/#sharing-from-the-app).
The two checks are two programs held together by the shared cases in
`contracts/share-cases/`, which both test suites run.

The codes only this repository has:

| Code | When |
|---|---|
| `use_the_form` | a pull request brings a device description, a recipe, a card or a page |
| `folder_name`, `folder_not_login`, `login_reserved` | the id is not `<login in lower case>.<name>`; not the sender's; not the id a card or a page gives itself; the login holds a reserved word |
| `not_the_author`, `id_taken`, `id_in_other_item` | another account's item; an id that is an app's or an item's already; a description's, a recipe's or a card's own id that another item holds |
| `blocked` | the item or the repository is in `blocked.json` |
| `too_many`, `catalogue_full` | the account has 100 items; the catalogue has 2,000 |
| `not_a_folder`, `not_a_file`, `not_an_item_file`, `file_name`, `manifest_in_folder`, `empty`, `item_kind`, `duplicate_description`, `item_json`, `tested_with` | an item's folder holds what it may not, or `item.json` is not what it may be |
| `maintainers_only`, `nothing_changed`, `author_unknown` | what a pull request changes, and whose it is |
| `publishers`, `record`, `withdrawn`, `manifest` | a list of this repository, the published record or a manifest the build would write does not read |
| `not_listed` | an app of the project's own whose repository is not in `apps.json` |
| `repository_gone`, `not_the_owner`, `no_release` | an app's repository is not public on GitHub; it is a person's, and another account sent the form; it has no release with `homesm-app.json` |
| `release`, `no_file`, `not_an_app`, `program`, `protocol`, `offers`, `id_owner`, `id_changed`, `replaces` | what a release holds is not what an app may be |
| `version_older`, `version_replaced` | the release's version is lower than the last one; its file is not the one that was checked under that version |
| `owner_changed`, `repository_changed`, `author_gone` | another owner or another repository stands behind the name; the author's account is not on GitHub |

## What is published

`node tools/build-site.mjs` builds `out/site/`, which is exactly what the
branch `published` holds. Homes read it there, from GitHub itself:
`https://raw.githubusercontent.com/homesm/homesm-marketplace/published/catalogue.json`,
and the files below the same address.

| File | What it is |
|---|---|
| `catalogue.json` | the one catalogue, a plain JSON file: the data items, the apps, the withdrawn versions and what is blocked |
| `items/<id>/<version>/<id>-<version>.tar` | every data item's file, and the one of the version before it. An app's stays in its author's releases |
| `record.json` | the record of everything ever published, from which the next build numbers the versions. Homes do not read it |

and nothing else: no page. The formats are HomeSM's:
[the manifest, an item's file and the catalogue](https://home-sm.com/docs/contracts/marketplace/).
A home reads the catalogue over HTTPS from this address, and takes a file only
when its SHA-256 and its length are the ones the catalogue names.

- **A home with an older catalogue** finds the file it names. GitHub keeps a
  file it handed out for up to five minutes, and a home fetches the catalogue
  first and an item's file later; so the file of the version before stays
  until the item changes again. A file that is gone, because its version was
  withdrawn, its item left, or the item changed twice since, is answered with
  404, and the home reads the catalogue again.
- **The versions of data items** come from the record. A new item is 1.0.0,
  an item that would give the same file keeps its version, any other is the
  next number. A version is never published twice with other bytes, and an id
  that was published stays its author's when the item leaves.
- **The author** is named by the login the account has now. Every six hours
  the robot asks GitHub for it, and a new login is a new version of the
  item. While an account is not on GitHub its items are left out, since a
  label must not name a login someone else can take.
- **An app** is listed with its author's repository and the versions the robot
  checked, the newest first and at most 20, each with its address, SHA-256 and
  length. A home takes an app's file only from the releases of the repository
  the catalogue names for it
  (`https://github.com/<owner>/<name>/releases/download/…`), and only one with
  exactly that SHA-256 and length.
- **What is wrong with one community item leaves that item out** and says so
  in the run's log; it never keeps the others from the homes. What is wrong
  with an item or a list of the project's own stops the build.
- **The build reads no clock and asks no service**: the same contents, the
  same folder published before and the same `--issued` give the same bytes.

## The workflows

| Workflow | When | What it does |
|---|---|---|
| [`share`](.github/workflows/share.yml) | someone sends a form, or edits it | reads the form and checks it; writes the branch `community`; answers; runs `publish` when that branch changed |
| [`releases`](.github/workflows/releases.yml) | every six hours, or by hand | the same for the linked apps' new releases, and asks for each author's login |
| [`publish`](.github/workflows/publish.yml) | a merge to `main`, as the last part of the two above, or by hand | builds and checks the published folder, and pushes it to the branch `published` |
| [`check`](.github/workflows/check.yml) | every pull request | reads it with the main branch's tools and prints a summary |

A publishing takes the branches `main` and `community` as they are when it
runs. When a run failed, someone runs it again on GitHub: it publishes what
the branches hold then, or git refuses its push because something newer is
published already.

What keeps a stranger's text from doing anything here:

- **There is no secret.** A job's token is the one GitHub makes for its run,
  with the rights the workflow's file gives that job and no others.
- **What reads it can do nothing.** The job that reads a form, a release or a
  pull request has a token that can only read. It takes the
  text from the event's file, never from the workflow's own script, and hands
  on a folder that says what is to be done.
- **What can do something does not read it.** The job that writes installs
  nothing and runs no Node program: git writes the branch `community`, which
  takes three kinds of path and nothing else, and GitHub's command line posts
  the answer.
- **An answer quotes an author's words as plain text**, in a block closed by a
  fence longer than any inside it.
- **A pull request is a maintainer's.** GitHub lets nobody else open one
  ([the repository's setting](REVIEWING.md#settings-on-github)). `check` runs
  the main branch's tools over a pull request as data and refuses one of
  anybody else, and a person looks at who opened it and what it changes before
  merging ([what the reviewer reads](REVIEWING.md#what-the-reviewer-reads)).
- [`tools/check-rules.mjs`](tools/check-rules.mjs) holds every workflow to
  this: its triggers, its rights, no secret, and no expression inside a
  script.

## Build and check

```bash
sh tools/check.sh
```

It needs this repository, git, bash and Node.js 24 or later, or Docker in
Node's place, and no token. It runs the tools' tests, compares the pinned
contracts with the main project when that is beside this repository, checks
every item, builds the published folder and checks it, holds the workflows to
the rules, and lints them.

| Command, after `npm ci` | What it does |
|---|---|
| `npm test` | the tools' own tests |
| `node tools/check-items.mjs [--reach]` | checks the project's own items; `--reach` prints what each reaches |
| `node tools/check-submission.mjs` | a pull request's check |
| `node tools/robot.mjs form`, `… releases` | what the robot decides about a form, and about the apps |
| `node tools/build-site.mjs`, `node tools/check-site.mjs` | build the published folder; check one |
| `node tools/local-marketplace.mjs --out <folder>` | the whole marketplace on this machine ([On a PC](#on-a-pc)) |
| `node tools/check-rules.mjs` | the rules for the workflows and for names |
| `node tools/pin-contracts.mjs [--check]` | makes the pinned copy of HomeSM's contracts, or compares it |

Each program says its options at the top of its file. `CHECK_IN_DOCKER=1`
runs the check's Node steps in Docker even where Node.js 24 is installed,
`CHECK_PREFIX` names its containers, and `HOMESM_TREE` is the main project's
tree (`../homesm`).

Two packages, exactly as the lock file pins them, each installed without its
scripts:

| Package | Version | What for |
|---|---|---|
| `ajv` | 8.20.0 | HomeSM's JSON schemas, read as HomeSM's own contract check reads them |
| `js-yaml` | 4.3.3 | device descriptions and the workflow files; it says where each node stands in the text |

Every limit is in [`tools/lib/policy.mjs`](tools/lib/policy.mjs).

### On a PC

```bash
node tools/local-marketplace.mjs --out ../market-try
```

makes a whole marketplace on this machine and tries it: a small server stands
in for GitHub, this checkout is its repository, and the workflows' own files
are run against both. People share a recipe, a description, a card, a page and
an app, then a new version of each, and a maintainer changes one of the
project's own items; a refused file, a stranger's update, an app with a new
owner, a replaced file and a blocked app follow. It takes some minutes, stops at the first thing that does
not come out as it should, and leaves the published folder, the branch
`community` and a page of every answer the robot gave. `npm test` tells the
same story.

`tools/marketplace-run/run.sh` in the main project runs HomeSM itself against
the same stand-in, from Share to an app that is stopped.

## Not built

- **A run on GitHub.** What only GitHub can show is in
  [REVIEWING.md](REVIEWING.md#before-it-opens).
- **The check HomeSM itself makes** when a description is loaded, a recipe
  saved, a card added or a page shared is HomeSM's own program and is not run here. Share
  makes it in the home, before the form is sent.
- **An author's own way to take an item out.** They say so in their form's
  thread, and a maintainer does it.
- **"Replaced by" in the app** for an abandoned item.
- **Looks.**

## Licence

The tools and documents of this repository are under [Apache-2.0](LICENSE),
and so are the device descriptions, the recipes, the cards and the pages in
it; the build writes it into each manifest. An app has the licence its author
gives it. That choice, and the one tick box, are confirmed with whoever advises
the project on law before the marketplace is public.
