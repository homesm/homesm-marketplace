// What the marketplace accepts and how it publishes. A change here is a
// maintainers' decision (REVIEWING.md).
//
// The numbers of HomeSM's contract are written here once, because the check
// of a pull request reads them without the main project's code.
// tools/test/policy.test.mjs compares them with the pinned schemas, and with
// the main project's own numbers when its tree is beside this repository.
//
// Node's built-ins only, here and in every file the build of the published
// folder reads (tools/check-rules.mjs holds it to that).

/** This repository, where an item's files can be read and a problem with an
 *  item is reported. A manifest's `source` and `publisher.support` name it. */
export const REPOSITORY = 'https://github.com/homesm/homesm-marketplace';

/** The branch that holds the published folder, which homes read
 *  (README.md, "What is published"). */
export const PUBLISHED_BRANCH = 'published';

/** The kinds of item that are open, in the order REVIEWING.md gives. Each one
 *  needs a check of its files in lib/item.mjs before it is listed here. */
export const OPEN_KINDS = ['device_descriptions', 'recipe', 'card', 'page'];

/** Who made an item, as the catalogue says it: the project's own, and
 *  everyone else's. */
export const LEVELS = ['official', 'community'];

/** The licence of every item here: this repository's one licence
 *  (CONTRIBUTING.md). The build writes it into each manifest. */
export const LICENCE = 'Apache-2.0';

/** The versions of HomeSM an item works with when its item.json names none. */
export const HOMESM_RANGE = '>=0.1.0';

/** The version an item is first published as. The build numbers the next
 *  ones: a changed file is the next version (lib/record.mjs). */
export const FIRST_VERSION = '1.0.0';

/** The first half of the ids of the project's own items, which only a
 *  maintainer changes, and the organisation its apps' repositories are in. */
export const OFFICIAL_PREFIX = 'homesm';

/** The words a community item's id, its texts and its author's name never
 *  hold: nothing of a community item reads as the project's own or as a
 *  promise of testing. How they are looked for is in lib/names.mjs. HomeSM
 *  holds a label and a brand to the same words (crates/homesm-lists,
 *  RESERVED_WORDS). */
export const RESERVED_WORDS = ['official', 'homesm', 'verified', 'tested', 'certified'];
/** Those of them that name the project: refused in a text also
 *  inside a longer word, and across a hyphen, a dot or an underscore. */
export const JOINED_WORDS = ['homesm'];

/** The most forms one account has open at a time. */
export const OPEN_SUBMISSIONS_MOST = 3;
/** The most forms one account sends in 24 hours. */
export const FORMS_A_DAY_MOST = 10;
/** The most items one account has here. */
export const ITEMS_AN_ACCOUNT_MOST = 100;

/** The branch that holds what the community shared: written by the robot,
 *  read as data (lib/community.mjs). */
export const COMMUNITY_BRANCH = 'community';

// An item's folder.

/** The file of an item's folder that says what its own files do not: a name,
 *  a summary, the versions of HomeSM it works with. It may be left out. */
export const ITEM_FILE = 'item.json';
export const ITEM_FILE_MAX_BYTES_META = 16 * 1024;
/** The longest name and summary, in characters, as the manifest's schema has them. */
export const NAME_CHARACTERS_MOST = 60;
export const SUMMARY_CHARACTERS_MOST = 200;
/** The longest title and description of a setting a description asks a
 *  person for, in characters: the add form of a home and the summary of a
 *  pull request show them. */
export const SETTING_TITLE_CHARACTERS_MOST = 60;
export const SETTING_DESCRIPTION_CHARACTERS_MOST = 300;
/** The most values a description, a recipe, a card's document or a page holds, every list, object,
 *  text and number counted: more than any has, and it stops a file built to
 *  exhaust the check. */
export const FILE_VALUES_MOST = 100_000;
/** The longest piece of an author's text that the summary of a pull request
 *  prints of a request's body, a payload or a description's notes, in
 *  characters; what is longer is cut, and the summary says so. */
export const SUMMARY_TEXT_CHARACTERS_MOST = 200;
/** What an official item was tried on: the most entries and the longest one. */
export const TESTED_WITH_MOST = 8;
export const TESTED_WITH_CHARACTERS_MOST = 100;

// An item's file: the archive a home fetches for one version of an item
// (HomeSM's docs/contracts/marketplace.md, "An item's file", and for a device
// description docs/modules/described.md; lib/archive.mjs).

/** The most files an item holds, its manifest not counted. */
export const ITEM_FILES_MOST = 32;
/** The largest manifest.json inside an item's file. */
export const ITEM_MANIFEST_MAX_BYTES = 64 * 1024;
/** The longest path of a file inside an item, in bytes. */
export const ITEM_PATH_MAX_BYTES = 200;
/** The largest an item's file may be in a catalogue: 256 MiB. */
export const ITEM_FILE_MAX_BYTES = 256 * 1024 * 1024;
/** The largest item's file a home installs today, which holds for the kinds
 *  that are open: 1 MiB. Nothing larger is published, because no home would
 *  take it. */
export const DATA_ITEM_FILE_MAX_BYTES = 1024 * 1024;
/** How the name of a device description ends inside an item, and the largest
 *  file that is shared: 60 KiB, so that it fits into GitHub's form, which
 *  takes 65,536 characters. */
export const DESCRIPTION_SUFFIX = '.device.yaml';
export const DESCRIPTION_MAX_BYTES = 60 * 1024;
/** How the name of a recipe ends inside an item. A recipe item is one file. */
export const RECIPE_SUFFIX = '.json';
/** How the name of a card ends inside an item. A card item is one file. */
export const CARD_SUFFIX = '.card.html';
/** How the name of a shared page ends inside an item. A page's item is one
 *  file. It is looked for before a recipe's, whose ending it holds. */
export const PAGE_SUFFIX = '.page.json';

// An app's release (HomeSM's docs/contracts/apps.md; lib/app.mjs).

/** The two files of a release. */
export const APP_RELEASE_FILE = 'homesm-app.json';
export const APP_FILE = 'homesm-app.tar';
export const APP_RELEASE_MAX_BYTES = 128 * 1024;
export const APP_FILE_MAX_BYTES = 16 * 1024 * 1024;
/** The largest manifest of an app the list takes. A manifest may be larger;
 *  the list, which every home reads whole, does not carry it. */
export const APP_MANIFEST_MAX_BYTES = 16 * 1024;
/** The version of the module protocol. */
export const APP_PROTOCOL = 1;

// The catalogue (HomeSM's docs/contracts/marketplace.md, "The catalogue").

/** The catalogue of the published folder: a plain file with the data items
 *  and the apps (lib/site.mjs). */
export const CATALOGUE_FILE = 'catalogue.json';
/** The record of everything ever published (lib/record.mjs). */
export const RECORD_FILE = 'record.json';
/** The file of the pinned contracts that lists the ids of the descriptions
 *  built into HomeSM: only the project's own items carry one of them. */
export const BUILT_IN_FILE = 'built-in-descriptions.json';

/** The most items a catalogue holds, and the most withdrawn versions. */
export const CATALOGUE_ITEMS_MOST = 2000;
export const WITHDRAWN_MOST = 2000;
/** The most items and repositories blocked.json names. */
export const BLOCKED_MOST = 2000;
/** The most versions of one item a catalogue names. */
export const VERSIONS_MOST = 20;
/** The longest reason of a withdrawn version, in characters. */
export const REASON_CHARACTERS_MOST = 200;
/** The longest address in a catalogue, in characters. */
export const ADDRESS_CHARACTERS_MOST = 500;
/** The largest catalogue: 4 MiB. */
export const CATALOGUE_MAX_BYTES = 4 * 1024 * 1024;
/** How far ahead of a home's clock the time a catalogue was made may be: a day. */
export const ISSUED_AHEAD_MOST_SECONDS = 86_400;

/** Where homes read the published folder, unless --base names another
 *  address: the branch itself, at GitHub's address for a file as it is. */
export const CATALOGUE_BASE = `https://raw.githubusercontent.com/homesm/homesm-marketplace/${PUBLISHED_BRANCH}`;
