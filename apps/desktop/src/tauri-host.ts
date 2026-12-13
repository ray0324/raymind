import type {
  ClipboardAdapter,
  FileFilter,
  MindmapTreeData,
  OpenFileOptions,
  OpenedFileResult,
  PlatformCapabilities,
  PlatformHost,
  StoredDocumentSnapshot,
  WindowPresentationMode,
} from '@raymind/platform';
import { invoke } from '@tauri-apps/api/core';
import { documentDir, downloadDir, join } from '@tauri-apps/api/path';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { readText as readClipboardText, writeText as writeClipboardText } from '@tauri-apps/plugin-clipboard-manager';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';

function extractBasename(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function ensureSaveExtension(chosenPath: string, filters?: readonly FileFilter[]): string {
  if (!filters || filters.length === 0) return chosenPath;
  const allExts = filters.flatMap((f) => f.extensions).filter(Boolean);
  if (allExts.length === 0) return chosenPath;

  const lower = chosenPath.toLowerCase();
  if (allExts.some((ext) => lower.endsWith(`.${ext.toLowerCase()}`))) {
    return chosenPath;
  }
  return `${chosenPath}.${allExts[0]}`;
}

async function resolveDefaultSavePath(filename: string): Promise<string> {
  // Windows & Linux native save dialogs work most reliably with a full OS-formatted path
  // (existing directory + filename) rather than a bare relative filename.
  if (/[\\/]/.test(filename)) return filename;
  try {
    const dir = await downloadDir();
    if (dir) return await join(dir, filename);
  } catch {
    // Fallback to Documents directory
  }
  try {
    const dir = await documentDir();
    if (dir) return await join(dir, filename);
  } catch {
    // Fallback to bare filename
  }
  return filename;
}

function createTauriClipboard(): ClipboardAdapter {
  let memoryFallback = '';
  return {
    async readText(): Promise<string | null> {
      try {
        const text = await readClipboardText();
        if (text) return text;
      } catch {
        // Fallback to memory buffer if clipboard has non-text content
      }
      return memoryFallback || null;
    },
    async writeText(text: string): Promise<void> {
      memoryFallback = text;
      try {
        await writeClipboardText(text);
      } catch {
        // Keep memory fallback
      }
    },
  };
}

/**
 * Tauri v2 desktop implementation of PlatformHost:
 * - Native OS Open/Save file dialogs via tauri-plugin-dialog
 * - Direct Rust-validated file & AppData draft persistence (zero WKWebView download/scope limits)
 * - Native OS clipboard via tauri-plugin-clipboard-manager
 * - Native window title & macOS overlay safe-area metadata
 */
export function createTauriPlatformHost(): PlatformHost {
  const clipboard = createTauriClipboard();
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let hasExpandedToEditor = false;

  const capabilities: PlatformCapabilities = {
    kind: 'desktop',
    supportsNativeFileSave: true,
    hasNativeMenuBar: true,
    titleBarInsetLeft: isMac ? 76 : 0,
    supportsDragDropPath: true,
  };

  const makeOpenedFileFromPath = (path: string): OpenedFileResult => {
    const readBytes = async (): Promise<Uint8Array> => {
      const raw = await invoke<ArrayBuffer | number[]>('read_mindmap_file', { path });
      return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    };
    return {
      name: extractBasename(path),
      path,
      bytes: readBytes,
      text: async () => new TextDecoder('utf-8').decode(await readBytes()),
    };
  };

  const writeRawFile = async (path: string, bytes: Uint8Array): Promise<void> => {
    try {
      await invoke('write_mindmap_file', bytes, {
        headers: {
          'x-file-path': encodeURIComponent(path),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Surface genuine filesystem / validation errors directly; fall back to headerless
      // base64 JSON IPC if custom-protocol raw binary transport failed (e.g. proxy / postMessage).
      if (
        msg.includes('Unsupported export extension') ||
        msg.includes('exceeds maximum supported size') ||
        msg.includes('Failed to create target directory') ||
        msg.includes('Failed to write file') ||
        msg.includes('Failed to commit file')
      ) {
        throw err;
      }
      await invoke('write_mindmap_file_base64', {
        path,
        dataBase64: bytesToBase64(bytes),
      });
    }
  };

  const saveDocumentSnapshot = async (doc: StoredDocumentSnapshot): Promise<boolean> => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    try {
      await invoke('save_draft_document', {
        id: doc.id,
        json: JSON.stringify(doc),
      });
      return true;
    } catch {
      return false;
    }
  };

  return {
    capabilities,
    clipboard,

    getPreference(key: string): string | null {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },

    setPreference(key: string, value: string): void {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Ignore storage errors
      }
    },

    async loadDocument(id: string): Promise<StoredDocumentSnapshot | null> {
      try {
        const raw = await invoke<string | null>('load_draft_document', { id });
        if (!raw) return null;
        return JSON.parse(raw) as StoredDocumentSnapshot;
      } catch {
        return null;
      }
    },

    saveDocument: saveDocumentSnapshot,

    scheduleAutoSave(
      id: string,
      title: string,
      getTree: () => MindmapTreeData,
      delayMs = 450,
      onSaved?: () => void
    ): void {
      if (saveTimer !== null) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveTimer = null;
        void saveDocumentSnapshot({
          id,
          title,
          updatedAt: Date.now(),
          tree: getTree(),
        }).then((ok) => {
          if (ok && onSaved) onSaved();
        });
      }, delayMs);
    },

    async openFile(options: OpenFileOptions): Promise<OpenedFileResult | null> {
      const selected = await openDialog({
        multiple: false,
        directory: false,
        filters: options.filters?.map((f) => ({
          name: f.name,
          extensions: [...f.extensions],
        })),
      });
      if (!selected || typeof selected !== 'string') return null;
      return makeOpenedFileFromPath(selected);
    },

    async readFileAtPath(path: string): Promise<OpenedFileResult | null> {
      if (!path) return null;
      return makeOpenedFileFromPath(path);
    },

    async saveTextFile(
      filename: string,
      content: string,
      _mime: string,
      filters?: readonly FileFilter[]
    ): Promise<boolean> {
      const defaultPath = await resolveDefaultSavePath(filename);
      const chosen = await saveDialog({
        defaultPath,
        filters: filters?.map((f) => ({
          name: f.name,
          extensions: [...f.extensions],
        })),
      });
      if (!chosen) return false;
      const finalPath = ensureSaveExtension(chosen, filters);
      await writeRawFile(finalPath, new TextEncoder().encode(content));
      return true;
    },

    async saveTextAtPath(
      defaultFilename: string,
      content: string,
      existingPath?: string | null,
      filters?: readonly FileFilter[]
    ): Promise<string | null> {
      let targetPath = existingPath ?? null;
      if (!targetPath) {
        const defaultPath = await resolveDefaultSavePath(defaultFilename);
        const chosen = await saveDialog({
          defaultPath,
          filters: filters?.map((f) => ({
            name: f.name,
            extensions: [...f.extensions],
          })),
        });
        if (!chosen) return null;
        targetPath = ensureSaveExtension(chosen, filters);
      }
      await writeRawFile(targetPath, new TextEncoder().encode(content));
      return targetPath;
    },

    async saveBinaryFile(
      filename: string,
      bytes: Uint8Array,
      _mime: string,
      filters?: readonly FileFilter[]
    ): Promise<boolean> {
      const defaultPath = await resolveDefaultSavePath(filename);
      const chosen = await saveDialog({
        defaultPath,
        filters: filters?.map((f) => ({
          name: f.name,
          extensions: [...f.extensions],
        })),
      });
      if (!chosen) return false;
      const finalPath = ensureSaveExtension(chosen, filters);
      await writeRawFile(finalPath, bytes);
      return true;
    },

    setWindowTitle(title: string, dirty = false): void {
      const formatted =
        title === 'RayMind' ? 'RayMind' : dirty ? `● ${title} — RayMind` : `${title} — RayMind`;
      document.title = formatted;
      void getCurrentWindow().setTitle(formatted).catch(() => {});
    },

    async setWindowMode(mode: WindowPresentationMode): Promise<void> {
      if (mode !== 'editor' || hasExpandedToEditor) return;
      hasExpandedToEditor = true;
      try {
        await invoke('set_window_mode', { mode: 'editor' });
      } catch {
        // Ignore window resize errors
      }
    },
  };
}
