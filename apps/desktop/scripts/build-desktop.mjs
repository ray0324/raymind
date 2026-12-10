import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(__dirname, '..');
const tauriDir = join(desktopDir, 'src-tauri');
const tauriConf = JSON.parse(readFileSync(join(tauriDir, 'tauri.conf.json'), 'utf8'));

const productName = tauriConf.productName || 'Mindmap Studio';
const version = tauriConf.version || '0.1.0';
const bundleIdentifier = tauriConf.identifier || 'com.mindmap.studio';
const skipTauriBuild = process.argv.includes('--dmg-only');

function ensureMacAppSignature(appPath) {
  // Strip any Finder / resource-fork extended attributes before signing or packing
  execFileSync('xattr', ['-cr', appPath], { stdio: 'inherit' });

  // When no Apple Developer certificate is configured, replace Cargo's partial linker-only
  // ad-hoc signature ("Info.plist=not bound", "Sealed Resources=none") with a complete
  // bundle-level ad-hoc seal so codesign --verify passes cleanly.
  if (!process.env.APPLE_SIGNING_IDENTITY) {
    execFileSync(
      'codesign',
      ['--force', '--deep', '--sign', '-', '--identifier', bundleIdentifier, appPath],
      { stdio: 'inherit' }
    );
  }

  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
}

function runTauriBuild(extraArgs = []) {
  const tauriBin = join(desktopDir, 'node_modules', '.bin', process.platform === 'win32' ? 'tauri.cmd' : 'tauri');
  const cmd = existsSync(tauriBin) ? tauriBin : 'tauri';
  execFileSync(cmd, ['build', ...extraArgs], {
    cwd: desktopDir,
    stdio: 'inherit',
  });
}

function packMacDmgOffline() {
  const bundleRoot = join(tauriDir, 'target', 'release', 'bundle');
  const macosDir = join(bundleRoot, 'macos');
  const dmgDir = join(bundleRoot, 'dmg');
  const appPath = join(macosDir, `${productName}.app`);

  if (!existsSync(appPath)) {
    throw new Error(`Built app bundle not found at: ${appPath}`);
  }

  ensureMacAppSignature(appPath);

  // Clean up any stray temp rw.*.dmg from previous failed bundle_dmg.sh runs
  for (const name of readdirSync(macosDir)) {
    if (name.startsWith('rw.') && name.endsWith('.dmg')) {
      rmSync(join(macosDir, name), { force: true });
    }
  }

  mkdirSync(dmgDir, { recursive: true });
  const archLabel = process.arch === 'arm64' ? 'aarch64' : process.arch;
  const dmgFilename = `${productName}_${version}_${archLabel}.dmg`;
  const outDmgPath = join(dmgDir, dmgFilename);
  const stagingDir = join(dmgDir, '_staging');

  rmSync(stagingDir, { recursive: true, force: true });
  rmSync(outDmgPath, { force: true });
  mkdirSync(stagingDir, { recursive: true });

  try {
    // Copy .app preserving symlinks & executable modes, plus /Applications drop link
    cpSync(appPath, join(stagingDir, `${productName}.app`), {
      recursive: true,
      verbatimSymlinks: true,
    });
    symlinkSync('/Applications', join(stagingDir, 'Applications'));

    // Single-pass offline compressed DMG creation (never mounts /Volumes -> zero "Resource busy" failures)
    execFileSync(
      'hdiutil',
      [
        'create',
        '-volname',
        productName,
        '-srcfolder',
        stagingDir,
        '-ov',
        '-format',
        'UDZO',
        '-imagekey',
        'zlib-level=9',
        outDmgPath,
      ],
      { stdio: 'inherit' }
    );

    const sizeMb = (statSync(outDmgPath).size / (1024 * 1024)).toFixed(2);
    console.log(`\n✓ macOS App: ${appPath}`);
    console.log(`✓ macOS DMG: ${outDmgPath} (${sizeMb} MB)\n`);
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }
}

if (process.platform === 'darwin') {
  if (!skipTauriBuild) {
    runTauriBuild(['--bundles', 'app']);
  }
  packMacDmgOffline();
} else {
  if (!skipTauriBuild) {
    runTauriBuild();
  }
}
