# Sharing something

You need a GitHub account, free at https://github.com/signup. Your GitHub
name is the author's name people see.

## A device description, a recipe, a card or a page

1. In HomeSM, press **Share**: on a description of your own in Settings ›
   Advanced › Described devices, on a recipe of your own in Automation ›
   Recipes, beside a card of your own in Settings › Marketplace, or, as
   **Share this page…**, on a page of your home screen while you edit it. Share
   checks the file and shows what looks like a password, a private address or
   a person's data.
2. GitHub opens with the form filled in. Tick the box and submit. (A long
   file does not fit in the link: press "Copy the file's text" in Share and
   paste it in the form.)

A few minutes later it is in every home's Marketplace, as "Community · by
*your name* · not made or tested by HomeSM". A home looks for news once a
day, and when someone opens the Marketplace page.

**When something is wrong**, the robot answers under your form with what to
correct and in which line. Correct it in HomeSM and press Share again, or edit
the form's text; it is checked again at once.

**To change it**, press Share again. Only your account can.

**To take it out**, say so under your form.

**How a card is made** is on HomeSM's page
[Cards someone made](https://home-sm.com/docs/contracts/cards/): one HTML
file, which any text editor or an AI assistant writes. Settings › Marketplace
has a starter card, and adds yours to your own home to try it first.

**A page of your home screen** goes without the things of your home: Share
puts a question in the place of each device, room, routine and scene, such as
"The garden's lights", and whoever adds the page answers it with their own.
Read the names Share suggests: they are your home's until you change them. Your
photos, conversations and web pages only your home can open are left out, and
Share says so ([Shared pages](https://home-sm.com/docs/contracts/pages/)).

A form holds at most 65,536 characters, which is GitHub's limit.

## An app

An app adds support for a device or a service, and is a program. HomeSM starts
it on the person's machine, where it can do whatever HomeSM can: everyone who
installs it is told so.

1. Start from the template
   [homesm-module-template](https://github.com/homesm/homesm-module-template),
   in a repository of your own that is public. Its page says how to build, try
   and release an app.
2. Make a release: push a tag such as `v0.1.0`, and the template's workflow
   puts the two files there.
3. Send the form [Add an app](https://github.com/homesm/homesm-marketplace/issues/new?template=app.yml)
   with your repository's address, from the account the repository belongs to.
   For an organisation's repository, anyone sends it.

**A new version** is a new release with a higher number. It is taken within
about six hours; edit the form's text to have it looked at at once.

A version's files never change once it is released: homes take a file only
from your repository's releases, and refuse one that is not the one that was
checked. When a release is wrong, make another.

**If your repository moves to another owner, or is made anew**, updates stop
until a maintainer has looked. The robot says so under your form.

People can also install your app without this list: in the Marketplace, **Add
from link** takes the address of your repository.

## What the check asks of every item

- **Its texts say plainly what it is, in English and in Latin letters.** The
  name, the summary, a description's maker, model and title hold none of the
  words official, homesm, verified, tested and certified, and no
  letter that only looks like a plain Latin one. "untested" and "latest" are
  fine. An account whose own name holds one of the words cannot share.
- **It holds no password, no key, no address of a real home and nothing about
  a person.** What is published stays public for good.
- **Its id is its own.** A description's id (`<maker>.<model>`) is not that of
  one built into HomeSM or of another item, and so with a recipe's and a
  card's; a page's is yours alone, and someone else's may be the same. A recipe or a card you made by changing one of the Marketplace's
  needs an id of its own.
- **A recipe names nothing of your home.** A device, a place, a zone, a
  person, a rule, a routine, a scene, a service or a webhook is a blank the
  person fills in, or `everyone`; there are no labels, quiet hours or answers,
  and a web request sets no header.
- At most 3 forms of yours are open at a time, 10 are looked at a day, and
  100 items are yours.

## What the check asks of a card

- **The file says once what it is**: a JSON document between
  `<script type="application/json" id="card">` and `</script>`, both written
  exactly so. Its members are on
  [HomeSM's page](https://home-sm.com/docs/contracts/cards/); no key is
  written twice.
- **The file is at most 60 KiB** and holds its script, its styles and its
  pictures itself: in a home it loads nothing and sends nothing.
- **It holds no other page**: a file with the word `srcdoc` in it is refused.
- **`controls` is `true` when the card sends commands.** Without it a home
  takes none from it.
- The names of its devices, its settings and their choices hold no letter that
  only looks like a plain Latin one.

The check does not run a card. Try it in your own home before you share it.

## What the check asks of a page

- **It names nothing of your home**: each device, room, routine and scene is a
  blank with a name, each blank is used by a card, and no card names a person,
  a group, a photo, a conversation, a calendar or another page of yours.
- **A web page on it has an `https` address**, without a sign-in in it.
- **The file is at most 60 KiB**, with at most 100 cards.
- The names of its blanks and its cards hold no letter that only looks like a
  plain Latin one. What a text card says may be in any language.

## What the check asks of a description

A description tells a home which address to ask and where a password goes:

- **The address is one setting the person fills in**, such as `{host}`:
  text, with no default. `http://{host}`, `http://{host}:8080/api` and
  `https://{host}` pass; a host written out (`https://api.example.com`), an
  address put together (`http://{host}.example.com`) and the hub's own
  address do not. Over HTTPS a home accepts the certificate the device shows
  when it is added, and only that one from then on. A command's path may
  hold its arguments and settings that are not passwords
  (`/relay/{relay}/on`).
- **An MQTT topic is named by a setting** as one whole level of the topic:
  `tele/{topic}`, `/cmnd/{topic}/POWER`. No wildcards.
- **A password goes only in the sign-in to the address the person
  entered:** `connection.http`'s `user`, `password` or `token`, or the key
  of the header sign-in (`auth: header`, with `header: X-Api-Key` and
  `key: "{api_key}"`). A setting of the password type is for an HTTP
  description with such an address, carries no default, and is in no path,
  no body and not in the address. The header's key is exactly one such
  setting, with fixed text around it if the device wants it
  (`"Token {api_key}"`); the header is not one that says how a request is
  carried (`Host`, `Content-Type`, `Cookie`, `Proxy-...`, `X-Forwarded-...`
  and the others HomeSM's contract lists).
- It describes an HTTP, an MQTT or a Modbus device: the kinds HomeSM's
  described devices read.
- **Each value is written by one rule** ([README.md](README.md#what-a-contributed-description-may-reach)):
  a text that begins with a digit, `+`, `-`, `.` or `~`, or is `yes`, `no`,
  `on`, `off`, `true`, `false`, `y`, `n` or `null`, is written in quotes
  (`model: "3EM"`, `model: "1.2.3"`); a number in plain digits or a whole
  number in hex as a manual gives it (`address: 342` or `address: 0x0156`,
  not `0X0156`; `scale: 1000`, not `1e3`); a truth as `true` or
  `false`; no anchors, aliases, tags or merge keys (`<<`).
- A setting's title is at most 60 characters and its explanation at most
  300.
- **Finding the device on the network** (optional): an entry of `match`
  with `mdns_service`, the service type the device announces
  (`_acme-plug._tcp`), and a name's pattern written anchored
  (`mdns_name: "^acme-plug-[0-9a-f]{6}$"`) or TXT values (`mdns_txt:
  {model: P1}`; `*` for a key that is there, `^...$` for a pattern). Each
  alternative of a pattern is anchored (`^a$|^b$`), and a pattern is small
  (200 instructions: `^a{100}$` fits, `^a{100}b{100}$` does not). A generic
  type that many devices announce (`_http._tcp`, `_https._tcp` and the
  others in `contracts/mdns-services.json`) needs an exact TXT value, or a
  pattern that begins with at least 3 fixed characters in each alternative
  (`^acme-p1-.*$`, not `^.*$`). A type one of HomeSM's own modules finds
  (`_shelly._tcp`, `_hue._tcp`, ...) is refused, and so is `_http._tcp`
  without a name or with a name the Tasmota or Shelly module takes
  (`tasmota…`, `shelly…`): those devices are that module's. A home lists what it
  finds under "Found on your home network" and puts the address found in
  the form, where the person sees it before anything is sent.

## The licence

Device descriptions, recipes, cards and pages are shared under this
repository's one licence, [Apache-2.0](LICENSE). By ticking the box you say
that you made the file, or otherwise have the right to share it, and that you
share it under that licence. There is nothing else to sign. An app keeps the licence you give
it in its manifest; its box says that you may share it.

## A problem with an item

Open an [issue](https://github.com/homesm/homesm-marketplace/issues/new) with
the item's name. For an app, its page in the Marketplace links to its author's
own repository. A security problem, or an item that does harm, is reported
privately: "Report a vulnerability" on this repository's "Security and
quality" tab.

A mistake in a country's holidays is reported at
https://github.com/homesm/homesm/issues.

## Pull requests

The project's own items, the tools, the workflows, the pinned contracts, the
lists and the documents are the maintainers', and so are pull requests: say in
an [issue](https://github.com/homesm/homesm-marketplace/issues/new) what is
wrong or missing. `sh tools/check.sh` checks the whole repository
([README.md](README.md#build-and-check)); a change to a tool comes with a test
in `tools/test/`, and the documents describe the result as it is.
