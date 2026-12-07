import { createWebPlatformHost } from '@mindmap/platform';
import { mountWorkbench } from '@mindmap/workbench';

async function main(): Promise<void> {
  const container = document.getElementById('app');
  if (!container) return;

  const host = createWebPlatformHost();
  const workbench = await mountWorkbench({ container, host });

  // Expose debug handle on window for easy inspection
  (window as any).__mindmap = {
    engine: workbench.engine,
    doc: workbench.doc,
    workbench,
  };

  const hot = (import.meta as ImportMeta & { hot?: { dispose(cb: () => void): void } }).hot;
  if (hot) {
    hot.dispose(() => {
      workbench.destroy();
    });
  }
}

void main();
