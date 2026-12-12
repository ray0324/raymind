import type { FileFilter } from '@raymind/platform';

export type ImportFormat = 'xmind' | 'mm' | 'md' | 'json';
export type ExportFormat = 'svg' | 'png' | 'md' | 'json';

export const IMPORT_CONFIG: Record<ImportFormat, { accept: string; filters: FileFilter[] }> = {
  xmind: { accept: '.xmind', filters: [{ name: 'XMind', extensions: ['xmind'] }] },
  mm: { accept: '.mm,.xml', filters: [{ name: 'FreeMind', extensions: ['mm', 'xml'] }] },
  md: {
    accept: '.md,.markdown,.txt',
    filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }],
  },
  json: {
    accept: '.mindmap,.json',
    filters: [{ name: 'Mindmap JSON', extensions: ['mindmap', 'json'] }],
  },
};

export function inferFormatFromFilename(filename: string): ImportFormat | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xmind')) return 'xmind';
  if (lower.endsWith('.mm') || lower.endsWith('.xml')) return 'mm';
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.txt')) return 'md';
  if (lower.endsWith('.json') || lower.endsWith('.mindmap')) return 'json';
  return null;
}

export function sanitizeFilename(raw: string, fallback = 'mindmap', maxLen = 48): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .slice(0, maxLen)
    .trim();
  return cleaned || fallback;
}

export function hexToRgbTriplet(hex: string): string {
  const cleaned = hex.replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : cleaned;
  if (full.length !== 6) return '245, 246, 247';
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '245, 246, 247';
  return `${r}, ${g}, ${b}`;
}

export function formatRelativeTime(updatedAt: number, now = Date.now()): string {
  const diffMs = Math.max(0, now - updatedAt);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days === 1) return '昨天';
  if (days < 7) return `${days} 天前`;
  const d = new Date(updatedAt);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}
