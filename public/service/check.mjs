import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const project = fileURLToPath(new URL('../../', import.meta.url));
const files = ['server.js', 'data.js', 'reports.js', 'city-water.js', 'philadelphia-water.js', 'water-summary.js', 'public/main.js', 'public/map.js', 'public/explorer.js', 'public/explorer-model.js', 'public/map-projection.js', 'public/cities-data.js', 'public/schools.js', 'public/states.js', 'public/service/server.mjs', 'public/service/providers.mjs', 'public/service/domain.mjs', 'public/service/store.mjs', 'public/service/moderate.mjs'];
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { cwd: project, encoding: 'utf8' });
  if (result.status !== 0) { console.error(result.stderr || `Could not check ${file}`); process.exit(1); }
}
console.log(`Syntax checks passed for ${files.length} application modules.`);
