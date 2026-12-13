import fs from 'node:fs';
import path from 'node:path';

const fixturesBase = 'D:/prosemirror-rs/tests/e2e/fixtures';
const tiers = [
  { name: 'Tier 1 (Feature)', dir: 'tier1_feature', min: 95 },
  { name: 'Tier 2 (Boundary)', dir: 'tier2_boundary', min: 95 },
  { name: 'Tier 3 (Interactions)', dir: 'tier3_interactions', min: 19 },
  { name: 'Tier 4 (Workflows)', dir: 'tier4_workflows', min: 5 }
];

let totalCases = 0;
const seenIds = new Set();
const duplicates = [];

for (const t of tiers) {
  const fullDir = path.join(fixturesBase, t.dir);
  const files = fs.readdirSync(fullDir).filter(f => f.endsWith('.json'));
  let tierCases = 0;
  for (const file of files) {
    const json = JSON.parse(fs.readFileSync(path.join(fullDir, file), 'utf8'));
    for (const c of json.cases) {
      tierCases++;
      totalCases++;
      if (seenIds.has(c.id)) {
        duplicates.push(c.id);
      }
      seenIds.add(c.id);
    }
  }
  console.log(`${t.name}: ${files.length} files, ${tierCases} cases (required: >=${t.min})`);
  if (tierCases < t.min) {
    console.error(`FAILED: ${t.name} has ${tierCases} < ${t.min}`);
  }
}

console.log(`\nTotal test cases across all tiers: ${totalCases} (required: >=214)`);
if (duplicates.length > 0) {
  console.error(`DUPLICATE IDS FOUND: ${duplicates.join(', ')}`);
} else {
  console.log(`All ${totalCases} test IDs are 100% UNIQUE.`);
}
