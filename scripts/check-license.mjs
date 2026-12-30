import fs from 'node:fs';

const metadata = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const license = fs.readFileSync(new URL('../LICENSE', import.meta.url), 'utf8');
const notice = fs.readFileSync(new URL('../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8');
const three = fs.readFileSync(new URL('../THIRD_PARTY_THREE_LICENSE.txt', import.meta.url), 'utf8');

if (metadata.license !== 'AGPL-3.0-or-later') throw new Error('package.json must identify AGPL-3.0-or-later');
if (!license.includes('GNU AFFERO GENERAL PUBLIC LICENSE') || !license.includes('Version 3, 19 November 2007')) {
  throw new Error('LICENSE must contain the unmodified GNU Affero GPL version 3 text');
}
if (!notice.includes('three') || !three.includes('MIT License')) throw new Error('Three.js MIT notice is missing');

console.log('License metadata and bundled Three.js notice are present.');
