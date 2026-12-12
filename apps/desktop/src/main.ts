import { mountWorkbench, showToast, type WorkbenchHandle } from '@raymind/workbench';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ask } from '@tauri-apps/plugin-dialog';
import { createTauriPlatformHost } from './tauri-host';

declare global {
  interface Window {
    __mindmap?: {
      engine: WorkbenchHandle['engine'];
      doc: WorkbenchHandle['doc'];
      workbench: WorkbenchHandle;
    };
  }
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    (el as HTMLElement).isContentEditable
  );
}

async function main(): Promise<void> {
  const container = document.getElementById('app');
  if (!container) return;

  const host = createTauriPlatformHost();
  const workbench = await mountWorkbench({ container, host });

  // 1. Wire native OS MenuBar actions emitted from Rust
  await listen<string>('menu-action', (event) => {
    const action = event.payload;
    switch (action) {
      case 'new':
        workbench.newDocument();
        break;
      case 'open':
        void workbench.openAnyDocument();
        break;
      case 'save':
        void workbench.saveCurrentFile();
        break;
      case 'save-as':
        void workbench.saveAsFile();
        break;
      case 'export-svg':
        void workbench.exportFile('svg');
        break;
      case 'export-png':
        void workbench.exportFile('png');
        break;
      case 'export-md':
        void workbench.exportFile('md');
        break;
      case 'export-json':
        void workbench.exportFile('json');
        break;
      case 'undo':
        if (workbench.getViewMode() === 'outline') {
          if (!workbench.isWelcomeVisible()) {
            workbench.flushPendingEdits();
            workbench.doc.undo();
          }
        } else if (isEditableElement(document.activeElement)) {
          document.execCommand('undo');
        } else if (!workbench.engine.isInputSuspended()) {
          workbench.doc.undo();
        }
        break;
      case 'redo':
        if (workbench.getViewMode() === 'outline') {
          if (!workbench.isWelcomeVisible()) {
            workbench.flushPendingEdits();
            workbench.doc.redo();
          }
        } else if (isEditableElement(document.activeElement)) {
          document.execCommand('redo');
        } else if (!workbench.engine.isInputSuspended()) {
          workbench.doc.redo();
        }
        break;
      case 'toggle-outline':
        if (!workbench.isWelcomeVisible()) {
          workbench.toggleOutline();
        }
        break;
      case 'fit-view':
        if (!workbench.engine.isInputSuspended()) {
          workbench.engine.fitView(true);
        }
        break;
      case 'zoom-in':
        if (!workbench.engine.isInputSuspended()) {
          workbench.engine.setZoom(workbench.engine.camera.zoom * 1.2, true);
        }
        break;
      case 'zoom-out':
        if (!workbench.engine.isInputSuspended()) {
          workbench.engine.setZoom(workbench.engine.camera.zoom / 1.2, true);
        }
        break;
      case 'zoom-reset':
        if (!workbench.engine.isInputSuspended()) {
          workbench.engine.setZoom(1, true);
        }
        break;
    }
  });

  // 2. Wire native OS Copy/Cut/Paste events on macOS WKWebView when canvas (non-input) is focused
  document.addEventListener('copy', (e) => {
    if (
      isEditableElement(document.activeElement) ||
      workbench.engine.isInputSuspended() ||
      workbench.engine.getDragMode() === 'pan'
    ) {
      return;
    }
    e.preventDefault();
    void workbench.engine.copySelectedToClipboard().then((ok) => {
      if (ok) showToast('已复制大纲文本');
    });
  });

  document.addEventListener('cut', (e) => {
    if (
      isEditableElement(document.activeElement) ||
      workbench.engine.isInputSuspended() ||
      workbench.engine.getDragMode() === 'pan'
    ) {
      return;
    }
    e.preventDefault();
    void workbench.engine.cutSelectedToClipboard().then((ok) => {
      if (ok) showToast('已剪切节点');
    });
  });

  document.addEventListener('paste', (e) => {
    if (
      isEditableElement(document.activeElement) ||
      workbench.engine.isInputSuspended() ||
      workbench.engine.getDragMode() === 'pan'
    ) {
      return;
    }
    e.preventDefault();
    void workbench.engine.pasteFromClipboard();
  });

  // 3. Handle OS drag-and-drop file paths directly onto native desktop window (including hover feedback)
  const appWindow = getCurrentWindow();
  await appWindow.onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === 'enter' || payload.type === 'over') {
      workbench.setExternalDragOver(true);
    } else if (payload.type === 'leave') {
      workbench.setExternalDragOver(false);
    } else if (payload.type === 'drop') {
      workbench.setExternalDragOver(false);
      if (payload.paths.length > 0) {
        void workbench.openFilePath(payload.paths[0]);
      }
    }
  });

  // 4. Handle OS file association launches (double-clicking .mindmap / .xmind in Finder / Explorer)
  await listen<string>('open-file-path', (event) => {
    if (event.payload) {
      void workbench.openFilePath(event.payload);
    }
  });
  try {
    const pendingPath = await invoke<string | null>('take_pending_open_file');
    if (pendingPath) {
      await workbench.openFilePath(pendingPath);
    }
  } catch {
    // Ignore when no pending file was passed
  }

  // 5. Flush pending auto-save draft & guard unsaved local file changes before closing native window
  let closingWindow = false;
  await appWindow.onCloseRequested(async (event) => {
    if (closingWindow) return;
    workbench.flushPendingEdits();

    if (workbench.isDirty()) {
      event.preventDefault();
      const shouldClose = await ask('当前文档仍有未保存到本地文件的修改，确定要直接关闭吗？', {
        title: '未保存的更改',
        kind: 'warning',
        okLabel: '直接关闭',
        cancelLabel: '取消',
      });
      if (shouldClose) {
        closingWindow = true;
        await workbench.flushDraftNow();
        await appWindow.destroy();
      }
      return;
    }

    if (workbench.hasPendingDraft()) {
      event.preventDefault();
      closingWindow = true;
      await workbench.flushDraftNow();
      await appWindow.destroy();
    }
  });

  // Note: CmdOrCtrl+N / O / S / Shift+S are handled by native OS menu accelerators in Rust (`menu-action`),
  // avoiding duplicate WebView keydown triggers across platforms.

  if (import.meta.env.DEV) {
    window.__mindmap = {
      engine: workbench.engine,
      doc: workbench.doc,
      workbench,
    };
  }
}

void main();
