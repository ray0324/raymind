export type TopbarMenuKey = 'doc' | 'import' | 'export' | 'structure' | 'theme' | 'info';

export interface TopbarMenuEntry {
  trigger: HTMLElement;
  panel: HTMLElement;
  /** CSS class applied to trigger when open (`'open'` or `'active'`). */
  triggerOpenClass: 'open' | 'active';
  onOpen?: () => void;
}

/**
 * Coordinates mutually exclusive frosted-glass topbar dropdowns & popovers,
 * maintaining `aria-expanded` state and outside-click dismissal cleanly.
 */
export class TopbarMenusController {
  private readonly topbar: HTMLElement;
  private readonly menus: Record<TopbarMenuKey, TopbarMenuEntry>;
  private activeKey: TopbarMenuKey | null = null;

  constructor(topbar: HTMLElement, menus: Record<TopbarMenuKey, TopbarMenuEntry>) {
    this.topbar = topbar;
    this.menus = menus;
    window.addEventListener('click', this.handleWindowClick);
    window.addEventListener('pointerdown', this.handleWindowPointerDown);
  }

  public isOpen(key: TopbarMenuKey): boolean {
    return this.activeKey === key;
  }

  public open(key: TopbarMenuKey): void {
    if (this.activeKey === key) return;
    this.closeAll();
    const entry = this.menus[key];
    entry.panel.classList.add('open');
    entry.trigger.classList.add(entry.triggerOpenClass);
    entry.trigger.setAttribute('aria-expanded', 'true');
    this.activeKey = key;
    entry.onOpen?.();
  }

  public toggle(key: TopbarMenuKey): boolean {
    if (this.activeKey === key) {
      this.closeAll();
      return false;
    }
    this.open(key);
    return true;
  }

  public closeAll(): void {
    if (this.activeKey === null) {
      // Ensure DOM classes stay synchronized even if mutated externally
      for (const entry of Object.values(this.menus)) {
        entry.panel.classList.remove('open');
        entry.trigger.classList.remove(entry.triggerOpenClass);
        entry.trigger.setAttribute('aria-expanded', 'false');
      }
      return;
    }
    const entry = this.menus[this.activeKey];
    entry.panel.classList.remove('open');
    entry.trigger.classList.remove(entry.triggerOpenClass);
    entry.trigger.setAttribute('aria-expanded', 'false');
    this.activeKey = null;
  }

  private handleWindowClick = (): void => {
    this.closeAll();
  };

  private handleWindowPointerDown = (e: PointerEvent): void => {
    const target = e.target as Node | null;
    if (!target || !this.topbar.contains(target)) {
      this.closeAll();
    }
  };

  public destroy(): void {
    this.closeAll();
    window.removeEventListener('click', this.handleWindowClick);
    window.removeEventListener('pointerdown', this.handleWindowPointerDown);
  }
}
