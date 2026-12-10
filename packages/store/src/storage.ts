import type { MindmapTreeData } from '@mindmap/core';

const DB_NAME = 'mindmap-studio-db';
const DB_VERSION = 1;
const STORE_NAME = 'documents';

export interface StoredDocumentRecord {
  id: string;
  title: string;
  updatedAt: number;
  tree: MindmapTreeData;
}

/**
 * IndexedDB offline persistence with debounced auto-save.
 * Gracefully degrades to no-op in headless/Node environments.
 */
export class MindmapStorage {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  private open(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.dbPromise;
  }

  public async save(id: string, title: string, tree: MindmapTreeData): Promise<boolean> {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const db = await this.open();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const record: StoredDocumentRecord = {
          id,
          title,
          updatedAt: Date.now(),
          tree,
        };
        store.put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  public scheduleSave(
    id: string,
    title: string,
    getTree: () => MindmapTreeData,
    delayMs = 450,
    onSaved?: () => void
  ): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.save(id, title, getTree()).then((ok) => {
        if (ok && onSaved) onSaved();
      });
    }, delayMs);
  }

  public async load(id: string): Promise<StoredDocumentRecord | null> {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(id);
        req.onsuccess = () => resolve((req.result as StoredDocumentRecord) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  public async remove(id: string): Promise<void> {
    const db = await this.open();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
