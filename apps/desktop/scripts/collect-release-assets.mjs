import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..', '..', '..');
const tauriTargetDir = join(rootDir, 'apps', 'desktop', 'src-tauri', 'target');

const argv = process.argv.slice(2);
let targetTriple = null;
let outDir = join(rootDir, 'release-assets');

for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--target' && argv[i + 1]) {
    targetTriple = argv[++i];
  } else if (argv[i].startsWith('--target=')) {
    targetTriple = argv[i].slice('--target='.length);
  } else if (argv[i] === '--out' && argv[i + 1]) {
    outDir = resolve(argv[++i]);
  }
}

const bundleRoot = targetTriple
  ? join(tauriTargetDir, targetTriple, 'release', 'bundle')
  : join(tauriTargetDir, 'release', 'bundle');

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const ALLOWED_EXTS = ['.dmg', '.msi', '.exe', '.deb', '.rpm', '.AppImage'];
const collected = [];

function scan(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.endsWith('.app') || entry.name === '_staging') continue;
      scan(full);
    } else if (ALLOWED_EXTS.some((ext) => entry.name.endsWith(ext))) {
      copyFileSync(full, join(outDir, entry.name));
      collected.push(entry.name);
    }
  }
}

scan(bundleRoot);

if (collected.length === 0) {
  console.error(`No release installers found under: ${bundleRoot}`);
  process.exit(1);
}

collected.sort();
console.log(`Collected ${collected.length} release installer(s) into ${outDir}:\n- ${collected.join('\n- ')}`);
