// What a contributed device description may reach, and where it may send a
// password (HomeSM's docs/contracts/marketplace.md, "A description from the
// marketplace"; REVIEWING.md, "What a description reaches").
//
// A description runs no code, but it tells a home which addresses to ask and
// where a password goes. This check is the first line; a home holds a
// description from the marketplace to rules of its own whatever a catalogue
// offers (HomeSM's crates/homesm-described, guard.rs). Here a description is
// refused when
//
// - its address (http:// or https://) is not exactly one setting the person
//   fills in: text with no default and no password format. A host written out
//   is refused in a Community item, the hub's own and loopback addresses by
//   name; an Official item may write one out under the home's rules (HTTPS, a
//   DNS name in lower case, no setting sent there, no commands: a host
//   written out is only read), named first in the summary;
// - the header sign-in names a header that says how a request is carried, or
//   its key is not one setting of the password type with fixed text around;
// - an MQTT topic is not named by such a setting as one whole level of the
//   topic, or holds a wildcard;
// - a setting of the password type could go anywhere but to the address the
//   person entered: in an MQTT description, in a Modbus description, in the
//   address itself; or carries a default, which would publish a password;
// - an mDNS entry of its `match` names a service type that one of HomeSM's
//   own modules finds its devices by (the pinned mdns-services.json): those
//   devices are that module's. Each type it looks for is a line of the
//   summary.
//
// `descriptionReach` answers the problems and, for the summary a person reads
// before merging, what the description is and reaches: made from the file's
// content, never from what its author says of it. Every text of the author's
// in a line is quoted, and the long ones (a request's body, a payload, the
// notes) are cut to a length that is written down (lib/policy.mjs).
//
// Node's built-ins only.

import { coded } from './codes.mjs';
import { readMdnsEntry } from './content.mjs';
import { isHidden } from './names.mjs';
import { SUMMARY_TEXT_CHARACTERS_MOST } from './policy.mjs';

/**
 * The module of HomeSM that takes the devices of a generic service type
 * whose name begins so, for an entry whose name's pattern has these fixed
 * starts (`null`: no name, which could be any). Compared without case.
 */
function namedBy(services, service, starts) {
  const hit = services.named.find(
    (n) => n.service === service && (starts === null || starts.some((s) => s.toLowerCase().startsWith(n.prefix) || n.prefix.startsWith(s.toLowerCase()))),
  );
  return hit?.module ?? null;
}

const PLACEHOLDER = /\{([a-z][a-z0-9_]{0,31})\}/g;
const placeholders = (text) => [...String(text).matchAll(PLACEHOLDER)].map((m) => m[1]);
/** A text that is exactly one placeholder: its setting's name, or null. */
const only = (text) => /^\{([a-z][a-z0-9_]{0,31})\}$/.exec(String(text))?.[1] ?? null;

const isPassword = (setting) => setting?.format === 'password';
/** A setting a person fills in for an address or a topic. */
const isEntered = (setting) => setting?.type === 'string' && !isPassword(setting) && setting.default === undefined;

/** An IPv4 address as four numbers 0 to 255, written without leading zeros (as HomeSM reads one), or null. */
function ipv4(text) {
  const parts = text.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255)) return null;
  return parts.map(Number);
}

/** An IPv6 address as its eight 16-bit groups (an IPv4 address may end it), or null. */
function ipv6(text) {
  if (!/^[0-9a-f:.]+$/.test(text)) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const groups = (half) => {
    if (half === '') return [];
    const out = [];
    const pieces = half.split(':');
    for (const [i, piece] of pieces.entries()) {
      if (piece.includes('.')) {
        const v4 = i === pieces.length - 1 ? ipv4(piece) : null;
        if (!v4) return null;
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else if (/^[0-9a-f]{1,4}$/.test(piece)) out.push(parseInt(piece, 16));
      else return null;
    }
    return out;
  };
  const head = groups(halves[0]);
  const tail = halves.length === 2 ? groups(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  if (halves[0].includes('.')) return null;
  const missing = 8 - head.length - tail.length;
  return missing >= 1 ? [...head, ...Array(missing).fill(0), ...tail] : null;
}

/**
 * Whether a host written out is the machine itself, by name or by number: localhost, the
 * whole of 0.0.0.0/8 and 127.0.0.0/8, :: and ::1, and an IPv4 address mapped into IPv6
 * (::ffff:a.b.c.d, also written in hexadecimal) that is one of those. The same rule as
 * HomeSM's, which reads an address as Rust's standard library does.
 */
export function namesThisMachine(host) {
  const h = String(host).replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h === 'localhost.' || h.endsWith('.localhost')) return true;
  const inward = (v4) => v4[0] === 127 || v4[0] === 0;
  const v4 = ipv4(h);
  if (v4) return inward(v4);
  const v6 = ipv6(h);
  if (!v6) return false;
  if (v6.slice(0, 5).every((g) => g === 0) && v6[5] === 0xffff) return inward([v6[6] >> 8, v6[6] & 255, v6[7] >> 8, v6[7] & 255]);
  return v6.slice(0, 7).every((g) => g === 0) && v6[7] <= 1;
}

/**
 * Header names the header sign-in may not take, in any case, as HomeSM's
 * module refuses them (crates/homesm-described, desc.rs): they say how a
 * request is carried. A name that begins with proxy- or x-forwarded- too.
 */
export const REFUSED_HEADERS = ['host', 'content-length', 'content-type', 'connection', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'expect', 'keep-alive', 'accept-encoding', 'user-agent', 'cookie', 'forwarded'];

/** Whether a name may be the header sign-in's. */
export function headerAllowed(name) {
  const lower = String(name).toLowerCase();
  return /^[A-Za-z0-9-]{1,64}$/.test(name) && !REFUSED_HEADERS.includes(lower) && !lower.startsWith('proxy-') && !lower.startsWith('x-forwarded-');
}

/**
 * Why a host an Official description writes out is not one a home reaches
 * (HomeSM's guard.rs, fixed_host_problem): over https:// only, a DNS name
 * in lower case of two labels or more, at most 253 characters, no IP
 * address and no label that begins with xn--. Null when it is one.
 */
export function fixedHostProblem(host, https) {
  if (!https) return `the host ${JSON.stringify(host)} is written out and not reached over https://; a host written out is reached over HTTPS only`;
  const labels = String(host).split('.');
  const name = host.length <= 253 && labels.length >= 2
    && labels.every((l) => /^[a-z0-9-]{1,63}$/.test(l) && !l.startsWith('-') && !l.endsWith('-') && !l.startsWith('xn--'))
    && /[a-z]/.test(labels.at(-1));
  if (!name || ipv4(host) || ipv6(String(host).replace(/^\[|\]$/g, ''))) {
    return `the host ${JSON.stringify(host)} is not one a description may write out: a DNS name in lower case of two labels or more, at most 253 characters, no IP address and no label that begins with xn--`;
  }
  return null;
}

const quoted = (text) => JSON.stringify(String(text));
/** A long text of the author's, quoted and cut: a text as it is, anything else as JSON. */
const cut = (value) => {
  const text = [...(typeof value === 'string' ? value : JSON.stringify(value))];
  return text.length > SUMMARY_TEXT_CHARACTERS_MOST ? `${quoted(text.slice(0, SUMMARY_TEXT_CHARACTERS_MOST).join(''))} and ${text.length - SUMMARY_TEXT_CHARACTERS_MOST} more characters` : quoted(text.join(''));
};
/** A setting as the summary names it: its name and, quoted, its title. */
const named = (settings, name) => `{${name}} (${quoted(settings[name]?.title ?? '')})`;

/** Every string of a value, with the place it is at. */
function* strings(node, path) {
  if (typeof node === 'string') yield [path, node];
  else if (Array.isArray(node)) for (const [i, x] of node.entries()) yield* strings(x, `${path}/${i}`);
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) yield* strings(v, `${path}/${k}`);
}

/**
 * A device description that already fits its schema. Returns `{ problems,
 * lines, fixed }`: why it is refused, what it reaches, each line for the
 * summary, and the address of a host it writes out (or null). `official`: the
 * project's own item, which may write a host out under the home's rules; a
 * host written out is then its first line, and the summary prints it under
 * the item's heading too.
 */
export function descriptionReach(doc, { official = false, contracts } = {}) {
  const problems = [];
  const lines = [];
  const settings = doc.settings ?? {};
  const secrets = Object.keys(settings).filter((name) => isPassword(settings[name]));
  const conn = doc.connection ?? {};

  // What a home shows of the description: in "Add a device", and in the form that adds a device.
  lines.push(`Maker ${quoted(doc.maker ?? '')}, model ${quoted(doc.model ?? '')}, title ${doc.title === undefined ? 'none' : quoted(doc.title)}; a home lists it as ${quoted(`${doc.maker ?? ''} ${doc.model ?? ''}`.trim())}`);
  const asked = Object.entries(settings).map(([name, setting]) => `{${name}} ${quoted(setting?.title ?? '')}${setting?.description !== undefined ? `, explained as ${cut(setting.description)}` : ''}${isPassword(setting) ? ', hidden as a password' : ''}`);
  lines.push(`Asks the person for: ${asked.length ? asked.join('; ') : 'nothing'}`);
  if (doc.notes !== undefined) lines.push(`Notes shown when a device is added: ${cut(doc.notes)}`);

  for (const name of secrets) {
    if (settings[name].default !== undefined) problems.push(coded('password_default', `/settings/${name}: a setting of the password type carries no default; it would publish a password`));
  }
  // A password or a token is one setting the person fills in, never written out in the file.
  for (const field of ['password', 'token']) {
    const value = conn.http?.[field];
    if (typeof value !== 'string' || value === '') continue;
    const name = only(value);
    if (name === null) problems.push(coded('secret_written_out', `/connection/http/${field}: the ${field} is written out in the file, where everyone reads it; make it one setting the person fills in, as {password}`));
    else if (settings[name] && !isPassword(settings[name]) && settings[name].default !== undefined) problems.push(coded('secret_written_out', `/settings/${name}/default: the setting ${name} is sent as the ${field} and has a default, which would publish it`));
  }
  // The header sign-in: a name that says nothing of how a request is carried,
  // and a key around exactly one setting of the password type.
  if (typeof conn.http?.header === 'string' && !headerAllowed(conn.http.header)) {
    problems.push(coded('schema', `/connection/http/header: ${quoted(conn.http.header)} cannot carry the key: not host, content-type, cookie, proxy-…, x-forwarded-… nor the others HomeSM's contract lists`));
  }
  if (typeof conn.http?.key === 'string') {
    // As HomeSM's schema and module: no line end and no other control character in a header.
    if (/[\u0000-\u001f\u007f-\u009f]/.test(conn.http.key)) problems.push(coded('schema', '/connection/http/key: holds a line end or another control character, which a header cannot carry'));
    const names = placeholders(conn.http.key);
    if (!(names.length === 1 && isPassword(settings[names[0]]))) {
      problems.push(coded('secret_written_out', '/connection/http/key: the header\'s key holds no setting of the password type, or more than one setting; make it one such setting the person fills in, with fixed text around it if needed, as {api_key}'));
    }
  }

  // An Official item's host written out, under the home's rules: the summary's first line.
  let fixed = null;
  /** The address of an HTTP or a Modbus description: one entered setting. */
  const address = (at, host, https = false) => {
    const name = only(host);
    if (name !== null) {
      if (isEntered(settings[name])) return name;
      problems.push(coded('address_not_entered', `${at}: the address is the setting ${name}, which is not text the person types: it must be of the type string, with no default and no password format`));
      return null;
    }
    if (placeholders(host).length === 0 && host !== '') {
      if (namesThisMachine(host)) problems.push(coded('this_machine', `${at}: ${quoted(host)} is the hub itself or a loopback address; a description reaches the device, never the machine HomeSM runs on`));
      else if (!official) problems.push(coded('host_written_out', `${at}: the description names the host ${quoted(host)} itself; a contributed description reaches only the address the person enters, so its address is one setting: {host}`));
      else {
        const why = fixedHostProblem(host, https);
        if (why) problems.push(coded('host_written_out', `${at}: ${why}`));
        else fixed = host;
      }
      return null;
    }
    problems.push(coded('address_put_together', `${at}: the address ${quoted(host)} is put together from a setting and other text; it must be exactly one setting the person fills in: {host}`));
    return null;
  };
  const port = (at, text) => {
    if (/^\d{1,5}$/.test(text) && Number(text) <= 65535) return text;
    const name = only(text);
    if (name !== null && settings[name] && !isPassword(settings[name])) return `{${name}}`;
    problems.push(coded('port_not_allowed', `${at}: the port ${quoted(text)} must be a number, or one setting that is no password`));
    return quoted(text);
  };

  // Where each use of a password setting is, for the summary and the rules.
  const uses = new Map(secrets.map((name) => [name, []]));
  for (const [path, text] of strings(doc, '')) {
    if (path.startsWith('/settings/')) continue;
    for (const name of placeholders(text)) if (uses.has(name)) uses.get(name).push(path);
  }

  let entered = null;
  // The host of an HTTP address, without its port.
  let baseHost = '';
  // An Official item's host written out, as its address: printed under the item's heading.
  let fixedAddress = null;
  if (doc.protocol === 'http' && conn.http) {
    const base = String(conn.http.base ?? '');
    const https = base.startsWith('https://');
    const scheme = https ? 'HTTPS' : 'HTTP';
    const rest = base.replace(/^https?:\/\//, '');
    const authority = rest.split('/')[0];
    const path = rest.slice(authority.length).replace(/\/+$/, '');
    const bracket = authority.lastIndexOf(']') + 1;
    const colon = authority.indexOf(':', bracket) === -1 ? -1 : authority.lastIndexOf(':');
    const host = colon === -1 ? authority : authority.slice(0, colon);
    const shownPort = colon === -1 ? '' : `:${port('/connection/http/base', authority.slice(colon + 1))}`;
    baseHost = host;
    entered = address('/connection/http/base', host, https);
    if (entered) lines.push(`Reaches, over ${scheme}: the address the person enters in ${named(settings, entered)}${shownPort ? `, port ${shownPort.slice(1)}` : ''}${path ? `, under the path ${quoted(path)}` : ''}${https ? '; the certificate it shows when it is added is remembered for it' : ''}`);
    if (fixed) {
      // Nothing a person entered goes there, whoever wrote the description: not in the port
      // (it goes in the Host header), the path, the sign-in or a request's path.
      const sent = [];
      const portText = colon === -1 ? '' : authority.slice(colon + 1);
      for (const [p, text] of [['/connection/http/base', path], ['/connection/http/base', portText], ...['user', 'password', 'token', 'key'].map((f) => [`/connection/http/${f}`, conn.http[f]])]) {
        if (typeof text === 'string') for (const n of placeholders(text)) if (n in settings) sent.push([p, n]);
      }
      for (const poll of doc.polls ?? []) for (const n of placeholders(poll.http?.path ?? '')) if (n in settings) sent.push([`/polls/${poll.id}`, n]);
      for (const part of doc.parts ?? []) for (const use of part.capabilities ?? []) for (const [c, b] of Object.entries(use.commands ?? {})) {
        for (const n of placeholders(b.http?.path ?? '')) if (n in settings) sent.push([`/parts/${part.id}/${use.capability}/commands/${c}`, n]);
      }
      for (const [p, n] of sent) problems.push(coded('schema', `${p}: the description writes its host out and sends the setting ${n} there; nothing a person entered goes to a host they did not enter`));
      // A host written out is only read: nothing a person entered may go
      // there, so a command could say nothing of whose it is.
      for (const [i, part] of (doc.parts ?? []).entries()) for (const [j, use] of (part.capabilities ?? []).entries()) {
        for (const c of Object.keys(use.commands ?? {})) problems.push(coded('schema', `/parts/${i}/capabilities/${j}/commands/${c}: the description writes its host out, and a host written out is only read: it has no commands`));
      }
      fixedAddress = `https://${authority}${path}`;
      lines.unshift(`Reaches a host it writes out, over HTTPS, checked against the home's root certificates: ${quoted(fixedAddress)}; no setting is sent there`);
    }
    const auth = conn.http.auth ?? 'none';
    if (auth === 'header') lines.push(`Signs in with: a key in the header ${quoted(conn.http.header ?? '')}`);
    else if (auth !== 'none') lines.push(`Signs in with: ${auth}${conn.http.user !== undefined ? `, user ${quoted(conn.http.user)}` : ''}`);
    const requests = [];
    for (const poll of doc.polls ?? []) if (poll.http) requests.push(`${poll.http.method} ${quoted(poll.http.path)} every ${quoted(poll.every)}`);
    for (const part of doc.parts ?? []) {
      for (const use of part.capabilities ?? []) {
        for (const [command, binding] of Object.entries(use.commands ?? {})) {
          if (binding.http) requests.push(`${binding.http.method} ${quoted(binding.http.path)} for ${quoted(`${use.capability}.${command}`)}${binding.http.body !== undefined ? `, with the body ${cut(binding.http.body)}` : ''}`);
        }
      }
    }
    for (const request of requests.slice(0, 40)) lines.push(`Request to that address: ${request}`);
    if (requests.length > 40) lines.push(`Requests to that address: ${requests.length - 40} more`);
  } else if (doc.protocol === 'modbus' && conn.modbus) {
    const host = String(conn.modbus.host ?? '');
    entered = address('/connection/modbus/host', host);
    const shownPort = conn.modbus.port === undefined ? '502' : typeof conn.modbus.port === 'number' ? String(conn.modbus.port) : port('/connection/modbus/port', conn.modbus.port);
    if (entered) lines.push(`Reaches, over Modbus TCP: the address the person enters in ${named(settings, entered)}, port ${shownPort}`);
    const writes = [];
    for (const part of doc.parts ?? []) {
      for (const use of part.capabilities ?? []) {
        for (const [command, binding] of Object.entries(use.commands ?? {})) {
          if (binding.modbus) writes.push(`${binding.modbus.table} ${binding.modbus.address} for ${quoted(`${use.capability}.${command}`)}`);
        }
      }
    }
    for (const write of writes.slice(0, 40)) lines.push(`Writes: ${write}`);
    if (writes.length > 40) lines.push(`Writes: ${writes.length - 40} more`);
  } else if (doc.protocol === 'mqtt' && conn.mqtt) {
    const topicProblem = (at, topic) => {
      if (/[+#]/.test(topic)) return coded('topic_wildcard', `${at}: the topic ${quoted(topic)} holds a wildcard`);
      const levels = topic.replace(/^\//, '').split('/');
      const byPerson = levels.some((level) => {
        const name = only(level);
        return name !== null && isEntered(settings[name]);
      });
      if (!byPerson) return coded('topic_not_entered', `${at}: the topic ${quoted(topic)} is not named by a setting the person fills in; one whole level of it must be such a setting, as in tele/{topic}`);
      return null;
    };
    const base = String(conn.mqtt.base_topic ?? '');
    const wrong = topicProblem('/connection/mqtt/base_topic', base);
    if (wrong) problems.push(wrong);
    const listens = new Set();
    const publishes = new Set();
    const full = (at, topic) => {
      if (!topic.startsWith('/')) return `${base}/${topic}`;
      const problem = topicProblem(at, topic);
      if (problem) problems.push(problem);
      return topic.slice(1);
    };
    if (conn.mqtt.availability) listens.add(full('/connection/mqtt/availability', String(conn.mqtt.availability.topic)));
    (doc.parts ?? []).forEach((part, i) => {
      (part.capabilities ?? []).forEach((use, j) => {
        const at = `/parts/${i}/capabilities/${j}`;
        for (const [value, binding] of Object.entries(use.values ?? {})) if (binding.mqtt) listens.add(full(`${at}/values/${value}`, String(binding.mqtt.topic)));
        for (const [event, binding] of Object.entries(use.events ?? {})) if (binding.mqtt) listens.add(full(`${at}/events/${event}`, String(binding.mqtt.topic)));
        for (const [command, binding] of Object.entries(use.commands ?? {})) {
          if (binding.mqtt) publishes.add(`${quoted(full(`${at}/commands/${command}`, String(binding.mqtt.topic)))} for ${quoted(`${use.capability}.${command}`)}, with the payload ${cut(binding.mqtt.payload)}`);
        }
      });
    });
    lines.push(`Reaches, over MQTT, the home's own broker only. Its topics are named by: ${placeholders(base).map((name) => named(settings, name)).join(', ') || 'no setting'}`);
    if (listens.size) lines.push(`Listens on: ${[...listens].sort().map(quoted).join(', ')}`);
    for (const publish of [...publishes].sort()) lines.push(`Publishes to: ${publish}`);
  }

  // A password goes to the address the person entered, and nowhere else.
  for (const name of secrets) {
    const where = uses.get(name);
    if (doc.protocol !== 'http') {
      problems.push(coded('password_elsewhere', `/settings/${name}: a setting of the password type in a ${doc.protocol} description: what it holds would go to the broker or nowhere, not to an address the person entered`));
      continue;
    }
    if (where.includes('/connection/http/base') && placeholders(baseHost).includes(name)) continue; // reported with the address
    if (!entered) {
      problems.push(coded('password_elsewhere', `/settings/${name}: a setting of the password type, and the address is not one the person entered: it could be sent elsewhere`));
      continue;
    }
    // In the sign-in to the address the person entered, and nowhere else: not
    // in a path, a body or the address itself.
    const signIn = ['/connection/http/user', '/connection/http/password', '/connection/http/token', '/connection/http/key'];
    for (const path of where.filter((p) => !signIn.includes(p))) {
      problems.push(coded('password_elsewhere', `${path}: holds the setting ${name}, of the password type; a password goes only in the sign-in to the address the person entered (connection.http's user, password, token or the header's key)`));
    }
    const how = where.filter((p) => signIn.includes(p)).map((path) => (path === '/connection/http/token' ? 'the bearer token' : path === '/connection/http/key' ? `in the header ${conn.http.header ?? ''}` : `the ${conn.http.auth ?? 'basic'} sign-in`));
    lines.push(`Secret: ${named(settings, name)} is sent to the address the person entered, and nowhere else: ${how.length ? [...new Set(how)].join('; ') : 'it is asked for and not used'}`);
  }
  // The texts a home shows of it, as HomeSM reads one from the marketplace:
  // no control or hidden character (a Community item's texts are held to
  // more, as lookalike).
  if (official) {
    for (const field of ['maker', 'model', 'title']) {
      if (typeof doc[field] === 'string' && isHidden(doc[field])) problems.push(coded('schema', `/${field}: holds a control or hidden character; a description from the marketplace shows none`));
    }
  }
  // What it looks for on the home network, never a type of HomeSM's own modules.
  for (const [i, m] of (doc.match ?? []).entries()) {
    if (typeof m?.mdns_service !== 'string') continue;
    // An entry HomeSM does not read is refused as schema already
    // (lib/content.mjs), and looked at no further, as HomeSM does.
    const entry = readMdnsEntry(m, i, contracts.mdns.generic);
    if (entry.problems.length) continue;
    const module = contracts.mdns.modules.get(m.mdns_service);
    if (module) {
      problems.push(coded('module_service', `/match/${i}/mdns_service: ${m.mdns_service} is a service type HomeSM's own module ${module} finds its devices by; a description from the marketplace does not look for them`));
      continue;
    }
    const byName = namedBy(contracts.mdns, m.mdns_service, entry.starts);
    if (byName) {
      problems.push(coded('module_service', `/match/${i}/mdns_name: ${m.mdns_service} with this name is a service type HomeSM's own module ${byName} finds its devices by (by the start of their name); a description from the marketplace does not look for them: name the device's own start of a name that the module does not take`));
      continue;
    }
    const txt = Object.entries(m.mdns_txt ?? {}).map(([k, v]) => `${k}=${v}`);
    lines.push(`Looks on the home network for: ${quoted(m.mdns_service)}${m.mdns_name !== undefined ? `, named ${quoted(m.mdns_name)}` : ''}${txt.length ? `, with ${txt.map(quoted).join(' ')}` : ''}; the address found stands in the form for the person to see`);
  }
  const defaults = Object.entries(settings).filter(([, setting]) => setting.default !== undefined);
  if (defaults.length) lines.push(`Settings filled in for the person: ${defaults.map(([name, setting]) => `{${name}} = ${quoted(setting.default)}`).join(', ')}`);
  if (secrets.length === 0) lines.push('Secrets: none; no setting is of the password type');
  return { problems, lines, fixed: fixedAddress };
}

/**
 * What a recipe does, for the summary: the kinds of device it commands and
 * every other thing it does, from the document itself. `kinds` are HomeSM's
 * kinds, by id (those that are protected say so).
 */
export function recipeDoes(doc, kinds) {
  const blanks = new Map((doc.blanks ?? []).map((blank) => [blank.id, blank]));
  const commands = new Set();
  const requests = new Set();
  const steps = new Map();
  const triggers = new Map();
  const protectedKinds = new Set();
  const target = (t) => {
    if (t && typeof t === 'object' && typeof t.blank === 'string') {
      const blank = blanks.get(t.blank);
      if (!blank) return `the blank ${JSON.stringify(t.blank)}`;
      if (blank.kind && kinds.get(blank.kind)?.protected) protectedKinds.add(blank.kind);
      const what = [blank.type, blank.kind ? `kind ${blank.kind}` : null, blank.capability ? `capability ${blank.capability}` : null].filter(Boolean).map((w) => JSON.stringify(w)).join(', ');
      return `what the person picks for the blank ${JSON.stringify(t.blank)} (${what})`;
    }
    return `a fixed target ${JSON.stringify(t)}`;
  };
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    if (typeof node.do === 'string') {
      steps.set(node.do, (steps.get(node.do) ?? 0) + 1);
      if (node.do === 'command') commands.add(`${JSON.stringify(`${node.capability}.${node.command}`)} on ${target(node.target)}`);
      if (node.do === 'web_request') {
        const path = Array.isArray(node.path) ? node.path.map((p) => (typeof p?.text === 'string' ? p.text : '{a value}')).join('') : '';
        requests.add(`${node.method} ${cut(path || '/')} to the web service ${target(node.service)}${node.body !== undefined ? ', with a body' : ''}${Array.isArray(node.headers) ? `, with the headers ${node.headers.map((h) => quoted(h?.name ?? '')).join(', ')}` : ''}`);
      }
    }
    if (typeof node.kind === 'string' && typeof node.id === 'string' && !('do' in node) && !('title' in node)) triggers.set(node.kind, (triggers.get(node.kind) ?? 0) + 1);
    Object.values(node).forEach(visit);
  };
  visit(doc.rule ?? {});
  const count = (map) => [...map.entries()].sort().map(([k, n]) => (n > 1 ? `${k} (${n})` : k)).join(', ');
  const lines = [];
  lines.push(`A home lists it as ${quoted(doc.name ?? '')}${doc.description !== undefined ? `, explained as ${cut(doc.description)}` : ''}`);
  lines.push(`Starts on: ${count(triggers) || 'nothing'}`);
  lines.push(`Commands: ${commands.size ? [...commands].sort().join('; ') : 'none'}`);
  if (protectedKinds.size) lines.push(`Commands a protected kind of device: ${[...protectedKinds].sort().join(', ')}`);
  const others = new Map([...steps].filter(([step]) => step !== 'command'));
  lines.push(`Other steps: ${count(others) || 'none'}`);
  // A web request goes to the host of the web service the person picks, set
  // up in their home's module: the recipe names the service and the path.
  lines.push(`Web requests: ${requests.size ? [...requests].sort().join('; ') : 'none'}`);
  return lines;
}
