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
import { getCurrentWindow } from '@tauri-apps/api/window';
import { readText as readClipboardText, writeText as writeClipboardText } from '@tauri-apps/plugin-clipboard-manager';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';

function extractBasename(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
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
      const raw = await invoke<ArrayBuffer>('read_mindmap_file', { path });
      return new Uint8Array(raw);
    };
    return {
      name: extractBasename(path),
      path,
      bytes: readBytes,
      text: async () => new TextDecoder('utf-8').decode(await readBytes()),
    };
  };

  const writeRawFile = async (path: string, bytes: Uint8Array): Promise<void> => {
    await invoke('write_mindmap_file', bytes, {
      headers: {
        'x-file-path': encodeURIComponent(path),
      },
    });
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
      const chosen = await saveDialog({
        defaultPath: filename,
        filters: filters?.map((f) => ({
          name: f.name,
          extensions: [...f.extensions],
        })),
      });
      if (!chosen) return false;
      await writeRawFile(chosen, new TextEncoder().encode(content));
      return true;
    },

    async saveTextAtPath(
      defaultFilename: string,
      content: string,
      existingPath?: string | null,
      filters?: readonly FileFilter[]
    ): Promise<string | null> {
      const targetPath =
        existingPath ??
        (await saveDialog({
          defaultPath: defaultFilename,
          filters: filters?.map((f) => ({
            name: f.name,
            extensions: [...f.extensions],
          })),
        }));
      if (!targetPath) return null;
      await writeRawFile(targetPath, new TextEncoder().encode(content));
      return targetPath;
    },

    async saveBinaryFile(
      filename: string,
      bytes: Uint8Array,
      _mime: string,
      filters?: readonly FileFilter[]
    ): Promise<boolean> {
      const chosen = await saveDialog({
        defaultPath: filename,
        filters: filters?.map((f) => ({
          name: f.name,
          extensions: [...f.extensions],
        })),
      });
      if (!chosen) return false;
      await writeRawFile(chosen, bytes);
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
