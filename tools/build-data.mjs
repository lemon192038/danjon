// Builds all generated game data into shared/gen/. Run: npm run build:data
import fs from 'node:fs';
import path from 'node:path';
import { parseLists } from './parse-lists.mjs';
import { WEAPON_TYPES } from '../shared/data/weaponTypes.js';
import { buildWeaponTypeSkill } from './gen/skills.mjs';
import { buildWeapon } from './gen/weapons.mjs';
import { buildJobs } from './gen/jobs.mjs';
import { buildEventJobs } from './gen/eventjobs.mjs';
import { morphNames, morphSkills } from './gen/morph.mjs';
import { MORPH_BY_ID } from '../shared/data/morph.js';
import { RA_ID, RA_SKILLS, RA_WEAPONS } from '../shared/data/robotarm.js';
import { robotArmSkill } from './gen/robotarm.mjs';
import { buildSpells } from './gen/spells.mjs';
import { buildLevelSkills, FAMILIES, BOSS_ARCHETYPES, DUNGEONS } from './gen/content.mjs';

const OUT = path.resolve('shared/gen');
if (process.argv.includes('--if-missing') && fs.existsSync(path.join(OUT, 'index.json'))) process.exit(0);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'types'), { recursive: true });
const weaponNames = parseLists('data/source/weapon_names.md');
const skillNames = parseLists('data/source/weapon_type_skill_names.md');
skillNames.set(39, fs.readFileSync('data/source/tonfa_skill_names.txt', 'utf8').split(/\r?\n/).filter(Boolean));
skillNames.set(RA_ID, RA_SKILLS); weaponNames.set(RA_ID, RA_WEAPONS); // ロボットアーム

const write = (f, o) => fs.writeFileSync(path.join(OUT, f), JSON.stringify(o));
const index = { types: [], counts: {} };
let nSkills = 0, nWeapons = 0;
for (const wt of WEAPON_TYPES) {
  const MN = MORPH_BY_ID[wt.id] && morphNames(MORPH_BY_ID[wt.id]); const sn = MN ? MN.skills : skillNames.get(wt.id), wn = MN ? MN.weapons : weaponNames.get(wt.id);
  if (!sn || sn.length !== 100) throw new Error(`skill names missing for type ${wt.id}`);
  if (!wn || wn.length !== 100) throw new Error(`weapon names missing for type ${wt.id}`);
  const skills = sn.map((n, i) => wt.id === RA_ID ? robotArmSkill(buildWeaponTypeSkill(n, wt, i), n, i) : buildWeaponTypeSkill(n, wt, i));
  const weapons = wn.map((n, i) => buildWeapon(n, wt, i));
  write(`types/${wt.id}.json`, { id: wt.id, skills, weapons, ...(MN ? { formSkills: morphSkills(MORPH_BY_ID[wt.id]) } : {}) });
  nSkills += skills.length; nWeapons += weapons.length;
  index.types.push({ id: wt.id, name: wt.name, weapons: weapons.map(w => [w.id, w.name, w.rar, w.lvl]) });
}
const jobs = [...buildJobs(), ...buildEventJobs()]; // 1,000 base jobs (unchanged) + named event jobs
write('jobs.json', jobs);
write('levelSkills.json', buildLevelSkills());
const spells = buildSpells(); write('spells.json', spells);
write('content.json', { families: FAMILIES, bosses: BOSS_ARCHETYPES, dungeons: DUNGEONS });
index.counts = { weaponTypes: WEAPON_TYPES.length, weaponTypeSkills: nSkills, weapons: nWeapons, uniqueSkills: nWeapons, jobs: jobs.length, spells: spells.length, dungeons: DUNGEONS.length, floors: DUNGEONS.length * 100 };
write('index.json', index);
console.log(index.counts);
