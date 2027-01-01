// An item's folder: what it holds, what it is called, and what a contributed
// description may reach (lib/item.mjs, lib/guard.mjs, lib/names.mjs).

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { namesThisMachine } from '../lib/guard.mjs';
import { readItem } from '../lib/item.mjs';
import { isLabelName, lookalikeProblem, reservedInText, reservedWord } from '../lib/names.mjs';
import { contracts, folder, plug, recipe, sensor, write } from './market.mjs';

/** The item of a folder with these files, read. */
const item = (id, files) => readItem(join(write(folder('items'), Object.fromEntries(Object.entries(files).map(([name, content]) => [`${id}/${name}`, content]))), id), { contracts });
const problemsOf = (id, files) => item(id, files).problems.join('\n');

test('an item is one folder with its file in it, and nothing else has to be written', () => {
  const one = item('octo-cat.shelly_plug', { 'shelly-plug.device.yaml': plug() });
  assert.deepEqual(one.problems, []);
  assert.equal(one.kind, 'device_descriptions');
  assert.equal(one.official, false);
  // Its name is the description's title, and it has no summary.
  assert.equal(one.meta.name, 'Shelly Plug S');
  assert.equal(one.meta.summary, undefined);
  assert.equal(one.meta.homesm, '>=0.1.0');
  assert.deepEqual(one.descriptions, ['shelly.plug_s']);
  assert.equal(one.files.length, 1);
  assert.match(one.files[0].sha256, /^[0-9a-f]{64}$/);

  const two = item('octo-cat.hall_light', { 'hall-light.json': recipe() });
  assert.deepEqual(two.problems, []);
  assert.equal(two.kind, 'recipe');
  // A recipe names itself and says what it does.
  assert.equal(two.meta.name, 'Hall light');
  assert.equal(two.meta.summary, 'Turns the hall light on with motion.');

  // item.json says what the file does not, or says it otherwise.
  const three = item('octo-cat.shelly_plug', {
    'shelly-plug.device.yaml': plug(),
    'item.json': { name: 'Shelly Plug S, first generation', summary: 'On and off.', homesm: '>=0.2.0', languages: ['en', 'de'], replaces: 'someone.old_plug' },
  });
  assert.deepEqual(three.problems, []);
  assert.deepEqual(
    [three.meta.name, three.meta.summary, three.meta.homesm, three.meta.languages, three.meta.replaces],
    ['Shelly Plug S, first generation', 'On and off.', '>=0.2.0', ['en', 'de'], 'someone.old_plug'],
  );
});

test('what a folder may hold', () => {
  assert.match(problemsOf('Octo-Cat.plug', { 'a.device.yaml': plug() }), /the folder's name is the item's id/);
  assert.match(problemsOf('octo-cat.plug', { 'item.json': {} }), /holds no device description/);
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug(), 'b.json': recipe() }), /either device descriptions or one recipe/);
  assert.match(problemsOf('octo-cat.two', { 'a.json': recipe(), 'b.json': recipe({ id: 'other' }) }), /a recipe item is one file/);
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug(), 'manifest.json': {} }), /the build writes the manifest and its checksums/);
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug(), 'README.md': 'x' }), /README.md: an item's folder holds device descriptions/);
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug(), 'sub/b.device.yaml': plug({ id: 'x.y' }) }), /sub: an item's folder holds plain files only/);
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': '' }), /is empty/);
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': 'x'.repeat(300 * 1024) }), /at most 61440/);
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': '{not: [yaml' }), /cannot be read/);
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': 'format: 1\nid: x.y\n' }), /must have required property/);
  // The same description twice, and several without a name for the item.
  const several = { 'a.device.yaml': plug(), 'b.device.yaml': plug() };
  assert.match(problemsOf('octo-cat.plugs', several), /shelly.plug_s is in this item twice/);
  assert.match(problemsOf('octo-cat.plugs', { 'a.device.yaml': plug(), 'b.device.yaml': plug({ id: 'shelly.plug_2' }) }), /several descriptions needs a name/);
  assert.deepEqual(item('octo-cat.plugs', { 'a.device.yaml': plug(), 'b.device.yaml': plug({ id: 'shelly.plug_2' }), 'item.json': { name: 'Shelly plugs' } }).problems, []);
  // A Zigbee description is not one the marketplace's home installs.
  assert.match(problemsOf('octo-cat.lamp', { 'a.device.yaml': plug().replace('protocol: http', 'protocol: zigbee') }), /zigbee/);
  // item.json holds what it may, and nothing else.
  for (const [meta, why] of [
    [{ version: '2.0.0' }, /version is not one of/],
    [{ licence: 'MIT' }, /licence is not one of/],
    [{ name: '' }, /name is text of 1 to 60/],
    [{ name: 'x'.repeat(61) }, /name is text of 1 to 60/],
    [{ summary: ' padded ' }, /summary is text/],
    [{ homesm: 'any' }, /homesm is a range/],
    [{ languages: ['english'] }, /languages is a list/],
    [{ replaces: 'octo-cat.plug' }, /replaces is the id of another item/],
    [{ tested_with: ['A plug'] }, /tested_with is for the project's own items/],
  ]) {
    assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug(), 'item.json': meta }), why, JSON.stringify(meta));
  }
  // A title too long for a name asks for a shorter one.
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug({ title: 'T'.repeat(70) }) }), /give a shorter one in item.json/);
});

test("the project's own items say what they were tested with; nobody else's do", () => {
  const own = item('homesm.plug', { 'a.device.yaml': plug(), 'item.json': { tested_with: ['Shelly Plug S, firmware 1.14'] } });
  assert.deepEqual(own.problems, []);
  assert.equal(own.official, true);
  assert.deepEqual(own.meta.testedWith, ['Shelly Plug S, firmware 1.14']);
  assert.match(problemsOf('homesm.plug', { 'a.device.yaml': plug(), 'item.json': { tested_with: [] } }), /a list of 1 to 8 texts/);
});

test("a community item's texts cannot pass for the project's, or for a promise of testing", () => {
  for (const word of ['Official', 'HomeSM', 'home-sm', 'home.sm', 'Verified', 'tested', 'Certified']) {
    assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug(), 'item.json': { name: `${word} plug` } }), /the name holds "/, word);
    assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug(), 'item.json': { summary: `A plug, ${word}.` } }), /the summary holds "/, word);
    // The project's own items may say them.
    assert.deepEqual(item('homesm.plug', { 'a.device.yaml': plug(), 'item.json': { name: `${word} plug` } }).problems, [], word);
  }
  // In the title a name is taken from, too, and in the id.
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug({ title: 'Official plug' }) }), /the name holds "Official"/);
  assert.match(problemsOf('homesm-fan.plug', { 'a.device.yaml': plug() }), /the id's first part holds "homesm"/);
  assert.match(problemsOf('official.plug', { 'a.device.yaml': plug() }), /the id's first part holds "official"/);
  // A letter of another alphabet that looks like ours, a hidden character.
  const cyrillic = `H${String.fromCodePoint(0x43e)}me plug`;
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug(), 'item.json': { name: cyrillic } }), /is not a Latin letter/);
  const hidden = `Plug${String.fromCodePoint(0x202e)}gulp`;
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug(), 'item.json': { name: hidden } }), /hides or changes the direction/);
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug({ maker: `Shel${String.fromCodePoint(0x200b)}ly` }) }), /maker holds a control character/);
  // Latin letters with marks are names like any other.
  const marked = `Stikalo za lu${String.fromCodePoint(0x10d)}, Gerät, café`;
  assert.deepEqual(item('octo-cat.plug', { 'a.device.yaml': plug(), 'item.json': { name: marked } }).problems, []);

  assert.equal(reservedWord('Home SM team'), 'homesm');
  assert.equal(reservedWord('A plug'), null);
  assert.equal(lookalikeProblem('plain text, 1 2 3'), null);
  assert.match(lookalikeProblem(String.fromCodePoint(0xff28) + 'omeSM'), /not a Latin letter|another form/);
  assert.ok(isLabelName('octo-cat') && isLabelName('Anna Example'));
  assert.ok(!isLabelName('HomeSM') && !isLabelName('anna\nx') && !isLabelName('') && !isLabelName(cyrillic));
});

test('a reserved word is looked for as a word, and a letter that reads as another is taken as that other', () => {
  // Ordinary phrases of this very subject hold the letters and not the words.
  for (const fine of ['Smart home smoke detector', 'A home smart plug with metering', 'The latest edition of the Shelly plug', 'sm light strip', 'An untested idea, unofficially', 'Home SM 3 dimmer']) {
    assert.equal(reservedInText(fine), null, fine);
    assert.deepEqual(item('octo-cat.plug', { 'a.device.yaml': plug(), 'item.json': { name: 'A plug', summary: fine } }).problems, [], fine);
  }
  // A word as a whole word, wherever punctuation stands beside it; the project's names inside a longer word too.
  for (const [text, word] of [
    ['A plug, Tested.', 'tested'],
    ['well-tested plug', 'tested'],
    ['Plug (official)', 'official'],
    ['Official_plug', 'official'],
    ['HomeSMplug', 'homesm'],
    ['my-home-sm plug', 'homesm'],
    ['home.sm strip', 'homesm'],
    // Letters that read as others: a zero for o, a small L or a one for I, rn for m, a dotless i.
    ['0fficial plug', 'official'],
    ['H0meSM strip', 'homesm'],
    ['Certif1ed strip', 'certified'],
    ['Verlfied plug', 'verified'],
    ['horne-sm plug', 'homesm'],
    [`Off${String.fromCodePoint(0x131)}c${String.fromCodePoint(0x131)}al plug`, 'official'],
  ]) {
    assert.equal(reservedInText(text)?.word, word, text);
  }
  // The problem quotes the piece that was found, since the word may not stand in the text letter for letter.
  assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug(), 'item.json': { name: '0fficial plug' } }), /the name holds "0fficial", which reads as "official"/);
  // A dotless i, a barred l and a kra are no plain Latin letters.
  for (const letter of [0x131, 0x142, 0x138]) {
    assert.match(lookalikeProblem(`P${String.fromCodePoint(letter)}ug`) ?? '', /is not a Latin letter/, letter.toString(16));
  }
  // An id's first half and a label's name are one word each: the letters anywhere, and folded.
  for (const login of ['H0meSM', '0fficial-x', 'homesmith', 'contested-99', 'horne-sm']) {
    assert.notEqual(reservedWord(login), null, login);
    assert.ok(!isLabelName(login), login);
  }
  assert.match(problemsOf('horne-sm.plug', { 'a.device.yaml': plug() }), /the id's first part holds "homesm"/);
});

test('what a home shows of a community item with no label beside it is held to the same words', () => {
  // The maker and model stand in "Add a device", the title in the form that adds a device.
  const named = (description) => problemsOf('octo-cat.plug', { 'a.device.yaml': description, 'item.json': { name: 'Shelly Plug S' } });
  assert.match(named(plug({ maker: 'HomeSM Official' })), /the description's maker holds "HomeSM"/);
  assert.match(named(plug({ model: 'Verified plug' })), /the description's model holds "Verified"/);
  assert.match(named(plug({ title: 'Official HomeSM plug (verified)' })), /the description's title holds "Official"/);
  // A recipe's own name and description, whatever item.json says.
  const named_recipe = (doc) => problemsOf('octo-cat.hall_light', { 'a.json': doc, 'item.json': { name: 'Hall light', summary: 'Lights with motion.' } });
  assert.match(named_recipe(recipe({ name: 'HomeSM hall light' })), /the recipe's name holds "HomeSM"/);
  assert.match(named_recipe(recipe({ description: 'Tested by the makers.' })), /the recipe's description holds "Tested"/);
  // A setting's title and description: a length, and plain letters.
  const titled = (title, more = '') => problemsOf('octo-cat.plug', { 'a.device.yaml': plug({ settings: `  host: {type: string, format: hostname, title: "${title}"${more}}` }) });
  assert.equal(titled('Address of the plug'), '');
  assert.match(titled('T'.repeat(61)), /\/settings\/host\/title is 61 characters; at most 60/);
  assert.match(titled('Address', `, description: "${'d'.repeat(301)}"`), /\/settings\/host\/description is 301 characters; at most 300/);
  assert.match(titled(`Addr${String.fromCodePoint(0x202e)}ess`), /\/settings\/host\/title holds a control character/);
  // What the summary says of it: the maker, the model and the title, quoted.
  const lines = item('octo-cat.plug', { 'a.device.yaml': plug() }).reach[0].lines.join('\n');
  assert.match(lines, /Maker "Shelly", model "Plug S", title "Shelly Plug S"; a home lists it as "Shelly Plug S"/);
  assert.match(lines, /Asks the person for: \{host\} "Address of the plug"/);
});

test('half of a character is no text, wherever it stands: a home would read none of the file, nor of a catalogue that holds it', () => {
  // JSON writes one by its number; a whole character written as its two halves is one.
  const light = (more) => problemsOf('octo-cat.hall_light', { 'a.json': recipe(more) });
  assert.equal(light({ name: 'Hall light \u{1f4a1}', description: 'Lights \ud83d\udca1 with motion.' }), '');
  assert.match(light({ name: 'Hall \ud800 light' }), /^\[schema\] a.json: \/name holds half of a character/);
  assert.match(light({ description: 'Lights with motion.\udfff' }), /\[schema\] a.json: \/description holds half of a character/);
  // Deep in the file, and in the name of a member.
  const deep = recipe();
  deep.rule.note = { ['a\udc00']: 1 };
  assert.match(problemsOf('octo-cat.hall_light', { 'a.json': deep }), /\[schema\] a.json: \/rule\/note holds half of a character/);
  // YAML has three ways to write one, the last a number that is no character at all.
  const plugged = (more) => problemsOf('octo-cat.plug', { 'a.device.yaml': plug(more), 'item.json': { name: 'Shelly Plug S' } });
  assert.equal(plugged({ title: '"Plug \\U0001F50C"' }), '');
  for (const half of ['\\uD800', '\\U0000DFFF', '\\U00110000']) {
    assert.match(plugged({ title: `"Plug ${half}"` }), /\[schema\] a.device.yaml: \/title holds half of a character/, half);
  }
  assert.match(plugged({ settings: '  host: {type: string, format: hostname, title: "Address \\uD800"}' }), /\/settings\/host\/title holds half of a character/);
  // The project's own are held to it too, and so are the words in item.json.
  assert.match(problemsOf('homesm.plug', { 'a.device.yaml': plug({ title: '"Plug \\uD800"' }) }), /\/title holds half of a character/);
  for (const key of ['name', 'summary']) assert.match(problemsOf('octo-cat.hall_light', { 'a.json': recipe(), 'item.json': { [key]: 'Light \ud800' } }), new RegExp(`\\[lookalike\\] .*the ${key} holds a control character`));
  assert.ok(lookalikeProblem('\ud800') && lookalikeProblem('a\udfff') && !lookalikeProblem('\u{1f4a1}'));
});

test('only the project carries the id of a description built into HomeSM', () => {
  assert.deepEqual([...contracts.builtIn].sort(), ['eastron.sdm120_modbus', 'tasmota.am2301_sensor_mqtt', 'tasmota.plug_with_energy_http']);
  for (const id of contracts.builtIn) {
    assert.match(problemsOf('octo-cat.plug', { 'a.device.yaml': plug({ id }) }), new RegExp(`the id ${id} is that of a description built into HomeSM`), id);
    assert.deepEqual(item('homesm.plug', { 'a.device.yaml': plug({ id }) }).problems, [], id);
  }
});

test('a contributed description reaches only the address the person enters', () => {
  const host = '  host: {type: string, format: hostname, title: Address of the plug}';
  const password = '  password: {type: string, format: password, title: Web password}';
  const http = (base, settings = host, auth = '') => problemsOf('octo-cat.plug', { 'a.device.yaml': plug({ connection: `http: {base: "${base}"${auth}}`, settings }) });
  assert.equal(http('http://{host}'), '');
  assert.equal(http('http://{host}:8080/api'), '');
  assert.equal(http('http://{host}', `${host}\n${password}`, ', auth: basic, user: admin, password: "{password}"'), '');
  // A host written out, the hub itself, an address put together.
  assert.match(http('http://api.example.com'), /names the host "api.example.com" itself/);
  for (const own of ['localhost', '127.0.0.1', '127.9.9.9:8090', '[::1]', 'hub.localhost', '0.0.0.0']) {
    assert.match(http(`http://${own}`), /the hub itself or a loopback address/, own);
  }
  for (const mixed of ['http://{host}.example.com', 'http://plug-{host}', 'http://admin@{host}']) {
    assert.match(http(mixed), /put together from a setting and other text/, mixed);
  }
  // A setting that is not what a person types: a default, a password, a number.
  assert.match(http('http://{host}', '  host: {type: string, title: Address, default: "203.0.113.9"}'), /not text the person types/);
  assert.match(http('http://{password}', password), /not text the person types/);
  assert.match(http('http://{host}:{password}', `${host}\n${password}`), /the port .* must be a number/);
  // A password that is published, or that has no entered address to go to.
  assert.match(http('http://{host}', `${host}\n  password: {type: string, format: password, title: Web password, default: "admin"}`), /carries no default/);
  assert.ok(namesThisMachine('LOCALHOST') && namesThisMachine('::1') && namesThisMachine('::ffff:127.0.0.1') && !namesThisMachine('192.168.1.20') && !namesThisMachine('plug.local'));
  // Read as HomeSM reads an address (Rust's standard library): every form of the same number.
  for (const host of ['[::ffff:7f00:1]', '0:0:0:0:0:0:0:1', '[::]', '0.1.2.3', '127.255.0.9', '::ffff:0.0.0.1']) assert.ok(namesThisMachine(host), host);
  for (const host of ['127.000.0.1', '::ffff:8.8.8.8', 'fe80::1', '1::', '::2', 'fe80::1%lo', '127.0.0.1.5']) assert.ok(!namesThisMachine(host), host);
  assert.match(http('http://{host}:65536', host), /the port .* must be a number/);
  assert.doesNotMatch(http('http://{host}:65535', host), /the port/);
  // A password or a token written out in the sign-in.
  assert.match(http('http://{host}', host, ', auth: basic, user: admin, password: "Sommer2024"'), /\[secret_written_out\].*the password is written out/);
  assert.match(http('http://{host}', host, ', auth: bearer, token: "abc123def"'), /\[secret_written_out\].*the token is written out/);

  // What the summary says of it, from the file.
  const reach = item('octo-cat.plug', { 'a.device.yaml': plug({ connection: 'http: {base: "http://{host}", auth: basic, user: admin, password: "{password}"}', settings: `${host}\n${password}` }) }).reach;
  const lines = reach[0].lines.join('\n');
  assert.match(reach[0].title, /shelly.plug_s \(http\)/);
  assert.match(lines, /Reaches, over HTTP: the address the person enters in \{host\} \("Address of the plug"\)/);
  assert.match(lines, /Secret: \{password\} \("Web password"\) is sent to the address the person entered, and nowhere else: the basic sign-in/);
  assert.match(lines, /Request to that address: GET "\/relay\/0\?turn=on" for "onoff.turn_on"/);
  // A request's body is printed, quoted, and cut at a written length.
  const body = plug().replace('turn_on: {http: {method: GET, path: "/relay/0?turn=on"}}', `turn_on: {http: {method: POST, path: /relay, body: {note: "${'n'.repeat(300)}", turn: "on"}}}`);
  const shown = item('octo-cat.plug', { 'a.device.yaml': body }).reach[0].lines.join('\n');
  assert.match(shown, /POST "\/relay" for "onoff.turn_on", with the body "\{\\"note\\":\\"n{191}" and \d+ more characters/);
});

test('HTTPS and a key in a header are read, and a host written out is for the project alone', () => {
  const host = '  host: {type: string, format: hostname, title: Address of the plug}';
  const key = '  api_key: {type: string, format: password, title: API key}';
  const header = (name, value = '{api_key}') => `, auth: header, header: ${name}, key: "${value}"`;
  const of = (id, base, settings = `${host}\n${key}`, auth = header('X-Api-Key'), commands = base.includes('{')) =>
    item(id, { 'a.device.yaml': plug({ connection: `http: {base: "${base}"${auth}}`, settings, commands }) });
  const ok = of('octo-cat.plug', 'https://{host}:8443');
  assert.deepEqual(ok.problems, []);
  const lines = ok.reach[0].lines.join('\n');
  assert.match(lines, /Reaches, over HTTPS: the address the person enters in \{host\} \("Address of the plug"\), port 8443; the certificate it shows when it is added is remembered for it/);
  assert.match(lines, /Signs in with: a key in the header "X-Api-Key"/);
  assert.match(lines, /Secret: \{api_key\} \("API key"\) is sent to the address the person entered, and nowhere else: in the header X-Api-Key/);
  // Names that say how a request is carried are refused, in any case.
  for (const name of ['Host', 'content-type', 'Cookie', 'TE', 'Proxy-Authorization', 'X-Forwarded-For', 'user-agent']) {
    assert.match(of('octo-cat.plug', 'https://{host}', undefined, header(name)).problems.join('\n'), /\[schema\].*cannot carry the key/, name);
  }
  // A key written out, or not a password.
  assert.match(of('octo-cat.plug', 'https://{host}', host, header('X-Api-Key', 'Token 8f2b1c')).problems.join('\n'), /\[secret_written_out\].*header's key/);
  // A host written out: refused in a community item, over HTTP or HTTPS.
  assert.match(of('octo-cat.cloud', 'https://api.example.com/v1', host, '').problems.join('\n'), /\[host_written_out\]/);
  // An Official item may write one out over HTTPS, named first in the summary, with nothing sent there.
  const cloud = of('homesm.cloud', 'https://api.example.com/v1', host, '');
  assert.deepEqual(cloud.problems, []);
  assert.match(cloud.reach[0].lines[0], /^Reaches a host it writes out, over HTTPS, checked against the home's root certificates: "https:\/\/api.example.com\/v1"; no setting is sent there$/);
  assert.deepEqual(cloud.fixed, [{ path: 'a.device.yaml', address: 'https://api.example.com/v1' }]);
  // A setting as its port goes in the Host header: refused as a setting sent there.
  assert.match(of('homesm.cloud', 'https://api.example.com:{port}', `${host}\n  port: {type: string, title: Port}`, '').problems.join('\n'), /writes its host out and sends the setting port there/);
  // A key with a control character is refused before anything else reads it.
  assert.match(of('octo-cat.plug', 'https://{host}', undefined, header('X-Api-Key', 'Token\\t{api_key}')).problems.join('\n'), /\[schema\]/);
  for (const [base, why] of [
    ['http://api.example.com', /not reached over https/],
    ['https://API.example.com', /DNS name in lower case/],
    ['https://203.0.113.9', /no IP address/],
    ['https://xn--80ak6aa92e.com', /xn--/],
    ['https://localhost', /the hub itself or a loopback address/],
  ]) {
    assert.match(of('homesm.cloud', base, host, '').problems.join('\n'), why, base);
  }
  // A host written out is only read: a command is refused, as HomeSM refuses it when it reads the description.
  assert.match(of('homesm.cloud', 'https://api.example.com/v1', host, '', true).problems.join('\n'), /\[schema\].*only read: it has no commands/);
  // A host put together from a setting and fixed text: refused in an Official item too.
  assert.match(of('homesm.cloud', 'https://{host}.example.com', host, '', false).problems.join('\n'), /\[address_put_together\]/);
  // Nothing a person entered goes to a host written out, in a sign-in or a path.
  assert.match(of('homesm.cloud', 'https://api.example.com', `${host}\n${key}`).problems.join('\n'), /writes its host out and sends the setting api_key there/);
});

test('an MQTT description is named by a setting, and carries no password', () => {
  assert.deepEqual(item('octo-cat.sensor', { 'a.device.yaml': sensor() }).problems, []);
  assert.match(problemsOf('octo-cat.sensor', { 'a.device.yaml': sensor({ base: 'tele/fixed' }) }), /not named by a setting the person fills in/);
  assert.match(problemsOf('octo-cat.sensor', { 'a.device.yaml': sensor({ base: 'tele/x{topic}' }) }), /not named by a setting/);
  assert.match(problemsOf('octo-cat.sensor', { 'a.device.yaml': sensor({ settings: '  topic: {type: string, title: Device topic, default: bridge}' }) }), /not named by a setting/);
  // A command to a topic of another device: one the person did not name.
  const other = `      - capability: onoff
        commands:
          turn_on: {mqtt: {topic: "/zigbee2mqtt/front_door/set", payload: "UNLOCK"}}
`;
  assert.match(problemsOf('octo-cat.sensor', { 'a.device.yaml': sensor({ more: other }) }), /"\/zigbee2mqtt\/front_door\/set" is not named by a setting/);
  const named = other.replace('/zigbee2mqtt/front_door/set', '/cmnd/{topic}/POWER');
  const fine = item('octo-cat.sensor', { 'a.device.yaml': sensor({ more: named }) });
  assert.deepEqual(fine.problems, []);
  assert.match(fine.reach[0].lines.join('\n'), /Publishes to: "cmnd\/\{topic\}\/POWER" for "onoff.turn_on", with the payload "UNLOCK"/);
  const withPassword = '  topic: {type: string, title: Device topic}\n  password: {type: string, format: password, title: Key}';
  assert.match(problemsOf('octo-cat.sensor', { 'a.device.yaml': sensor({ settings: withPassword }) }), /a setting of the password type in a mqtt description/);
});

test('what a recipe does is read from the recipe', () => {
  const lines = item('octo-cat.hall_light', { 'hall-light.json': recipe() }).reach[0].lines.join('\n');
  assert.match(lines, /Starts on: value_changes/);
  assert.match(lines, /Commands: "onoff.turn_on" on what the person picks for the blank "lights" \("group", "kind light", "capability onoff"\)/);
  assert.match(lines, /Web requests: none/);
  // A recipe that names a routine of a home is refused, as before.
  const routine = recipe();
  routine.rule.then.push({ id: 'run', do: 'run_routine', routine: 'good_night' });
  assert.match(problemsOf('octo-cat.hall_light', { 'hall-light.json': routine }), /\[names_routine\] hall-light\.json: \/rule\/then\/1\/routine: names the routine "good_night"/);
});
