import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const appsDir = path.join(rootDir, 'apps');
const VITE_APPS = ['inductive', 'switch', 'grid-digit', 'deductive'];

for (const slug of VITE_APPS) {
  const appDir = path.join(appsDir, slug);
  if (!fs.existsSync(path.join(appDir, 'package.json'))) {
    console.warn(`Skipping ${slug}: missing package.json`);
    continue;
  }

  console.log(`\n==> Installing dependencies for ${slug}...`);
  execSync('npm install', {
    cwd: appDir,
    stdio: 'inherit',
  });
}

console.log('\nAll app dependencies installed.');
