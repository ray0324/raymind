import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const rawArg = process.argv[2]?.trim();
if (!rawArg) {
  console.error('Usage: node scripts/sync-version.mjs <version|vX.Y.Z>');
  process.exit(1);
}

const version = rawArg.replace(/^v/, '');
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`Invalid semver version: "${rawArg}" (expected X.Y.Z or X.Y.Z-prerelease)`);
  process.exit(1);
}

function updateJsonVersion(relPath) {
  const fullPath = join(rootDir, relPath);
  const content = readFileSync(fullPath, 'utf8');
  const parsed = JSON.parse(content);
  if (parsed.version === version) return false;
  const updated = content.replace(
    /("version"\s*:\s*")[^"]+(")/,
    `$1${version}$2`
  );
  if (updated === content) {
    throw new Error(`Failed to update "version" field in ${relPath}`);
  }
  writeFileSync(fullPath, updated, 'utf8');
  return true;
}

function updateCargoPackageVersion(relPath) {
  const fullPath = join(rootDir, relPath);
  const content = readFileSync(fullPath, 'utf8');
  const updated = content.replace(
    /(\[package\][\s\S]*?^\s*version\s*=\s*")[^"]+(")/m,
    `$1${version}$2`
  );
  if (updated === content) {
    // Check if already equal
    if (new RegExp(`\\[package\\][\\s\\S]*?^\\s*version\\s*=\\s*"${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'm').test(content)) {
      return false;
    }
    throw new Error(`Failed to update [package] version in ${relPath}`);
  }
  writeFileSync(fullPath, updated, 'utf8');
  return true;
}

const jsonTargets = [
  'package.json',
  'apps/web/package.json',
  'apps/desktop/package.json',
  'apps/desktop/src-tauri/tauri.conf.json',
];

const changed = [];
for (const file of jsonTargets) {
  if (updateJsonVersion(file)) changed.push(file);
}
if (updateCargoPackageVersion('apps/desktop/src-tauri/Cargo.toml')) {
  changed.push('apps/desktop/src-tauri/Cargo.toml');
}

if (changed.length > 0) {
  console.log(`Synced RayMind version to ${version} in:\n- ${changed.join('\n- ')}`);
} else {
  console.log(`RayMind version is already ${version}.`);
}
