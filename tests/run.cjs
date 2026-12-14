const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
let failed = false;
for (const name of fs.readdirSync(__dirname).filter(n => n.endsWith('.cjs') && n !== 'run.cjs').sort()) {
  console.log('\n' + name);
  const result = spawnSync(process.execPath, [path.join(__dirname, name)], { cwd: root, stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0 || result.error) failed = true;
}
process.exitCode = failed ? 1 : 0;
