// What the robot answers in a form's own thread, in plain words.
//
// Nothing an author wrote is formatted: their words, and every sentence that
// may quote them, stand in one block of plain text whose fence is longer than
// any run of backticks in it. So no answer holds a link, a heading or a
// mention of anyone's but this file's.
//
// Node's built-ins only.

import { codeOf } from './codes.mjs';

/** The first line of every answer, by which the robot finds its own again. */
export const MARK = '<!-- homesm-robot -->';

/**
 * What to do about a refusal, by its code, as the app says it when the
 * person presses Share. A code that is not here is answered with the check's
 * own sentence.
 */
const SENTENCES = {
  too_large: 'The file is larger than 60 KiB.',
  protocol_not_open: 'The Marketplace takes descriptions of HTTP or HTTPS, MQTT or Modbus devices only.',
  host_written_out: 'The address is written out. A shared description reaches only the address the person types: make it one setting, such as {host}.',
  this_machine: 'The address is this machine or a loopback address.',
  address_put_together: 'The address is put together from a setting and other text. It must be exactly one setting the person types.',
  address_not_entered: 'The address is a setting the person does not type: it has a default, is a password or is not text.',
  port_not_allowed: 'The port must be a number up to 65535, or one setting that is no password.',
  topic_not_entered: 'An MQTT topic is not named by a setting the person types. One whole level of it must be such a setting, as in tele/{topic}.',
  topic_wildcard: 'An MQTT topic holds + or #.',
  password_elsewhere: 'A password would go somewhere other than the sign-in to the address the person typed.',
  password_default: 'A password setting has a default: it would publish a password.',
  module_service: "It looks on the network for a service type that one of HomeSM's own modules finds its devices by. Use a service type the device itself announces.",
  secret_written_out: 'A password or a key is written out in the file, where everyone reads it. Make it a setting the person fills in, with no default.',
  built_in_id: 'Its id is that of a description built into HomeSM. Give it an id of its own.',
  id_in_other_item: 'Another item has this id. Give the file an id of its own.',
  name_too_long: 'Its name is longer than 60 characters.',
  setting_title_too_long: "A setting's title is longer than 60 characters.",
  setting_explanation_too_long: "A setting's explanation is longer than 300 characters.",
  names_device: 'It names a device of your home. In a recipe a device is a blank the person fills in.',
  names_service: 'It names an online service or an AI model of your home. Make it a blank.',
  names_place: 'It names a place of your home. Make it a blank.',
  names_zone: 'It names a zone of your home. Make it a blank, or leave it out.',
  names_person: 'It names a person of your home. Make it a blank, or say everyone.',
  names_rule: 'It names a rule of your home, which another home does not have. Leave that step out.',
  names_routine: 'It names a routine of your home, which another home does not have. Leave that step out.',
  names_scene: 'It names a scene of your home, which another home does not have. Leave that step out.',
  names_webhook: 'It names a webhook of your home, which another home does not have. Start it another way.',
  names_recipe: 'It names the recipe the rule was made from. Leave that out.',
  labels: "It carries your home's labels. Leave them out.",
  quiet_hours: "It carries your home's quiet hours. Leave them out.",
  recipe_answers: 'It carries the answers your home gave to a recipe. Leave them out.',
  web_request_header: "A web request sets a header, which may hold a key. A secret header belongs to the web service's set-up.",
};

/** A text on one line: what would end a line, or hide in one, becomes a space. */
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, ' ');

/** Lines as one block of plain text, whatever they hold. */
export function plainBlock(lines) {
  const text = lines.map(oneLine).join('\n');
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
}

/** The place in the file a problem names: a JSON pointer, or null. */
function placeOf(problem) {
  const pointer = /(?:^|: )(\/[^\s:]+)/.exec(problem)?.[1];
  if (pointer) return pointer;
  const field = /(?:the description's|the recipe's|the card's|the page's) (maker|model|title|name|description|summary)\b/.exec(problem)?.[1] ?? (/: notes /.test(problem) ? 'notes' : undefined);
  return field ? `/${field}` : null;
}

/** The line of a place, or of the nearest thing around it that has one. */
function lineOf(lines, pointer) {
  for (let at = pointer; at; at = at.slice(0, at.lastIndexOf('/'))) if (lines.has(at)) return lines.get(at);
  return undefined;
}

/** A check's own sentence as one for a person: the place as words, the file named, a capital first. */
function plain(own, line) {
  const said = own
    .replace(/^\/ must /, 'The file must ')
    .replace(/^cannot be read: (.*) \((\d+):(\d+)\)$/, 'Line $2, column $3: the file cannot be read: $1')
    .replace(/^cannot be read/, 'The file cannot be read')
    .replace(/^\/([^\s:]+)/, (_, place) => place.replaceAll('/', ' > '));
  return line === undefined && /^[a-z]/.test(said) && !/^[a-z_]+( > |:| must )/.test(said) ? said[0].toUpperCase() + said.slice(1) : said;
}

/**
 * A data item's problems as lines for its author. `lines` gives the line of
 * each place in the file they sent, `shown` what stands before the check's
 * sentences (`items/<id>: <file>: `), which says nothing to them.
 */
export function problemLines(problems, { lines = new Map(), shown = [] } = {}) {
  // The manifest, the item's name and its summary are made from the file: what is wrong with them is said of the file already.
  const made = (problem) => /: the manifest the build would write |: the (?:name|summary) holds /.test(problem);
  const ofFile = problems.filter((problem) => !made(problem));
  return [
    ...new Set(
      (ofFile.length ? ofFile : problems).map((problem) => {
        const code = codeOf(problem);
        let own = problem.replace(/^\[[a-z0-9_]+\] /, '');
        for (const prefix of shown) if (own.startsWith(prefix)) own = own.slice(prefix.length);
        const place = placeOf(own);
        const line = place === null ? undefined : lineOf(lines, place);
        const sentence = SENTENCES[code];
        const where = [line === undefined ? null : `Line ${line}`, sentence && place ? place.slice(1).replaceAll('/', ' > ') : null].filter(Boolean).join(', ');
        return `- ${where ? `${where}: ` : ''}${sentence ?? plain(own, line)}`;
      }),
    ),
  ];
}

const answer = (...parts) => `${MARK}\n${parts.filter(Boolean).join('\n\n')}\n`;
const PROBLEMS_SHOWN_MOST = 30;
const listed = (lines) => plainBlock(lines.length > PROBLEMS_SHOWN_MOST ? [...lines.slice(0, PROBLEMS_SHOWN_MOST), `… and ${lines.length - PROBLEMS_SHOWN_MOST} more`] : lines);

/** The answers, by what happened. */
export const ANSWERS = {
  shared: ({ name, id, again }) =>
    answer(
      again ? '**Updated.** The new version is in the Marketplace in a few minutes.' : '**Shared.** It is in the Marketplace in a few minutes.',
      plainBlock([name, id]),
      'To change it, press **Share** in the app again, or edit the text above. To take it out, say so here and a maintainer removes it.',
    ),
  unchanged: ({ id }) => answer('**Nothing to do.** This is in the Marketplace already, exactly as you sent it.', plainBlock([id])),
  refused: ({ lines }) => answer('**Not shared yet.** Please correct this:', listed(lines), 'Then edit the text above, or press **Share** in the app again. It is checked again at once.'),
  licence: () => answer('**Not shared yet.** Please tick the box under “Licence” above. It is checked again at once.'),
  linked: ({ name, id, version, again }) =>
    answer(
      `${again ? '**Updated.** The new version' : '**Added.** Your app'} is in the Marketplace in a few minutes.`,
      plainBlock([name, `${id} ${version}`]),
      'For a new version, make a release in your repository. The Marketplace takes it within about six hours; to have it looked at at once, edit the text above.',
    ),
  linkRefused: ({ lines }) => answer('**Not added yet.** Please correct this:', listed(lines), 'Then edit the text above. It is checked again at once.'),
  releaseRefused: ({ lines }) => answer('**Your newest release was not taken.** The version before it stays in the Marketplace.', listed(lines), 'Make a new release with a higher version, and it is checked again within about six hours. To have it looked at at once, edit the text at the top.'),
  paused: ({ lines }) => answer('**Updates of this app are stopped** until a maintainer has looked. The versions that are in the Marketplace stay.', listed(lines)),
  resumed: ({ id }) => answer('**Updates of this app go on.** A maintainer has looked.', plainBlock([id])),
  gone: () => answer('**This app has left the Marketplace**, because its repository is not on GitHub or is not public. It comes back when the repository does.'),
  back: () => answer('**This app is back in the Marketplace.** Its repository is on GitHub again.'),
  removed: ({ id }) => answer('**Taken out of the Marketplace** by a maintainer. Homes that have it keep it.', plainBlock([id])),
  blocked: ({ reason }) => answer('**This cannot be shared.** It is blocked in the Marketplace:', plainBlock([reason])),
  many: ({ open, today }) =>
    answer(
      '**Not looked at yet.**',
      open ? `You have more than ${open} forms open. Close the ones you do not need, then edit the text above.` : `You sent more than ${today} forms in 24 hours. Edit the text above tomorrow, and it is looked at then.`,
    ),
};
