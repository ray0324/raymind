import type { ClipboardAdapter, MindmapTreeData } from '@raymind/core';
import type { MindmapFileMeta } from '@raymind/store';

export type { ClipboardAdapter, MindmapTreeData };

export type WindowPresentationMode = 'welcome' | 'editor';

export interface PlatformCapabilities {
  readonly kind: 'web' | 'desktop';
  /** Whether Ctrl/Cmd+S can overwrite a real file path on disk */
  readonly supportsNativeFileSave: boolean;
  /** Whether the host provides an OS-level native menu bar (e.g. macOS MenuBar) */
  readonly hasNativeMenuBar: boolean;
  /** Left safe-area inset in px for frameless overlay window controls (e.g. macOS traffic lights) */
  readonly titleBarInsetLeft: number;
  /** Whether drag-and-drop supplies real filesystem paths */
  readonly supportsDragDropPath: boolean;
}

export interface FileFilter {
  readonly name: string;
  readonly extensions: readonly string[];
}

export interface OpenFileOptions {
  /** HTML input accept string used by web fallback, e.g. ".xmind" */
  accept: string;
  /** Native file dialog filters used by desktop hosts */
  filters?: readonly FileFilter[];
}

export interface OpenedFileResult {
  readonly name: string;
  /** Real filesystem path when opened from a desktop host */
  readonly path?: string;
  text(): Promise<string>;
  bytes(): Promise<Uint8Array>;
}

export interface StoredDocumentSnapshot {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly tree: MindmapTreeData;
  readonly meta?: MindmapFileMeta;
}

/**
 * Host platform abstraction decoupling the shared Workbench UI from browser vs Tauri APIs.
 * Web implements this via IndexedDB / Blob download / <input type="file">;
 * Desktop (Tauri v2) implements this via plugin-dialog / plugin-fs / plugin-clipboard / window APIs.
 */
export interface PlatformHost {
  readonly capabilities: PlatformCapabilities;
  readonly clipboard: ClipboardAdapter;

  getPreference(key: string): string | null;
  setPreference(key: string, value: string): void;

  loadDocument(id: string): Promise<StoredDocumentSnapshot | null>;
  saveDocument(doc: StoredDocumentSnapshot): Promise<boolean>;
  scheduleAutoSave(
    id: string,
    title: string,
    getTree: () => MindmapTreeData,
    delayMs?: number,
    onSaved?: () => void
  ): void;

  openFile(options: OpenFileOptions): Promise<OpenedFileResult | null>;
  saveTextFile(
    filename: string,
    content: string,
    mime: string,
    filters?: readonly FileFilter[]
  ): Promise<boolean>;
  /**
   * Optional desktop-native direct save returning the chosen filesystem path
   * (or overwriting `existingPath` when supplied).
   */
  saveTextAtPath?(
    defaultFilename: string,
    content: string,
    existingPath?: string | null,
    filters?: readonly FileFilter[]
  ): Promise<string | null>;
  /** Optional desktop-native reader for OS drag-drop / file-association paths */
  readFileAtPath?(path: string): Promise<OpenedFileResult | null>;
  saveBinaryFile(
    filename: string,
    bytes: Uint8Array,
    mime: string,
    filters?: readonly FileFilter[]
  ): Promise<boolean>;

  setWindowTitle(title: string, dirty?: boolean): void;
  /**
   * Optional desktop-native hook invoked when switching between the compact Welcome Screen
   * and the full Workspace Editor (e.g. expanding & centering the OS window).
   */
  setWindowMode?(mode: WindowPresentationMode): Promise<void> | void;
}
