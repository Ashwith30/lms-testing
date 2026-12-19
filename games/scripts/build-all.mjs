import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const appsDir = path.join(rootDir, 'apps');
const hubDir = path.join(rootDir, 'hub');
const distDir = path.join(rootDir, 'dist');
const gamesDistDir = path.join(distDir, 'games');

const VITE_APPS = ['inductive', 'switch', 'grid-digit', 'deductive'];
const MOTION_FILES = ['index.html', 'style.css', 'game.js', 'engine.js', 'levels.js', 'variants.js', 'variants-worker.js', 'fonts'];

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
}

function buildViteApp(slug) {
  const appDir = path.join(appsDir, slug);
  console.log(`\n==> Building ${slug}...`);

  if (slug === 'deductive') {
    const tscBin = path.join(appDir, 'node_modules', 'typescript', 'bin', 'tsc');
    execFileSync(process.execPath, [tscBin, '-b'], {
      cwd: appDir,
      stdio: 'inherit',
    });
  }

  const viteBin = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
  execFileSync(process.execPath, [viteBin, 'build'], {
    cwd: appDir,
    stdio: 'inherit',
  });

  const appDist = path.join(appDir, 'dist');
  const targetDir = path.join(gamesDistDir, slug);
  copyDir(appDist, targetDir);
  console.log(`Copied ${slug}/dist -> dist/games/${slug}`);
}

function copyMotionApp() {
  console.log('\n==> Packaging motion...');
  const srcDir = path.join(appsDir, 'motion');
  const targetDir = path.join(gamesDistDir, 'motion');
  fs.mkdirSync(targetDir, { recursive: true });

  for (const entry of MOTION_FILES) {
    const srcPath = path.join(srcDir, entry);
    const destPath = path.join(targetDir, entry);
    fs.cpSync(srcPath, destPath, { recursive: true, force: true });
  }
  console.log('Copied motion runtime assets -> dist/games/motion');
}

function ensureAppDependencies() {
  const missing = [];
  for (const slug of VITE_APPS) {
    const appDir = path.join(appsDir, slug);
    const viteBin = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!fs.existsSync(viteBin)) {
      missing.push(slug);
      continue;
    }
    if (slug === 'deductive') {
      const tscBin = path.join(appDir, 'node_modules', 'typescript', 'bin', 'tsc');
      if (!fs.existsSync(tscBin)) {
        missing.push(slug);
      }
    }
  }
  if (missing.length > 0) {
    console.error(
      `Missing dependencies for: ${missing.join(', ')}.\nRun "npm run install-all" first.`
    );
    process.exit(1);
  }
}

function main() {
  ensureAppDependencies();

  console.log('Cleaning dist/...');
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(gamesDistDir, { recursive: true });

  console.log('Copying hub shell -> dist/');
  copyDir(hubDir, distDir);
  copyDir(path.join(rootDir, 'shared'), path.join(distDir, 'shared'));

  for (const slug of VITE_APPS) {
    buildViteApp(slug);
  }

  copyMotionApp();

  console.log('\nBuild complete. Ready in dist/:');
  console.log('  - / (Cognitive Games Hub)');
  for (const slug of [...VITE_APPS, 'motion']) {
    console.log(`  - /games/${slug}/`);
  }
}

main();
