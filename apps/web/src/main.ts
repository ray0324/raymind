import { createWebPlatformHost } from '@raymind/platform';
import { mountWorkbench, type WorkbenchHandle } from '@raymind/workbench';

declare global {
  interface Window {
    __mindmap?: {
      engine: WorkbenchHandle['engine'];
      doc: WorkbenchHandle['doc'];
      workbench: WorkbenchHandle;
    };
  }
}

async function main(): Promise<void> {
  const container = document.getElementById('app');
  if (!container) return;

  const host = createWebPlatformHost();
  const workbench = await mountWorkbench({ container, host });

  // Expose debug handle on window only in development builds
  if (import.meta.env.DEV) {
    window.__mindmap = {
      engine: workbench.engine,
      doc: workbench.doc,
      workbench,
    };
  }

  const hot = (import.meta as ImportMeta & { hot?: { dispose(cb: () => void): void } }).hot;
  if (hot) {
    hot.dispose(() => {
      workbench.destroy();
    });
  }
}

void main();
