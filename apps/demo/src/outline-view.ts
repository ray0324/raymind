import type { MindmapEngine, NodeId } from '@mindmap/core';
import type { MindmapDocument } from '@mindmap/store';
import { getBranchColor } from '@mindmap/theme';

const MAX_OUTLINE_ROWS = 400;

/**
 * Native bidirectional Outline View sharing the exact same MindmapDocument tree.
 * Supports real-time text editing, Enter (add sibling), Tab (indent), Shift+Tab (outdent),
 * and collapse/selection synchronization with the infinite canvas.
 */
export class OutlineViewController {
  private readonly panelEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly doc: MindmapDocument;
  private readonly engine: MindmapEngine;

  private isVisible = false;
  private isInternalEdit = false;
  private selectedId: NodeId | null = null;

  constructor(
    panelEl: HTMLElement,
    bodyEl: HTMLElement,
    doc: MindmapDocument,
    engine: MindmapEngine
  ) {
    this.panelEl = panelEl;
    this.bodyEl = bodyEl;
    this.doc = doc;
    this.engine = engine;

    this.doc.subscribe(() => {
      if (!this.isVisible || this.isInternalEdit) return;
      this.render();
    });

    this.engine.on('selectionChange', ({ selectedIds }) => {
      this.selectedId = selectedIds[0] ?? null;
      if (this.isVisible) {
        this.highlightSelectedRow();
      }
    });

    this.engine.on('themeChange', () => {
      if (this.isVisible) {
        this.render();
      }
    });
  }

  public setVisible(visible: boolean): void {
    this.isVisible = visible;
    this.panelEl.classList.toggle('hidden', !visible);
    if (visible) {
      this.selectedId = this.engine.getPrimarySelectedId();
      this.render();
    }
  }

  public getVisible(): boolean {
    return this.isVisible;
  }

  public render(focusNodeId?: NodeId): void {
    const tree = this.doc.getTree();
    const frag = document.createDocumentFragment();
    let renderedCount = 0;
    let truncated = false;

    const visit = (id: NodeId, depth: number, color: string) => {
      if (renderedCount >= MAX_OUTLINE_ROWS) {
        truncated = true;
        return;
      }
      const node = tree.nodes[id];
      if (!node) return;
      renderedCount++;

      const row = document.createElement('div');
      row.className = 'outline-row' + (id === this.selectedId ? ' selected' : '');
      row.dataset.nodeId = id;
      row.style.paddingLeft = `${6 + depth * 16}px`;

      // Collapse button
      const toggleBtn = document.createElement('button');
      toggleBtn.className = 'outline-toggle';
      if (depth > 0 && node.children.length > 0) {
        toggleBtn.textContent = node.collapsed ? '▸' : '▾';
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.doc.toggleCollapse(id);
        });
      }
      row.appendChild(toggleBtn);

      // Branch color bullet
      const theme = this.engine.getTheme();
      const bullet = document.createElement('span');
      bullet.className = 'outline-bullet';
      bullet.style.background =
        depth === 0
          ? (theme.nodes.root.borderColor ?? theme.nodes.root.backgroundColor)
          : color;
      row.appendChild(bullet);

      // Editable input
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'outline-input' + (depth === 0 ? ' root' : '');
      input.value = node.text;

      let composing = false;
      input.addEventListener('compositionstart', () => {
        composing = true;
      });
      input.addEventListener('compositionend', () => {
        composing = false;
        this.commitInlineText(id, input.value);
      });
      input.addEventListener('focus', () => {
        this.selectedId = id;
        this.engine.selectNode(id, true);
        this.highlightSelectedRow();
      });
      input.addEventListener('input', () => {
        if (composing) return;
        this.commitInlineText(id, input.value);
      });
      input.addEventListener('keydown', (e) => {
        if (composing || e.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          const nextId =
            depth === 0 ? this.doc.addChild(id, '') : this.doc.addSibling(id, '', 'after');
          if (nextId) {
            this.selectedId = nextId;
            this.engine.selectNode(nextId, true);
            this.render(nextId);
          }
        } else if (e.key === 'Tab') {
          e.preventDefault();
          const changed = e.shiftKey ? this.doc.outdentNode(id) : this.doc.indentNode(id);
          if (changed) {
            this.render(id);
          }
        } else if (e.key === 'Backspace' && input.value === '' && depth > 0) {
          e.preventDefault();
          const fallback = this.doc.deleteNodes([id]);
          this.render(fallback ?? tree.rootId);
        }
      });

      row.appendChild(input);
      frag.appendChild(row);

      if (!node.collapsed || depth === 0) {
        const theme = this.engine.getTheme();
        node.children.forEach((cid, idx) => {
          const childColor =
            depth === 0 ? getBranchColor(theme, idx).main : color;
          visit(cid, depth + 1, childColor);
        });
      }
    };

    visit(tree.rootId, 0, '#1F2329');

    if (truncated) {
      const note = document.createElement('div');
      note.className = 'outline-limit-note';
      note.textContent = `当前导图共 ${Object.keys(tree.nodes).length.toLocaleString()} 个节点，大纲视图已展示前 ${MAX_OUTLINE_ROWS} 项以保持流畅交互，其余节点可直接在无限画布中浏览编辑。`;
      frag.appendChild(note);
    }

    this.bodyEl.innerHTML = '';
    this.bodyEl.appendChild(frag);

    if (focusNodeId) {
      const target = this.bodyEl.querySelector<HTMLInputElement>(
        `.outline-row[data-node-id="${focusNodeId}"] .outline-input`
      );
      if (target) {
        target.focus();
        target.select();
      }
    }
  }

  private commitInlineText(id: NodeId, nextText: string): void {
    const current = this.doc.getNode(id);
    if (!current || current.text === nextText) return;
    this.isInternalEdit = true;
    this.doc.updateNode(id, { text: nextText });
    this.isInternalEdit = false;
  }

  private highlightSelectedRow(): void {
    const rows = this.bodyEl.querySelectorAll<HTMLElement>('.outline-row');
    for (const row of rows) {
      row.classList.toggle('selected', row.dataset.nodeId === this.selectedId);
    }
  }
}
