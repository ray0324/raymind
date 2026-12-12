import type { MeasuredLine, TextMeasureResult } from './types';

export interface TextMeasureOptions {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  maxWidth: number;
}

const MAX_CACHE_ENTRIES = 20_000;

function isCJKChar(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0xff00 && code <= 0xffef) ||
    (code >= 0xac00 && code <= 0xd7af)
  );
}

/**
 * Offscreen Canvas text measurer with CJK/Latin wrapping and LRU caching.
 * Provides deterministic fallback metrics when running in headless Node tests.
 */
export class TextMeasurer {
  private ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
  private cache = new Map<string, TextMeasureResult>();
  private baselineCache = new Map<string, number>();
  private readonly maxCacheEntries: number;
  private currentFont = '';

  constructor(maxCacheEntries = MAX_CACHE_ENTRIES) {
    this.maxCacheEntries = Math.max(1, maxCacheEntries);
    if (typeof OffscreenCanvas !== 'undefined') {
      try {
        this.ctx = new OffscreenCanvas(1, 1).getContext('2d');
      } catch {
        this.ctx = null;
      }
    }
    if (!this.ctx && typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      this.ctx = canvas.getContext('2d');
    }
  }

  public clearCache(): void {
    this.cache.clear();
    this.baselineCache.clear();
  }

  public getCacheSize(): number {
    return this.cache.size;
  }

  public measureWidth(text: string, fontSize: number, fontWeight: number, fontFamily: string): number {
    if (!text) return 0;
    const font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    if (this.ctx) {
      if (this.currentFont !== font) {
        this.ctx.font = font;
        this.currentFont = font;
      }
      return this.ctx.measureText(text).width;
    }
    // Deterministic fallback for Node/Vitest environments without Canvas
    let width = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      width += isCJKChar(code) ? fontSize : fontSize * 0.56;
    }
    return width;
  }

  private resolveBaselineOffset(font: string, fontSize: number, lineHeight: number): number {
    const baselineKey = `${font}|${lineHeight}`;
    const cached = this.baselineCache.get(baselineKey);
    if (cached !== undefined) {
      return cached;
    }

    let baselineOffset = lineHeight * 0.5 + fontSize * 0.35;
    if (this.ctx) {
      if (this.currentFont !== font) {
        this.ctx.font = font;
        this.currentFont = font;
      }
      const metrics = this.ctx.measureText('中Ag');
      if (
        typeof metrics.actualBoundingBoxAscent === 'number' &&
        typeof metrics.actualBoundingBoxDescent === 'number' &&
        metrics.actualBoundingBoxAscent > 0
      ) {
        const glyphH = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
        baselineOffset = (lineHeight - glyphH) * 0.5 + metrics.actualBoundingBoxAscent;
      }
    }

    this.baselineCache.set(baselineKey, baselineOffset);
    return baselineOffset;
  }

  public measureText(rawText: string, options: TextMeasureOptions): TextMeasureResult {
    const text = rawText.length > 0 ? rawText : ' ';
    const key = `${options.fontWeight}|${options.fontSize}|${options.lineHeight}|${options.maxWidth}|${options.fontFamily}|${text}`;
    const cached = this.cache.get(key);
    if (cached) {
      // Refresh recency for true LRU eviction
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }

    const font = `${options.fontWeight} ${options.fontSize}px ${options.fontFamily}`;
    const baselineOffset = this.resolveBaselineOffset(font, options.fontSize, options.lineHeight);

    const paragraphs = rawText.split('\n');
    const lines: MeasuredLine[] = [];
    let maxLineWidth = 0;

    for (const paragraph of paragraphs) {
      if (paragraph.length === 0) {
        lines.push({ text: '', width: 0 });
        continue;
      }
      const wrapped = this.wrapParagraph(paragraph, options);
      for (const line of wrapped) {
        lines.push(line);
        if (line.width > maxLineWidth) {
          maxLineWidth = line.width;
        }
      }
    }

    if (lines.length === 0) {
      lines.push({ text: '', width: 0 });
    }

    const result: TextMeasureResult = {
      lines,
      width: Math.ceil(maxLineWidth),
      height: Math.max(options.lineHeight, lines.length * options.lineHeight),
      lineHeight: options.lineHeight,
      baselineOffset,
    };

    if (this.cache.size >= this.maxCacheEntries) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }
    this.cache.set(key, result);
    return result;
  }

  private wrapParagraph(paragraph: string, options: TextMeasureOptions): MeasuredLine[] {
    const maxW = options.maxWidth;
    const fullW = this.measureWidth(paragraph, options.fontSize, options.fontWeight, options.fontFamily);
    if (fullW <= maxW) {
      return [{ text: paragraph, width: fullW }];
    }

    const lines: MeasuredLine[] = [];
    let current = '';
    let currentWidth = 0;

    // Tokenize into words/whitespace and single CJK characters so Latin words wrap cleanly
    // while CJK text wraps character-by-character without awkward overflow.
    const tokens = paragraph.match(/[\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef\uac00-\ud7af]|[^\s\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef\uac00-\ud7af]+|\s+/g) ?? [paragraph];

    for (const token of tokens) {
      const candidate = current + token;
      const candidateW = this.measureWidth(candidate, options.fontSize, options.fontWeight, options.fontFamily);

      if (candidateW <= maxW) {
        current = candidate;
        currentWidth = candidateW;
        continue;
      }

      if (current.length > 0) {
        lines.push({ text: current.trimEnd(), width: currentWidth });
        current = '';
        currentWidth = 0;
      }

      // Skip leading spaces on wrapped lines
      const trimmedToken = token.trimStart();
      if (!trimmedToken) continue;

      const tokenW = this.measureWidth(trimmedToken, options.fontSize, options.fontWeight, options.fontFamily);
      if (tokenW <= maxW) {
        current = trimmedToken;
        currentWidth = tokenW;
      } else {
        // Hard character-level break for ultra-long single word / URL
        for (const ch of trimmedToken) {
          const next = current + ch;
          const nextW = this.measureWidth(next, options.fontSize, options.fontWeight, options.fontFamily);
          if (nextW > maxW && current.length > 0) {
            lines.push({ text: current, width: currentWidth });
            current = ch;
            currentWidth = this.measureWidth(ch, options.fontSize, options.fontWeight, options.fontFamily);
          } else {
            current = next;
            currentWidth = nextW;
          }
        }
      }
    }

    if (current.length > 0) {
      lines.push({ text: current, width: currentWidth });
    }

    return lines;
  }
}
