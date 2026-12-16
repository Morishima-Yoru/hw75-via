const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const reader = require('@the-via/reader');
const vendor = path.dirname(require.resolve('via-keyboards/package.json'));
const output = path.resolve('public', 'definitions');
const hash = createHash('sha256');
const names = [];

// The upstream glob treats Windows backslashes as escapes and silently returns zero keyboards.
function build(version, directory, convert) {
  const root = path.join(vendor, directory);
  const files = fs.readdirSync(root, {recursive: true})
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => path.join(root, name));
  if (!files.length) throw new Error(`No ${version} definitions in ${root}`);
  if (version === 'v3') files.push(path.resolve('definitions', 'hw75.json'));

  const ids = new Set();
  const dest = path.join(output, version);
  fs.mkdirSync(dest, {recursive: true});
  for (const file of files) {
    const definition = convert(require(file));
    const id = definition.vendorProductId;
    if (ids.has(id)) throw new Error(`Duplicate ${version} ID ${id}: ${file}`);
    ids.add(id);
    if (version === 'v3') names.push(definition.name);
    const json = JSON.stringify(definition);
    hash.update(version).update(json);
    const target = path.join(dest, `${id}.json`);
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== json) {
      fs.writeFileSync(target, json);
    }
  }
  return ids;
}

const v2 = build('v2', 'src', reader.keyboardDefinitionV2ToVIADefinitionV2);
const v3 = build('v3', 'v3', reader.keyboardDefinitionV3ToVIADefinitionV3);
const index = {
  version: require('via-keyboards/package.json').version,
  theme: reader.getTheme(),
  vendorProductIds: {v2: [...v2], v3: [...v3].filter((id) => !v2.has(id))},
};
const digest = hash.update(JSON.stringify(index)).digest('hex');
fs.writeFileSync(path.join(output, 'supported_kbs.json'), JSON.stringify({...index, generatedAt: Date.now()}));
fs.writeFileSync(path.join(output, 'keyboard_names.json'), JSON.stringify(names.sort()));
fs.writeFileSync(path.join(output, 'hash.json'), JSON.stringify(digest));
console.log(`Built ${v2.size} V2 and ${v3.size} V3 definitions including HW75.`);
