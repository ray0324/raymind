import type { MindmapTheme } from '@raymind/theme';
import type { Camera } from './camera';
import type { LayoutNode, NodeId } from './types';

export interface EditorOverlayCallbacks {
  onInput: (nodeId: NodeId, text: string) => void;
  onCommit: (nodeId: NodeId, text: string, action: 'blur' | 'enter' | 'tab') => void;
  onCancel: (nodeId: NodeId, originalText: string) => void;
}

/**
 * Dual-state zero-jitter DOM contenteditable overlay editor.
 * Mounts directly over the Canvas node with pixel-identical font, line-height,
 * padding, and CSS transform scaling synced to Camera.worldToScreen().
 * Includes a strict Chinese/CJK IME composition lock.
 */
export class EditorOverlay {
  private readonly el: HTMLDivElement;
  private theme: MindmapTheme;
  private callbacks: EditorOverlayCallbacks;

  private activeNodeId: NodeId | null = null;
  private originalText = '';
  private isComposing = false;
  private ignoreNextBlur = false;

  constructor(
    container: HTMLElement,
    theme: MindmapTheme,
    callbacks: EditorOverlayCallbacks
  ) {
    this.theme = theme;
    this.callbacks = callbacks;

    this.el = document.createElement('div');
    this.el.contentEditable = 'true';
    this.el.spellcheck = false;
    this.el.setAttribute('role', 'textbox');
    this.el.setAttribute('aria-multiline', 'true');
    Object.assign(this.el.style, {
      position: 'absolute',
      top: '0',
      left: '0',
      zIndex: '20',
      display: 'none',
      outline: 'none',
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
      overflowWrap: 'break-word',
      boxSizing: 'border-box',
      transformOrigin: '0 0',
      margin: '0',
      cursor: 'text',
      userSelect: 'text',
      WebkitUserSelect: 'text',
    });

    this.el.addEventListener('compositionstart', this.handleCompositionStart);
    this.el.addEventListener('compositionend', this.handleCompositionEnd);
    this.el.addEventListener('input', this.handleInput);
    this.el.addEventListener('keydown', this.handleKeyDown);
    this.el.addEventListener('blur', this.handleBlur);
    this.el.addEventListener('paste', this.handlePaste);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('wheel', (e) => e.stopPropagation());

    container.appendChild(this.el);
  }

  public setTheme(theme: MindmapTheme): void {
    this.theme = theme;
  }

  public isEditing(): boolean {
    return this.activeNodeId !== null;
  }

  public getEditingNodeId(): NodeId | null {
    return this.activeNodeId;
  }

  public focus(): void {
    if (this.activeNodeId) {
      this.el.focus();
    }
  }

  public open(node: LayoutNode, camera: Camera, selectAll = true): void {
    this.activeNodeId = node.id;
    this.originalText = node.data.text;
    this.isComposing = false;
    this.ignoreNextBlur = false;

    this.el.textContent = node.data.text;
    this.syncLayout(node, camera);
    this.el.style.display = 'block';
    this.el.focus();

    if (selectAll) {
      const range = document.createRange();
      range.selectNodeContents(this.el);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    } else {
      const range = document.createRange();
      range.selectNodeContents(this.el);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
  }

  public syncLayout(node: LayoutNode, camera: Camera): void {
    if (this.activeNodeId !== node.id) return;
    const { style } = node;
    // Anchor strictly to the exact text box inside the Canvas node;
    // the outer focus border & card background are rendered on Canvas for 0px drift.
    const screen = camera.worldToScreen(node.x + node.textOffsetX, node.y + node.textOffsetY);
    const maxTextWidth = Math.max(40, style.maxWidth - style.paddingX * 2 - node.leadingWidth);
    const boxTextWidth = Math.max(24, node.width - node.textOffsetX - style.paddingX);
    // Small invisible +4px tolerance prevents DOM/Canvas kerning variance from causing premature line wrap
    const editorWidth = Math.min(maxTextWidth + 4, boxTextWidth + 4);

    Object.assign(this.el.style, {
      transform: `translate(${screen.x}px, ${screen.y}px) scale(${camera.zoom})`,
      width: `${editorWidth}px`,
      minWidth: `${editorWidth}px`,
      maxWidth: `${maxTextWidth + 4}px`,
      minHeight: `${node.textMeasure.height}px`,
      padding: '0px',
      border: 'none',
      borderRadius: '0px',
      boxShadow: 'none',
      backgroundColor: 'transparent',
      fontFamily: this.theme.fontFamily,
      fontSize: `${style.fontSize}px`,
      fontWeight: String(style.fontWeight),
      lineHeight: `${style.lineHeight}px`,
      color: style.textColor,
      caretColor:
        (style.inverted ?? (node.depth === 0 || style.fillMode === 'branch'))
          ? '#FFFFFF'
          : this.theme.interaction.selectionColor,
    });
  }

  public close(commit = true): void {
    if (!this.activeNodeId) return;
    const id = this.activeNodeId;
    const text = this.readPlainText();
    this.ignoreNextBlur = true;
    this.activeNodeId = null;
    this.el.style.display = 'none';
    this.el.blur();
    if (commit) {
      this.callbacks.onCommit(id, text, 'blur');
    }
  }

  public destroy(): void {
    this.el.removeEventListener('compositionstart', this.handleCompositionStart);
    this.el.removeEventListener('compositionend', this.handleCompositionEnd);
    this.el.removeEventListener('input', this.handleInput);
    this.el.removeEventListener('keydown', this.handleKeyDown);
    this.el.removeEventListener('blur', this.handleBlur);
    this.el.removeEventListener('paste', this.handlePaste);
    this.el.remove();
  }

  private readPlainText(): string {
    // Normalize innerText/textContent line breaks across browsers
    const raw = this.el.innerText ?? this.el.textContent ?? '';
    return raw.replace(/\r\n/g, '\n').replace(/\n$/, '');
  }

  private handleCompositionStart = (): void => {
    this.isComposing = true;
  };

  private handleCompositionEnd = (): void => {
    this.isComposing = false;
    if (this.activeNodeId) {
      this.callbacks.onInput(this.activeNodeId, this.readPlainText());
    }
  };

  private handleInput = (): void => {
    if (!this.activeNodeId) return;
    this.callbacks.onInput(this.activeNodeId, this.readPlainText());
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    e.stopPropagation();

    // Critical IME guard: never trigger Enter/Tab/Escape while composing Chinese/Japanese/Korean
    if (this.isComposing || e.isComposing || e.keyCode === 229) {
      return;
    }

    if (!this.activeNodeId) return;

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const id = this.activeNodeId;
      const text = this.readPlainText();
      this.ignoreNextBlur = true;
      this.activeNodeId = null;
      this.el.style.display = 'none';
      this.el.blur();
      this.callbacks.onCommit(id, text, 'enter');
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const id = this.activeNodeId;
      const text = this.readPlainText();
      this.ignoreNextBlur = true;
      this.activeNodeId = null;
      this.el.style.display = 'none';
      this.el.blur();
      this.callbacks.onCommit(id, text, 'tab');
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      const id = this.activeNodeId;
      const orig = this.originalText;
      this.ignoreNextBlur = true;
      this.activeNodeId = null;
      this.el.style.display = 'none';
      this.el.blur();
      this.callbacks.onCancel(id, orig);
    }
  };

  private handleBlur = (): void => {
    if (this.ignoreNextBlur) {
      this.ignoreNextBlur = false;
      return;
    }
    if (!this.activeNodeId) return;
    const id = this.activeNodeId;
    const text = this.readPlainText();
    this.activeNodeId = null;
    this.el.style.display = 'none';
    this.callbacks.onCommit(id, text, 'blur');
  };

  private handlePaste = (e: ClipboardEvent): void => {
    e.preventDefault();
    const plain = e.clipboardData?.getData('text/plain') ?? '';
    document.execCommand('insertText', false, plain);
  };
}
