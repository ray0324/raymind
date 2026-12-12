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

const productName = tauriConf.productName || 'RayMind';
const version = tauriConf.version || '0.1.0';
const bundleIdentifier = tauriConf.identifier || 'com.raymind.app';

const argv = process.argv.slice(2);
const skipTauriBuild = argv.includes('--dmg-only');

function parseTargetTriple(args) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--target' && args[i + 1]) {
      return args[i + 1];
    }
    if (arg.startsWith('--target=')) {
      return arg.slice('--target='.length);
    }
  }
  return null;
}

function resolveMacArchLabel(triple) {
  if (triple === 'aarch64-apple-darwin') return 'aarch64';
  if (triple === 'x86_64-apple-darwin') return 'x64';
  if (triple === 'universal-apple-darwin') return 'universal';
  return process.arch === 'arm64' ? 'aarch64' : 'x64';
}

const targetTriple = parseTargetTriple(argv);

function buildCleanEnv() {
  const env = { ...process.env };
  // GitHub Actions exposes unset secrets as empty strings; strip empty Apple signing/notarization
  // variables so Tauri CLI treats them as unset instead of attempting empty-credential signing.
  for (const key of [
    'APPLE_CERTIFICATE',
    'APPLE_CERTIFICATE_PASSWORD',
    'APPLE_SIGNING_IDENTITY',
    'APPLE_ID',
    'APPLE_PASSWORD',
    'APPLE_TEAM_ID',
    'APPLE_API_ISSUER',
    'APPLE_API_KEY',
    'APPLE_API_KEY_PATH',
  ]) {
    if (!env[key]?.trim()) {
      delete env[key];
    }
  }
  return env;
}

function ensureMacAppSignature(appPath, env) {
  // Strip any Finder / resource-fork extended attributes before signing or packing
  execFileSync('xattr', ['-cr', appPath], { stdio: 'inherit' });

  // When no Apple Developer certificate is configured, replace Cargo's partial linker-only
  // ad-hoc signature ("Info.plist=not bound", "Sealed Resources=none") with a complete
  // bundle-level ad-hoc seal so codesign --verify passes cleanly.
  if (!env.APPLE_SIGNING_IDENTITY) {
    execFileSync(
      'codesign',
      ['--force', '--deep', '--sign', '-', '--identifier', bundleIdentifier, appPath],
      { stdio: 'inherit' }
    );
  }

  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
}

function runTauriBuild(extraArgs = [], env = buildCleanEnv()) {
  const isWin = process.platform === 'win32';
  const tauriBin = join(desktopDir, 'node_modules', '.bin', isWin ? 'tauri.cmd' : 'tauri');
  const cmd = existsSync(tauriBin) ? tauriBin : 'tauri';
  const fullArgs = ['build', ...extraArgs];
  if (targetTriple) {
    fullArgs.push('--target', targetTriple);
  }
  // Node.js >= 20.12 requires `shell: true` to invoke `.cmd` wrappers on Windows (CVE-2024-27980).
  execFileSync(cmd, fullArgs, {
    cwd: desktopDir,
    stdio: 'inherit',
    shell: isWin,
    env,
  });
}

function packMacDmgOffline(env = buildCleanEnv()) {
  const bundleRoot = targetTriple
    ? join(tauriDir, 'target', targetTriple, 'release', 'bundle')
    : join(tauriDir, 'target', 'release', 'bundle');
  const macosDir = join(bundleRoot, 'macos');
  const dmgDir = join(bundleRoot, 'dmg');
  const appPath = join(macosDir, `${productName}.app`);

  if (!existsSync(appPath)) {
    throw new Error(`Built app bundle not found at: ${appPath}`);
  }

  ensureMacAppSignature(appPath, env);

  // Clean up any stray temp rw.*.dmg from previous failed bundle_dmg.sh runs
  for (const name of readdirSync(macosDir)) {
    if (name.startsWith('rw.') && name.endsWith('.dmg')) {
      rmSync(join(macosDir, name), { force: true });
    }
  }

  mkdirSync(dmgDir, { recursive: true });
  const archLabel = resolveMacArchLabel(targetTriple);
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
