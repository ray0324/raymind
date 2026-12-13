import type { ClipboardAdapter, MindmapTreeData } from '@raymind/core';
import { MindmapStorage } from '@raymind/store';
import type {
  OpenFileOptions,
  OpenedFileResult,
  PlatformCapabilities,
  PlatformHost,
  StoredDocumentSnapshot,
} from './types';

function createWebClipboard(): ClipboardAdapter {
  let memoryFallback = '';
  return {
    async readText(): Promise<string | null> {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
          const text = await navigator.clipboard.readText();
          if (text) return text;
        }
      } catch {
        // Fallback to in-memory buffer when browser denies programmatic readText
      }
      return memoryFallback || null;
    },
    async writeText(text: string): Promise<void> {
      memoryFallback = text;
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        }
      } catch {
        // Silently keep memoryFallback
      }
    },
  };
}

function triggerBlobDownload(filename: string, blob: Blob): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

/**
 * Default browser implementation of PlatformHost using localStorage, IndexedDB,
 * Web Clipboard, dynamic <input type="file">, and Blob downloads.
 */
export function createWebPlatformHost(): PlatformHost {
  const storage = new MindmapStorage();
  const memoryPrefs = new Map<string, string>();
  const clipboard = createWebClipboard();

  const capabilities: PlatformCapabilities = {
    kind: 'web',
    supportsNativeFileSave: false,
    hasNativeMenuBar: false,
    titleBarInsetLeft: 0,
    supportsDragDropPath: false,
  };

  return {
    capabilities,
    clipboard,

    getPreference(key: string): string | null {
      try {
        if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
          return window.localStorage.getItem(key);
        }
      } catch {
        // Storage blocked (e.g. private iframe)
      }
      return memoryPrefs.get(key) ?? null;
    },

    setPreference(key: string, value: string): void {
      memoryPrefs.set(key, value);
      try {
        if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
          window.localStorage.setItem(key, value);
        }
      } catch {
        // Ignore quota / security errors
      }
    },

    async loadDocument(id: string): Promise<StoredDocumentSnapshot | null> {
      const record = await storage.load(id);
      if (!record) return null;
      return {
        id: record.id,
        title: record.title,
        updatedAt: record.updatedAt,
        tree: record.tree,
      };
    },

    async saveDocument(doc: StoredDocumentSnapshot): Promise<boolean> {
      return storage.save(doc.id, doc.title, doc.tree);
    },

    scheduleAutoSave(
      id: string,
      title: string,
      getTree: () => MindmapTreeData,
      delayMs = 450,
      onSaved?: () => void
    ): void {
      storage.scheduleSave(id, title, getTree, delayMs, onSaved);
    },

    openFile(options: OpenFileOptions): Promise<OpenedFileResult | null> {
      if (typeof document === 'undefined') return Promise.resolve(null);
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = options.accept;
        input.style.display = 'none';
        let settled = false;
        let focusFallbackTimer: ReturnType<typeof setTimeout> | null = null;

        const finish = (result: OpenedFileResult | null) => {
          if (settled) return;
          settled = true;
          if (focusFallbackTimer !== null) {
            clearTimeout(focusFallbackTimer);
            focusFallbackTimer = null;
          }
          window.removeEventListener('focus', handleWindowFocus);
          input.remove();
          resolve(result);
        };

        // Fallback for browsers (e.g. older Safari / embedded WebViews) where `<input type="file">`
        // does not always emit `cancel` when the OS picker is dismissed.
        const handleWindowFocus = () => {
          if (settled || focusFallbackTimer !== null) return;
          focusFallbackTimer = setTimeout(() => {
            focusFallbackTimer = null;
            if (!settled && (!input.files || input.files.length === 0)) {
              finish(null);
            }
          }, 450);
        };

        input.addEventListener('change', () => {
          const file = input.files?.[0];
          if (!file) {
            finish(null);
            return;
          }
          finish({
            name: file.name,
            text: () => file.text(),
            bytes: async () => new Uint8Array(await file.arrayBuffer()),
          });
        });

        input.addEventListener('cancel', () => finish(null));
        window.addEventListener('focus', handleWindowFocus);
        document.body.appendChild(input);
        input.click();
      });
    },

    async saveTextFile(filename: string, content: string, mime: string): Promise<boolean> {
      return triggerBlobDownload(filename, new Blob([content], { type: mime }));
    },

    async saveBinaryFile(filename: string, bytes: Uint8Array, mime: string): Promise<boolean> {
      const safeBuffer = new Uint8Array(bytes.byteLength);
      safeBuffer.set(bytes);
      return triggerBlobDownload(filename, new Blob([safeBuffer], { type: mime }));
    },

    setWindowTitle(title: string, dirty = false): void {
      if (typeof document === 'undefined') return;
      if (title === 'RayMind') {
        document.title = 'RayMind';
        return;
      }
      document.title = dirty ? `● ${title} — RayMind` : `${title} — RayMind`;
    },
  };
}
