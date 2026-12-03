let toastEl: HTMLDivElement | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Lightweight non-blocking toast notification replacing native window.alert.
 */
export function showToast(message: string, variant: 'info' | 'error' = 'info', durationMs = 2000): void {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'mm-toast';
    toastEl.setAttribute('role', 'status');
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = message;
  toastEl.classList.toggle('error', variant === 'error');
  toastEl.classList.add('visible');

  if (hideTimer !== null) {
    clearTimeout(hideTimer);
  }
  hideTimer = setTimeout(() => {
    toastEl?.classList.remove('visible');
    hideTimer = null;
  }, durationMs);
}
