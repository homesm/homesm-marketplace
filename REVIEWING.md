# What maintainers do

Device descriptions, recipes, cards, pages and apps get in without a person: the robot
checks them and answers ([README.md](README.md#how-something-gets-in)). What is
left for a maintainer:

| When | What |
|---|---|
| a pull request for the project's own items and apps, the tools or the lists | read it and merge it ([Who merges](#who-merges)) |
| something does harm | block it ([Blocking](#blocking)) |
| one version is bad | withdraw it ([Withdrawing a version](#withdrawing-a-version)) |
| an app's repository or owner became another one | look, and let its updates go on or not ([An app that waits](#an-app-that-waits)) |
| an author asks to have an item taken out | take it out ([Taking something out](#taking-something-out)) |

## Blocking

[`blocked.json`](blocked.json) names what is not to be in any home:

```json
[
  { "id": "octo-cat.desk_plug", "reason": "It switches plugs its home did not ask for." },
  { "repository": "octo-cat/desk-plug", "reason": "It switches plugs its home did not ask for." }
]
```

Each entry is an `id` or a `repository`, and a `reason` in English of at most
200 characters, written for the person who has it installed. Block an app by
both: the id, and the repository, which also holds for a home that added it
from its link.

After the merge it leaves the catalogue, nobody can share it again, and a
home that has it stops an app and shows the reason; it warns about a
description, a recipe, a card or a page. A home reads the catalogue once a day and when
someone opens the Marketplace.

**When it is urgent**, the owner opens the pull request, on github.com if need
be, waits for the check, and merges it without another approval, as the
branch's rule lets the owner alone do.

## Withdrawing a version

[`withdrawn.json`](withdrawn.json) names single versions:

```json
[{ "id": "octo-cat.desk_plug", "version": "1.2.0", "reason": "It loses the plug's settings." }]
```

A withdrawn version is not offered, and a home that has it shows the reason
and offers the next one. A version of an app is stopped as well. Of an app,
the version before is offered again. Of a data item only the newest version is
published, so the item leaves the catalogue until its author shares it again;
for one of the project's own, the same pull request changes its files, and the
build stops while it does not.

A home that has seen a withdrawal keeps the warning until that version is
replaced or removed, also when the entry is taken out again.

## An app that waits

An app's updates stop by themselves when the account that owns its
repository, or the repository itself, has another number than when it was
linked: it was sold, given away, or deleted and made anew by someone. What is
in the Marketplace stays. The robot says so in the form's thread, and the log
of each run of `releases` ends with the apps that wait.

- **The same owner made the repository anew** (they say so in the thread):
  start the workflow `releases` by hand with `resume` and the app's id. The
  new repository needs a release with a higher version first: the files of the
  old versions went with the old one, so the list goes on from there.
- **Someone else owns it now:** the app is not theirs, and `resume` refuses it.
  They add an app of their own under their own id. Take the old one out, or
  block it when it does harm.

## Taking something out

Start the workflow `releases` by hand with `remove` and the id. It leaves the
catalogue, homes that have it keep it, and its id stays its author's: only
they can share it again. Do it when its author asks from the account that
shared it. An organisation's app can be sent, and sent again, by anyone:
whoever asks for that one shows in its repository that it is theirs.

## An abandoned item

An item stays its author's: a home must never be offered another author's work
as an update of the old item. When an item no longer works and its author has
not answered an issue about it for 60 days, take it out. Whoever goes on with
it shares an item of their own. A description, a recipe, a card or a page may then have
the id in its file that the old one had, which is free once that has left.

## An app of the project's own

Add its repository to [`apps.json`](apps.json), which holds the names of
public repositories of the organisation `homesm` and nothing else:

```json
["homesm/porch-bridge"]
```

After the merge the next run of `releases` takes the app's newest release, and
each later one; start it by hand to have it at once. The run's log says what
was taken and why a release was not. Nobody else can list an app of `homesm`:
the robot refuses the form.

Taking the line out again takes the app out of the catalogue. When its
repository gets another name, change the line and make a new release.

## Who merges

A person merges every pull request: the project's owner, or one maintainer the
owner names. Nobody else's approval merges anything: a home takes the
catalogue as this repository publishes it, and an app's file from the releases
of the repository the catalogue names, so whoever may merge to `main` here can
offer every home an app.

**Only a maintainer opens one.** What everyone else shares comes by the form.
GitHub lets no account without write access open a pull request
([Settings on GitHub](#settings-on-github)). Should that setting ever be off,
the check `submission` refuses a pull request of anybody else, and a maintainer
closes it ([What the reviewer reads](#what-the-reviewer-reads)).

The accounts that maintain this repository are named in
[`publishers.json`](publishers.json) under `maintainers`, each by its GitHub
account's permanent number and its login. The check refuses a pull request of
an account that is not named there. Being named gives no right to merge.

A maintainer's own device description, recipe, card or page comes by the form
as well.

## What the reviewer reads

In this order:

1. **Who opened it, and GitHub's own list of changed files.** The workflow
   `check` runs from the pull request's own copy of its file, so a pull request
   that changes `.github/workflows/check.yml` can print any result and any
   summary. One that is not a maintainer's is closed, and its run is not
   started: GitHub asks for "Approve and run" before it runs anything for an
   account that is not a member of the organisation.
2. **The change itself.**
3. **The summary of the check `submission`**, on the run's page, for what an
   item is, reaches and does. The commit it names is the pull request's last
   one.

The summary is made from the files and never from the author's words about
them, and every text an author wrote stands in it as one quoted string on one
line, in a block of plain text.

### What a description reaches

For a description of the project's own the summary lists every address,
request, topic and password with the place it goes to. What no check can
judge is the person's:

- **A host written out** (Official items only), on the line "Writes a host
  out" right under the item's heading: is it the maker's own service? It is
  reached over HTTPS, nothing a person enters may go there, and it is only
  read (the check refuses a setting sent to it and a command).
- **A key in a header**: is it the header the maker documents for its key,
  not one a device would read as something else?
- **HTTPS to the address the person enters**: does the device speak it? A home accepts the certificate
  the device shows when it is added and remembers it; a description over
  HTTPS for a device that speaks only HTTP fails when it is added, and one
  over HTTP for a device that can do HTTPS sends its password unencrypted.
- **What it looks for on the network**, on the lines "Looks on the home
  network for": is the service type the maker's device's own, and do the
  name and the TXT values pick out this model and no other? A home offers
  every device that matches, beside what other descriptions match, and puts
  its address in the form for the person to see.

What stands under a password field is read as well. A home shows the
author's explanation of a password-type setting and then HomeSM's own
sentence, after "HomeSM: ", which names every place the setting goes. So
the author's explanation says nothing about where the password or the key
goes: that is HomeSM's to say. And no text of an item, an explanation, the
notes, a title, a name or a summary, reads as HomeSM's own words: it does
not speak for HomeSM, promise what HomeSM does, or imitate HomeSM's
sentences.

No person reads a community description before it is published. What it can
reach is bounded by the check here and by the home's own
([README.md](README.md#what-a-contributed-description-may-reach)); when one
speaks for HomeSM or says something else than it does, take it out or block
it.

### What a card does

For a card the summary says which devices the person gives it, each by the name
the card asks with and the capability, whether it sends commands to them, and
that it runs in a sandbox. It is made from the card's document alone: neither
the robot nor a person reads the script of a community card before it is
published.

In a home a card loads nothing, sends nothing and is told of no device it was
not given ([README.md](README.md#a-card-is-a-strangers-page)). What is left to
it is to look like something it is not, and to switch the devices it was given
when nobody asked. Block one that does.

### What a page does

For a page the summary says what the person chooses for it, its cards, the
texts and the web pages it shows, and the cards of others it needs. It runs
nothing: its cards are HomeSM's own, and show and switch what the person chose,
with the person's own rights. What is left to it is what it says and the web
pages it opens, whose addresses the home names before it is installed. Block one
that says or opens what does not belong in a home.

## The two labels

The catalogue gives every item a `level`, and the app makes the item's label
from it. It comes from the catalogue, never from the item itself.

| Level | The label in the app | Whose items |
|---|---|---|
| `official` | "Official · made and maintained by HomeSM" | the project's own: `homesm.*`, on the branch `main`, and the apps its `apps.json` names |
| `community` | "Community · by *author* · not made or tested by HomeSM" | everyone else's |

There is nothing between the two. No level says that a publisher was verified,
because nobody here checks identities.

- **Official is a promise the project keeps:** it made the item and maintains
  it. Its `tested_with` is written only for what was really tried on that
  device.
- **The author of a community item** is the GitHub account that shared it, and
  of an app the account that owns its repository, by its permanent number. The
  name shown is the login that account has now.
- **Nothing of a community item imitates the project.** A home shows more of
  an item than its label: a description's maker and model stand in "Add a
  device", its title in the form that adds a device, a recipe's name among
  the recipes, a card's among the cards, a page's among the pages. All of them, with the name and the
  summary, are held to the reserved words. In such a text a word is looked for as a word: "tested"
  and "well-tested" are refused, "untested" and "The latest edition" are
  not; the project's name, homesm, is refused also inside
  a longer word and across a hyphen, a dot or an underscore ("Home-SM",
  "HomeSMplug"), never across a space ("Smart home smoke detector" passes).
  A letter that reads as another is taken as that other first: l, I, 1 and |
  as one letter, 0 as o, rn as m. An id's first half, which is the author's
  login, is one word, and holds the letters of none of the words anywhere.
  The app holds the name in a label, and the brands it lists, to the same
  words.

## Settings on GitHub

What no file here can set:

| Setting | Value |
|---|---|
| Write access | the owner alone. Whoever has it can push the branches `published` and `community`, which GitHub cannot close to people and leave open to a workflow's own token |
| General › Features › Pull requests | "Collaborators only": an account without write access cannot open one |
| Branch `main` | pull requests only; one approval by a code owner, which the owner alone may pass over; the check required: "the submission, read by the main branch's tools" |
| Branches `community`, `published` | no deletion and no force push: without `published` the versions would be numbered from the beginning |
| Actions, workflow permissions | read only by default; approval needed for every outside contributor's pull request |
| Secrets | none. No workflow names one, and the check refuses one that does |
| Private vulnerability reporting | on |
| Interaction limits | off; "Limit to existing users" for some hours when forms come in floods. The robot looks at 10 forms a day of one account, and many accounts need this |

## Before it opens

A maintainer walks one of each through, from the app to a home's Marketplace, and sees that:

- Share opens the form with its fields filled in, and a text of 6,000
  characters arrives whole;
- the robot's answer comes, and an edit of the form starts it again;
- the push to `community` and the one to `published` work with the workflow's
  own token, in the same run, and within five minutes
  `https://raw.githubusercontent.com/homesm/homesm-marketplace/published/catalogue.json`
  is the new catalogue;
- an account without write access cannot open a pull request, and the
  dependency bot's comes, shows the summary and passes once the bot is named in
  `publishers.json`;
- an organisation's app can be added from any account.

The first push to `main` publishes, and makes the branch `published`. A run
that cannot fetch that branch stops: a record that could not be read is never
taken for "nothing was published". A run that failed has published nothing:
"Re-run failed jobs" runs it again, and the workflow `publish`, started by
hand, publishes what `main` and `community` hold at any time.

GitHub switches a workflow's clock off when nothing happened in a public
repository for 60 days. `releases` is the one with a clock here: "Enable
workflow" on its page under Actions starts it again.
