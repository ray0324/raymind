export interface BranchColorToken {
  readonly name: string;
  readonly main: string;
  readonly soft: string;
  readonly border: string;
}

export interface NodeStyleToken {
  readonly fontSize: number;
  readonly fontWeight: number;
  readonly lineHeight: number;
  readonly paddingX: number;
  readonly paddingY: number;
  readonly borderRadius: number;
  readonly borderWidth: number;
  readonly maxWidth: number;
  readonly minWidth: number;
  readonly textColor: string;
  readonly backgroundColor: string;
  /** Optional explicit border color (defaults to branch color for depth >= 1) */
  readonly borderColor?: string;
  /** Whether badges/tags/caret on this card should use light-on-dark inverted contrast */
  readonly inverted?: boolean;
  /** How card background is resolved: fixed color, solid branch color, or soft branch tint */
  readonly fillMode?: 'fixed' | 'branch' | 'branch-soft';
  readonly shape: 'card' | 'underline';
  readonly shadowColor?: string;
  readonly shadowBlur?: number;
  readonly shadowOffsetY?: number;
}

export interface PriorityToken {
  readonly label: string;
  readonly bg: string;
  readonly color: string;
}

export interface CanvasDotGridSpec {
  readonly color: string;
  readonly spacing: number;
  readonly radius: number;
  readonly minZoom: number;
}

/**
 * Shared dot-matrix grid defaults spanning every theme.
 * Individual themes only supply a harmonious `dotColor` (or fall back automatically by light/dark mode).
 */
export const SHARED_CANVAS_DOT_GRID = {
  spacing: 24,
  radius: 1.2,
  minZoom: 0.35,
  lightColor: '#DCE0E6',
  darkColor: '#273044',
} as const;

export type ColorMode = 'light' | 'dark';

export interface MindmapTheme {
  readonly name: string;
  readonly label: string;
  /** Optional variant key for parameterized themes (e.g. solid-color accent preset) */
  readonly accentKey?: string;
  readonly isDark?: boolean;
  readonly fontFamily: string;
  readonly canvas: {
    readonly background: string;
    readonly dotColor?: string;
    readonly dotSpacing?: number;
    readonly dotRadius?: number;
    readonly dotMinZoom?: number;
    readonly lodMinZoom: number;
  };
  readonly branchPalette: readonly BranchColorToken[];
  readonly nodes: {
    readonly root: NodeStyleToken;
    readonly primary: NodeStyleToken;
    readonly secondary: NodeStyleToken;
  };
  readonly edge: {
    readonly trunkWidth: number;
    readonly branchWidth: number;
    readonly underlineWidth: number;
    readonly controlRatio: number;
    readonly ancestorHighlightWidth: number;
  };
  readonly layout: {
    readonly levelGapRoot: number;
    readonly levelGapBranch: number;
    readonly siblingGapPrimary: number;
    readonly siblingGapSecondary: number;
    readonly badgeGap: number;
    readonly tagHeight: number;
  };
  readonly interaction: {
    readonly selectionColor: string;
    readonly selectionShadow: string;
    readonly hoverBorderColor: string;
    readonly marqueeFill: string;
    readonly marqueeStroke: string;
    readonly dropIndicatorStroke: string;
    readonly dropIndicatorFill: string;
    readonly ghostOpacity: number;
    readonly ghostBg?: string;
    readonly ghostTextColor?: string;
    readonly underlineEditBg?: string;
  };
  readonly collapseBadge: {
    readonly height: number;
    readonly minWidth: number;
    readonly fontSize: number;
    readonly offset: number;
    readonly bg: string;
    readonly textColor: string;
  };
  readonly priorities: Record<'P0' | 'P1' | 'P2' | 'P3', PriorityToken>;
  readonly tag: {
    readonly bg: string;
    readonly color: string;
    readonly fontSize: number;
    readonly paddingX: number;
    readonly radius: number;
  };
}

export const CLASSIC_BRANCH_PALETTE: readonly BranchColorToken[] = [
  { name: 'azure-blue', main: '#3370FF', soft: 'rgba(51, 112, 255, 0.10)', border: 'rgba(51, 112, 255, 0.35)' },
  { name: 'mint-green', main: '#00B67A', soft: 'rgba(0, 182, 122, 0.10)', border: 'rgba(0, 182, 122, 0.35)' },
  { name: 'amber-orange', main: '#FF8800', soft: 'rgba(255, 136, 0, 0.10)', border: 'rgba(255, 136, 0, 0.35)' },
  { name: 'coral-red', main: '#F54A45', soft: 'rgba(245, 74, 69, 0.10)', border: 'rgba(245, 74, 69, 0.35)' },
  { name: 'violet-purple', main: '#7F3BF5', soft: 'rgba(127, 59, 245, 0.10)', border: 'rgba(127, 59, 245, 0.35)' },
  { name: 'cyan-teal', main: '#00A3BF', soft: 'rgba(0, 163, 191, 0.10)', border: 'rgba(0, 163, 191, 0.35)' },
];

export const XMIND_RAINBOW_PALETTE: readonly BranchColorToken[] = [
  { name: 'xmind-vermilion', main: '#F25F5C', soft: 'rgba(242, 95, 92, 0.12)', border: 'rgba(242, 95, 92, 0.36)' },
  { name: 'xmind-tangerine', main: '#F59E0B', soft: 'rgba(245, 158, 11, 0.13)', border: 'rgba(245, 158, 11, 0.38)' },
  { name: 'xmind-emerald', main: '#10B981', soft: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.36)' },
  { name: 'xmind-cobalt', main: '#3B82F6', soft: 'rgba(59, 130, 246, 0.12)', border: 'rgba(59, 130, 246, 0.36)' },
  { name: 'xmind-orchid', main: '#8B5CF6', soft: 'rgba(139, 92, 246, 0.12)', border: 'rgba(139, 92, 246, 0.36)' },
  { name: 'xmind-rose', main: '#EC4899', soft: 'rgba(236, 72, 153, 0.12)', border: 'rgba(236, 72, 153, 0.36)' },
];

export const XMIND_DARK_PALETTE: readonly BranchColorToken[] = [
  { name: 'neon-sky', main: '#38BDF8', soft: 'rgba(56, 189, 248, 0.16)', border: 'rgba(56, 189, 248, 0.45)' },
  { name: 'neon-mint', main: '#34D399', soft: 'rgba(52, 211, 153, 0.16)', border: 'rgba(52, 211, 153, 0.45)' },
  { name: 'neon-amber', main: '#FBBF24', soft: 'rgba(251, 191, 36, 0.16)', border: 'rgba(251, 191, 36, 0.45)' },
  { name: 'neon-coral', main: '#FB7185', soft: 'rgba(251, 113, 133, 0.16)', border: 'rgba(251, 113, 133, 0.45)' },
  { name: 'neon-violet', main: '#A78BFA', soft: 'rgba(167, 139, 250, 0.16)', border: 'rgba(167, 139, 250, 0.45)' },
  { name: 'neon-teal', main: '#2DD4BF', soft: 'rgba(45, 212, 191, 0.16)', border: 'rgba(45, 212, 191, 0.45)' },
];

export const MINIMAL_ELEGANT_PALETTE: readonly BranchColorToken[] = [
  { name: 'indigo-mist', main: '#4F6EF7', soft: 'rgba(79, 110, 247, 0.08)', border: 'rgba(79, 110, 247, 0.32)' },
  { name: 'sage-emerald', main: '#15A888', soft: 'rgba(21, 168, 136, 0.08)', border: 'rgba(21, 168, 136, 0.32)' },
  { name: 'warm-ochre', main: '#E88B38', soft: 'rgba(232, 139, 56, 0.09)', border: 'rgba(232, 139, 56, 0.34)' },
  { name: 'plum-rose', main: '#D9468F', soft: 'rgba(217, 70, 143, 0.08)', border: 'rgba(217, 70, 143, 0.32)' },
  { name: 'iris-violet', main: '#8463F2', soft: 'rgba(132, 99, 242, 0.08)', border: 'rgba(132, 99, 242, 0.32)' },
  { name: 'glacial-cyan', main: '#189AB4', soft: 'rgba(24, 154, 180, 0.08)', border: 'rgba(24, 154, 180, 0.32)' },
];

const SHARED_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", "Microsoft YaHei", "Segoe UI", Roboto, sans-serif';

export const CLASSIC_THEME: MindmapTheme = {
  name: 'classic-light',
  label: '经典',
  isDark: false,
  fontFamily: SHARED_FONT_FAMILY,
  canvas: {
    background: '#F5F6F7',
    dotColor: '#DEE0E3',
    lodMinZoom: 0.3,
  },
  branchPalette: CLASSIC_BRANCH_PALETTE,
  nodes: {
    root: {
      fontSize: 18,
      fontWeight: 600,
      lineHeight: 26,
      paddingX: 22,
      paddingY: 13,
      borderRadius: 10,
      borderWidth: 0,
      maxWidth: 320,
      minWidth: 112,
      textColor: '#FFFFFF',
      backgroundColor: '#1F2329',
      fillMode: 'fixed',
      shape: 'card',
      shadowColor: 'rgba(31, 35, 41, 0.14)',
      shadowBlur: 14,
      shadowOffsetY: 4,
    },
    primary: {
      fontSize: 15,
      fontWeight: 500,
      lineHeight: 22,
      paddingX: 16,
      paddingY: 9,
      borderRadius: 8,
      borderWidth: 1.5,
      maxWidth: 280,
      minWidth: 76,
      textColor: '#1F2329',
      backgroundColor: '#FFFFFF',
      fillMode: 'fixed',
      shape: 'card',
      shadowColor: 'rgba(31, 35, 41, 0.06)',
      shadowBlur: 10,
      shadowOffsetY: 2,
    },
    secondary: {
      fontSize: 14,
      fontWeight: 400,
      lineHeight: 21,
      paddingX: 8,
      paddingY: 5,
      borderRadius: 4,
      borderWidth: 0,
      maxWidth: 260,
      minWidth: 44,
      textColor: '#1F2329',
      backgroundColor: 'transparent',
      fillMode: 'fixed',
      shape: 'underline',
    },
  },
  edge: {
    trunkWidth: 3,
    branchWidth: 2,
    underlineWidth: 2,
    controlRatio: 0.48,
    ancestorHighlightWidth: 3.5,
  },
  layout: {
    levelGapRoot: 64,
    levelGapBranch: 44,
    siblingGapPrimary: 22,
    siblingGapSecondary: 12,
    badgeGap: 6,
    tagHeight: 18,
  },
  interaction: {
    selectionColor: '#3370FF',
    selectionShadow: 'rgba(51, 112, 255, 0.18)',
    hoverBorderColor: 'rgba(51, 112, 255, 0.45)',
    marqueeFill: 'rgba(51, 112, 255, 0.08)',
    marqueeStroke: '#3370FF',
    dropIndicatorStroke: '#3370FF',
    dropIndicatorFill: 'rgba(51, 112, 255, 0.10)',
    ghostOpacity: 0.78,
    ghostBg: '#FFFFFF',
    ghostTextColor: '#1F2329',
    underlineEditBg: '#FFFFFF',
  },
  collapseBadge: {
    height: 18,
    minWidth: 22,
    fontSize: 11,
    offset: 10,
    bg: '#FFFFFF',
    textColor: '#1F2329',
  },
  priorities: {
    P0: { label: 'P0', bg: '#FDE2E1', color: '#D83931' },
    P1: { label: 'P1', bg: '#FFF0D6', color: '#DE7802' },
    P2: { label: 'P2', bg: '#E1EAFF', color: '#245BDB' },
    P3: { label: 'P3', bg: '#EFF0F1', color: '#646A73' },
  },
  tag: {
    bg: '#EFF0F1',
    color: '#646A73',
    fontSize: 11,
    paddingX: 6,
    radius: 4,
  },
};

/**
 * XMind-inspired Rainbow Classic theme:
 * Crisp white studio canvas, pill-shaped dark slate root, solid branch-colored primary pills,
 * soft tinted rounded secondary pills, and organic tapered trunk Bezier curves.
 */
export const XMIND_CLASSIC_THEME: MindmapTheme = {
  name: 'xmind-classic',
  label: '彩虹',
  isDark: false,
  fontFamily: SHARED_FONT_FAMILY,
  canvas: {
    background: '#FFFFFF',
    dotColor: '#E2E5EC',
    lodMinZoom: 0.3,
  },
  branchPalette: XMIND_RAINBOW_PALETTE,
  nodes: {
    root: {
      fontSize: 20,
      fontWeight: 700,
      lineHeight: 28,
      paddingX: 28,
      paddingY: 15,
      borderRadius: 24,
      borderWidth: 0,
      maxWidth: 340,
      minWidth: 128,
      textColor: '#FFFFFF',
      backgroundColor: '#1E293B',
      fillMode: 'fixed',
      shape: 'card',
      shadowColor: 'rgba(15, 23, 42, 0.18)',
      shadowBlur: 18,
      shadowOffsetY: 5,
    },
    primary: {
      fontSize: 15,
      fontWeight: 600,
      lineHeight: 22,
      paddingX: 18,
      paddingY: 10,
      borderRadius: 18,
      borderWidth: 0,
      maxWidth: 280,
      minWidth: 84,
      textColor: '#FFFFFF',
      backgroundColor: '#3B82F6',
      fillMode: 'branch',
      shape: 'card',
      shadowColor: 'rgba(15, 23, 42, 0.10)',
      shadowBlur: 10,
      shadowOffsetY: 3,
    },
    secondary: {
      fontSize: 13.5,
      fontWeight: 500,
      lineHeight: 20,
      paddingX: 12,
      paddingY: 6,
      borderRadius: 10,
      borderWidth: 0,
      maxWidth: 260,
      minWidth: 52,
      textColor: '#1E293B',
      backgroundColor: '#F8FAFC',
      fillMode: 'branch-soft',
      shape: 'card',
    },
  },
  edge: {
    trunkWidth: 3.5,
    branchWidth: 2,
    underlineWidth: 2,
    controlRatio: 0.52,
    ancestorHighlightWidth: 4,
  },
  layout: {
    levelGapRoot: 74,
    levelGapBranch: 42,
    siblingGapPrimary: 26,
    siblingGapSecondary: 14,
    badgeGap: 6,
    tagHeight: 18,
  },
  interaction: {
    selectionColor: '#2563EB',
    selectionShadow: 'rgba(37, 99, 235, 0.22)',
    hoverBorderColor: 'rgba(37, 99, 235, 0.45)',
    marqueeFill: 'rgba(37, 99, 235, 0.08)',
    marqueeStroke: '#2563EB',
    dropIndicatorStroke: '#2563EB',
    dropIndicatorFill: 'rgba(37, 99, 235, 0.10)',
    ghostOpacity: 0.84,
    ghostBg: '#FFFFFF',
    ghostTextColor: '#1E293B',
    underlineEditBg: '#FFFFFF',
  },
  collapseBadge: {
    height: 18,
    minWidth: 22,
    fontSize: 11,
    offset: 10,
    bg: '#FFFFFF',
    textColor: '#1E293B',
  },
  priorities: {
    P0: { label: 'P0', bg: '#FEE2E2', color: '#DC2626' },
    P1: { label: 'P1', bg: '#FEF3C7', color: '#D97706' },
    P2: { label: 'P2', bg: '#DBEAFE', color: '#2563EB' },
    P3: { label: 'P3', bg: '#F1F5F9', color: '#475569' },
  },
  tag: {
    bg: 'rgba(15, 23, 42, 0.08)',
    color: '#334155',
    fontSize: 11,
    paddingX: 7,
    radius: 99,
  },
};

/**
 * XMind Midnight Dark theme:
 * Deep obsidian studio background, glowing neon-pastel branches, tapered trunk curves,
 * and crisp high-contrast dark cards.
 */
export const XMIND_DARK_THEME: MindmapTheme = {
  name: 'xmind-dark',
  label: '暗夜',
  isDark: true,
  fontFamily: SHARED_FONT_FAMILY,
  canvas: {
    background: '#131722',
    dotColor: '#273044',
    lodMinZoom: 0.3,
  },
  branchPalette: XMIND_DARK_PALETTE,
  nodes: {
    root: {
      fontSize: 19,
      fontWeight: 700,
      lineHeight: 27,
      paddingX: 26,
      paddingY: 14,
      borderRadius: 22,
      borderWidth: 1.5,
      maxWidth: 340,
      minWidth: 124,
      textColor: '#F8FAFC',
      backgroundColor: '#2563EB',
      fillMode: 'fixed',
      shape: 'card',
      shadowColor: 'rgba(37, 99, 235, 0.35)',
      shadowBlur: 20,
      shadowOffsetY: 4,
    },
    primary: {
      fontSize: 15,
      fontWeight: 600,
      lineHeight: 22,
      paddingX: 16,
      paddingY: 9,
      borderRadius: 14,
      borderWidth: 1.5,
      maxWidth: 280,
      minWidth: 80,
      textColor: '#F1F5F9',
      backgroundColor: '#1E2433',
      fillMode: 'fixed',
      shape: 'card',
      shadowColor: 'rgba(0, 0, 0, 0.35)',
      shadowBlur: 12,
      shadowOffsetY: 3,
    },
    secondary: {
      fontSize: 13.5,
      fontWeight: 400,
      lineHeight: 20,
      paddingX: 10,
      paddingY: 5,
      borderRadius: 8,
      borderWidth: 0,
      maxWidth: 260,
      minWidth: 48,
      textColor: '#E2E8F0',
      backgroundColor: '#1B2130',
      fillMode: 'branch-soft',
      shape: 'card',
    },
  },
  edge: {
    trunkWidth: 3.5,
    branchWidth: 2,
    underlineWidth: 2,
    controlRatio: 0.5,
    ancestorHighlightWidth: 3.8,
  },
  layout: {
    levelGapRoot: 70,
    levelGapBranch: 44,
    siblingGapPrimary: 24,
    siblingGapSecondary: 13,
    badgeGap: 6,
    tagHeight: 18,
  },
  interaction: {
    selectionColor: '#60A5FA',
    selectionShadow: 'rgba(96, 165, 250, 0.32)',
    hoverBorderColor: 'rgba(96, 165, 250, 0.55)',
    marqueeFill: 'rgba(96, 165, 250, 0.14)',
    marqueeStroke: '#60A5FA',
    dropIndicatorStroke: '#60A5FA',
    dropIndicatorFill: 'rgba(96, 165, 250, 0.16)',
    ghostOpacity: 0.85,
    ghostBg: '#1E2433',
    ghostTextColor: '#F8FAFC',
    underlineEditBg: '#1E2433',
  },
  collapseBadge: {
    height: 18,
    minWidth: 22,
    fontSize: 11,
    offset: 10,
    bg: '#1E2433',
    textColor: '#F1F5F9',
  },
  priorities: {
    P0: { label: 'P0', bg: 'rgba(248, 113, 113, 0.22)', color: '#FCA5A5' },
    P1: { label: 'P1', bg: 'rgba(251, 191, 36, 0.22)', color: '#FDE68A' },
    P2: { label: 'P2', bg: 'rgba(96, 165, 250, 0.22)', color: '#93C5FD' },
    P3: { label: 'P3', bg: 'rgba(148, 163, 184, 0.22)', color: '#CBD5E1' },
  },
  tag: {
    bg: 'rgba(255, 255, 255, 0.10)',
    color: '#CBD5E1',
    fontSize: 11,
    paddingX: 6,
    radius: 6,
  },
};

/**
 * Minimal Chic Light theme ("简约流光"):
 * Combines graceful tapered primary Bezier trunks with crisp white floating
 * primary cards and airy underline leaves on a warm alabaster canvas.
 */
export const MINIMAL_ELEGANT_THEME: MindmapTheme = {
  name: 'minimal-elegant',
  label: '流光',
  isDark: false,
  fontFamily: SHARED_FONT_FAMILY,
  canvas: {
    background: '#FAFBFD',
    dotColor: '#E1E6EF',
    lodMinZoom: 0.3,
  },
  branchPalette: MINIMAL_ELEGANT_PALETTE,
  nodes: {
    root: {
      fontSize: 19,
      fontWeight: 600,
      lineHeight: 27,
      paddingX: 26,
      paddingY: 14,
      borderRadius: 16,
      borderWidth: 0,
      inverted: true,
      maxWidth: 336,
      minWidth: 122,
      textColor: '#FFFFFF',
      backgroundColor: '#E5484D',
      fillMode: 'fixed',
      shape: 'card',
      shadowColor: 'rgba(229, 72, 77, 0.24)',
      shadowBlur: 18,
      shadowOffsetY: 5,
    },
    primary: {
      fontSize: 15,
      fontWeight: 500,
      lineHeight: 22,
      paddingX: 18,
      paddingY: 10,
      borderRadius: 12,
      borderWidth: 1.25,
      maxWidth: 284,
      minWidth: 82,
      textColor: '#181C25',
      backgroundColor: '#FFFFFF',
      fillMode: 'fixed',
      shape: 'card',
      shadowColor: 'rgba(15, 23, 42, 0.055)',
      shadowBlur: 12,
      shadowOffsetY: 3,
    },
    secondary: {
      fontSize: 13.5,
      fontWeight: 400,
      lineHeight: 21,
      paddingX: 9,
      paddingY: 5,
      borderRadius: 6,
      borderWidth: 0,
      maxWidth: 264,
      minWidth: 46,
      textColor: '#262B36',
      backgroundColor: 'transparent',
      fillMode: 'fixed',
      shape: 'underline',
    },
  },
  edge: {
    trunkWidth: 2.8,
    branchWidth: 1.75,
    underlineWidth: 1.75,
    controlRatio: 0.54,
    ancestorHighlightWidth: 3.2,
  },
  layout: {
    levelGapRoot: 72,
    levelGapBranch: 46,
    siblingGapPrimary: 24,
    siblingGapSecondary: 13,
    badgeGap: 6,
    tagHeight: 18,
  },
  interaction: {
    selectionColor: '#4F6EF7',
    selectionShadow: 'rgba(79, 110, 247, 0.18)',
    hoverBorderColor: 'rgba(79, 110, 247, 0.42)',
    marqueeFill: 'rgba(79, 110, 247, 0.07)',
    marqueeStroke: '#4F6EF7',
    dropIndicatorStroke: '#4F6EF7',
    dropIndicatorFill: 'rgba(79, 110, 247, 0.09)',
    ghostOpacity: 0.84,
    ghostBg: '#FFFFFF',
    ghostTextColor: '#181C25',
    underlineEditBg: '#FFFFFF',
  },
  collapseBadge: {
    height: 18,
    minWidth: 22,
    fontSize: 11,
    offset: 10,
    bg: '#FFFFFF',
    textColor: '#181C25',
  },
  priorities: {
    P0: { label: 'P0', bg: '#FDE8EC', color: '#D63856' },
    P1: { label: 'P1', bg: '#FEF1E1', color: '#D47215' },
    P2: { label: 'P2', bg: '#E8EEFE', color: '#3B5BE8' },
    P3: { label: 'P3', bg: '#EFF2F6', color: '#5A6475' },
  },
  tag: {
    bg: '#EEF1F6',
    color: '#4E5969',
    fontSize: 11,
    paddingX: 7,
    radius: 99,
  },
};

export const CLASSIC_DARK_BRANCH_PALETTE: readonly BranchColorToken[] = [
  { name: 'azure-blue', main: '#5B8CFF', soft: 'rgba(91, 140, 255, 0.16)', border: 'rgba(91, 140, 255, 0.45)' },
  { name: 'mint-green', main: '#26D09B', soft: 'rgba(38, 208, 155, 0.16)', border: 'rgba(38, 208, 155, 0.45)' },
  { name: 'amber-orange', main: '#FFA940', soft: 'rgba(255, 169, 64, 0.16)', border: 'rgba(255, 169, 64, 0.45)' },
  { name: 'coral-red', main: '#FF6B66', soft: 'rgba(255, 107, 102, 0.16)', border: 'rgba(255, 107, 102, 0.45)' },
  { name: 'violet-purple', main: '#A174FF', soft: 'rgba(161, 116, 255, 0.16)', border: 'rgba(161, 116, 255, 0.45)' },
  { name: 'cyan-teal', main: '#29C7E0', soft: 'rgba(41, 199, 224, 0.16)', border: 'rgba(41, 199, 224, 0.45)' },
];

export const MINIMAL_ELEGANT_DARK_PALETTE: readonly BranchColorToken[] = [
  { name: 'indigo-mist', main: '#6E8BFF', soft: 'rgba(110, 139, 255, 0.16)', border: 'rgba(110, 139, 255, 0.46)' },
  { name: 'sage-emerald', main: '#2AC4A2', soft: 'rgba(42, 196, 162, 0.16)', border: 'rgba(42, 196, 162, 0.46)' },
  { name: 'warm-ochre', main: '#F4A259', soft: 'rgba(244, 162, 89, 0.16)', border: 'rgba(244, 162, 89, 0.46)' },
  { name: 'plum-rose', main: '#EC6AA8', soft: 'rgba(236, 106, 168, 0.16)', border: 'rgba(236, 106, 168, 0.46)' },
  { name: 'iris-violet', main: '#A185FF', soft: 'rgba(161, 133, 255, 0.16)', border: 'rgba(161, 133, 255, 0.46)' },
  { name: 'glacial-cyan', main: '#33B8D4', soft: 'rgba(51, 184, 212, 0.16)', border: 'rgba(51, 184, 212, 0.46)' },
];

const DARK_PRIORITIES: Record<'P0' | 'P1' | 'P2' | 'P3', PriorityToken> = {
  P0: { label: 'P0', bg: 'rgba(248, 113, 113, 0.22)', color: '#FCA5A5' },
  P1: { label: 'P1', bg: 'rgba(251, 191, 36, 0.22)', color: '#FDE68A' },
  P2: { label: 'P2', bg: 'rgba(96, 165, 250, 0.22)', color: '#93C5FD' },
  P3: { label: 'P3', bg: 'rgba(148, 163, 184, 0.22)', color: '#CBD5E1' },
};

/**
 * Dark appearance variant of CLASSIC_THEME (identical layout geometry for zero-shift switching).
 */
export const CLASSIC_DARK_THEME: MindmapTheme = {
  ...CLASSIC_THEME,
  isDark: true,
  canvas: {
    background: '#131722',
    dotColor: '#273044',
    lodMinZoom: 0.3,
  },
  branchPalette: CLASSIC_DARK_BRANCH_PALETTE,
  nodes: {
    root: {
      ...CLASSIC_THEME.nodes.root,
      textColor: '#F8FAFC',
      backgroundColor: '#2563EB',
      shadowColor: 'rgba(37, 99, 235, 0.32)',
    },
    primary: {
      ...CLASSIC_THEME.nodes.primary,
      textColor: '#F1F5F9',
      backgroundColor: '#1E2433',
      shadowColor: 'rgba(0, 0, 0, 0.36)',
    },
    secondary: {
      ...CLASSIC_THEME.nodes.secondary,
      textColor: '#E2E8F0',
    },
  },
  interaction: {
    ...CLASSIC_THEME.interaction,
    selectionColor: '#60A5FA',
    selectionShadow: 'rgba(96, 165, 250, 0.32)',
    hoverBorderColor: 'rgba(96, 165, 250, 0.55)',
    marqueeFill: 'rgba(96, 165, 250, 0.14)',
    marqueeStroke: '#60A5FA',
    dropIndicatorStroke: '#60A5FA',
    dropIndicatorFill: 'rgba(96, 165, 250, 0.16)',
    ghostBg: '#1E2433',
    ghostTextColor: '#F8FAFC',
    underlineEditBg: '#1E2433',
  },
  collapseBadge: {
    ...CLASSIC_THEME.collapseBadge,
    bg: '#1E2433',
    textColor: '#F1F5F9',
  },
  priorities: DARK_PRIORITIES,
  tag: {
    ...CLASSIC_THEME.tag,
    bg: 'rgba(255, 255, 255, 0.10)',
    color: '#CBD5E1',
  },
};

/**
 * Dark appearance variant of MINIMAL_ELEGANT_THEME (identical layout geometry for zero-shift switching).
 */
export const MINIMAL_ELEGANT_DARK_THEME: MindmapTheme = {
  ...MINIMAL_ELEGANT_THEME,
  isDark: true,
  canvas: {
    background: '#121621',
    dotColor: '#252E42',
    lodMinZoom: 0.3,
  },
  branchPalette: MINIMAL_ELEGANT_DARK_PALETTE,
  nodes: {
    root: {
      ...MINIMAL_ELEGANT_THEME.nodes.root,
      textColor: '#FFFFFF',
      backgroundColor: '#F05E64',
      shadowColor: 'rgba(240, 94, 100, 0.32)',
    },
    primary: {
      ...MINIMAL_ELEGANT_THEME.nodes.primary,
      textColor: '#F1F5F9',
      backgroundColor: '#1B2130',
      shadowColor: 'rgba(0, 0, 0, 0.36)',
    },
    secondary: {
      ...MINIMAL_ELEGANT_THEME.nodes.secondary,
      textColor: '#E2E8F0',
    },
  },
  interaction: {
    ...MINIMAL_ELEGANT_THEME.interaction,
    selectionColor: '#6E8BFF',
    selectionShadow: 'rgba(110, 139, 255, 0.30)',
    hoverBorderColor: 'rgba(110, 139, 255, 0.55)',
    marqueeFill: 'rgba(110, 139, 255, 0.14)',
    marqueeStroke: '#6E8BFF',
    dropIndicatorStroke: '#6E8BFF',
    dropIndicatorFill: 'rgba(110, 139, 255, 0.16)',
    ghostBg: '#1B2130',
    ghostTextColor: '#F8FAFC',
    underlineEditBg: '#1B2130',
  },
  collapseBadge: {
    ...MINIMAL_ELEGANT_THEME.collapseBadge,
    bg: '#1B2130',
    textColor: '#F1F5F9',
  },
  priorities: DARK_PRIORITIES,
  tag: {
    ...MINIMAL_ELEGANT_THEME.tag,
    bg: 'rgba(255, 255, 255, 0.10)',
    color: '#CBD5E1',
  },
};

/**
 * Dark appearance variant of XMIND_CLASSIC_THEME (obsidian canvas + neon-pastel capsules,
 * identical layout geometry to XMIND_CLASSIC_THEME for zero-shift Light/Dark toggling).
 */
export const XMIND_CLASSIC_DARK_THEME: MindmapTheme = {
  ...XMIND_CLASSIC_THEME,
  isDark: true,
  canvas: {
    background: '#131722',
    dotColor: '#273044',
    lodMinZoom: 0.3,
  },
  branchPalette: XMIND_DARK_PALETTE,
  nodes: {
    root: {
      ...XMIND_CLASSIC_THEME.nodes.root,
      borderWidth: 1.5,
      textColor: '#F8FAFC',
      backgroundColor: '#2563EB',
      shadowColor: 'rgba(37, 99, 235, 0.35)',
    },
    primary: {
      ...XMIND_CLASSIC_THEME.nodes.primary,
      borderWidth: 1.5,
      textColor: '#F1F5F9',
      backgroundColor: '#1E2433',
      fillMode: 'fixed',
      shadowColor: 'rgba(0, 0, 0, 0.35)',
    },
    secondary: {
      ...XMIND_CLASSIC_THEME.nodes.secondary,
      textColor: '#E2E8F0',
      backgroundColor: '#1B2130',
      fillMode: 'branch-soft',
    },
  },
  interaction: {
    ...XMIND_CLASSIC_THEME.interaction,
    selectionColor: '#60A5FA',
    selectionShadow: 'rgba(96, 165, 250, 0.32)',
    hoverBorderColor: 'rgba(96, 165, 250, 0.55)',
    marqueeFill: 'rgba(96, 165, 250, 0.14)',
    marqueeStroke: '#60A5FA',
    dropIndicatorStroke: '#60A5FA',
    dropIndicatorFill: 'rgba(96, 165, 250, 0.16)',
    ghostBg: '#1E2433',
    ghostTextColor: '#F8FAFC',
    underlineEditBg: '#1E2433',
  },
  collapseBadge: {
    ...XMIND_CLASSIC_THEME.collapseBadge,
    bg: '#1E2433',
    textColor: '#F1F5F9',
  },
  priorities: DARK_PRIORITIES,
  tag: {
    ...XMIND_CLASSIC_THEME.tag,
    bg: 'rgba(255, 255, 255, 0.10)',
    color: '#CBD5E1',
  },
};

export interface SolidAccentPreset {
  readonly key: string;
  readonly label: string;
  readonly rgb: readonly [number, number, number];
  readonly token: BranchColorToken;
  readonly darkRgb: readonly [number, number, number];
  readonly darkToken: BranchColorToken;
}

export const SOLID_THEME_NAME = 'solid-color' as const;

/**
 * Curated solid-color theme accent presets derived directly from MINIMAL_ELEGANT_THEME
 * (root coral crimson + all 6 MINIMAL_ELEGANT_PALETTE hues) with matched Light & Dark tokens.
 */
export const SOLID_ACCENT_PRESETS: readonly SolidAccentPreset[] = [
  {
    key: 'indigo-mist',
    label: '靛蓝',
    rgb: [79, 110, 247],
    token: MINIMAL_ELEGANT_PALETTE[0],
    darkRgb: [110, 139, 255],
    darkToken: MINIMAL_ELEGANT_DARK_PALETTE[0],
  },
  {
    key: 'crimson-red',
    label: '绯红',
    rgb: [229, 72, 77],
    token: {
      name: 'crimson-red',
      main: '#E5484D',
      soft: 'rgba(229, 72, 77, 0.08)',
      border: 'rgba(229, 72, 77, 0.34)',
    },
    darkRgb: [240, 94, 100],
    darkToken: {
      name: 'crimson-red',
      main: '#F05E64',
      soft: 'rgba(240, 94, 100, 0.16)',
      border: 'rgba(240, 94, 100, 0.46)',
    },
  },
  {
    key: 'sage-emerald',
    label: '翠绿',
    rgb: [21, 168, 136],
    token: MINIMAL_ELEGANT_PALETTE[1],
    darkRgb: [42, 196, 162],
    darkToken: MINIMAL_ELEGANT_DARK_PALETTE[1],
  },
  {
    key: 'warm-ochre',
    label: '琥珀橙',
    rgb: [232, 139, 56],
    token: MINIMAL_ELEGANT_PALETTE[2],
    darkRgb: [244, 162, 89],
    darkToken: MINIMAL_ELEGANT_DARK_PALETTE[2],
  },
  {
    key: 'plum-rose',
    label: '玫红',
    rgb: [217, 70, 143],
    token: MINIMAL_ELEGANT_PALETTE[3],
    darkRgb: [236, 106, 168],
    darkToken: MINIMAL_ELEGANT_DARK_PALETTE[3],
  },
  {
    key: 'iris-violet',
    label: '鸢尾紫',
    rgb: [132, 99, 242],
    token: MINIMAL_ELEGANT_PALETTE[4],
    darkRgb: [161, 133, 255],
    darkToken: MINIMAL_ELEGANT_DARK_PALETTE[4],
  },
  {
    key: 'glacial-cyan',
    label: '冰川青',
    rgb: [24, 154, 180],
    token: MINIMAL_ELEGANT_PALETTE[5],
    darkRgb: [51, 184, 212],
    darkToken: MINIMAL_ELEGANT_DARK_PALETTE[5],
  },
];

export const DEFAULT_SOLID_ACCENT_KEY = SOLID_ACCENT_PRESETS[0].key;

export function getSolidAccentPreset(key?: string): SolidAccentPreset {
  if (!key) return SOLID_ACCENT_PRESETS[0];
  return SOLID_ACCENT_PRESETS.find((p) => p.key === key) ?? SOLID_ACCENT_PRESETS[0];
}

const solidThemeCache = new Map<string, MindmapTheme>();

/**
 * Monochrome Solid-Color theme ("纯色"):
 * Shares the airy canvas, crisp floating primary cards, and clean underline leaves
 * of MINIMAL_ELEGANT_THEME (in both Light and Dark appearances), while unifying the root,
 * every branch, edge, underline, badge, and selection highlight under a single accent color.
 */
export function createSolidTheme(
  accentKey?: string,
  colorMode: ColorMode = 'light'
): MindmapTheme {
  const preset = getSolidAccentPreset(accentKey);
  const cacheKey = `${colorMode}:${preset.key}`;
  const cached = solidThemeCache.get(cacheKey);
  if (cached) return cached;

  const isDark = colorMode === 'dark';
  const base = isDark ? MINIMAL_ELEGANT_DARK_THEME : MINIMAL_ELEGANT_THEME;
  const activeToken = isDark ? preset.darkToken : preset.token;
  const [r, g, b] = isDark ? preset.darkRgb : preset.rgb;
  const rgba = (alpha: number) => `rgba(${r}, ${g}, ${b}, ${alpha})`;

  const theme: MindmapTheme = {
    ...base,
    name: SOLID_THEME_NAME,
    label: '纯色',
    accentKey: preset.key,
    isDark,
    branchPalette: [activeToken],
    nodes: {
      root: {
        ...base.nodes.root,
        backgroundColor: activeToken.main,
        shadowColor: rgba(isDark ? 0.34 : 0.24),
      },
      primary: {
        ...base.nodes.primary,
        borderWidth: 1.35,
      },
      secondary: {
        ...base.nodes.secondary,
      },
    },
    interaction: {
      ...base.interaction,
      selectionColor: activeToken.main,
      selectionShadow: rgba(isDark ? 0.32 : 0.2),
      hoverBorderColor: rgba(isDark ? 0.55 : 0.45),
      marqueeFill: rgba(isDark ? 0.14 : 0.08),
      marqueeStroke: activeToken.main,
      dropIndicatorStroke: activeToken.main,
      dropIndicatorFill: rgba(isDark ? 0.16 : 0.1),
    },
  };

  solidThemeCache.set(cacheKey, theme);
  return theme;
}

export const SOLID_THEME: MindmapTheme = createSolidTheme(DEFAULT_SOLID_ACCENT_KEY, 'light');

export const MINDMAP_THEMES: readonly MindmapTheme[] = [
  CLASSIC_THEME,
  MINIMAL_ELEGANT_THEME,
  SOLID_THEME,
  XMIND_CLASSIC_THEME,
  XMIND_DARK_THEME,
];

/**
 * Normalizes persisted theme name & color mode, migrating legacy `'xmind-dark'`
 * preferences/files cleanly to `{ themeName: 'xmind-classic', colorMode: 'dark' }`.
 */
export function normalizeThemeSelection(
  themeName?: string | null,
  colorMode?: ColorMode | string | null
): { themeName: string; colorMode: ColorMode } {
  const explicitMode: ColorMode | null =
    colorMode === 'dark' ? 'dark' : colorMode === 'light' ? 'light' : null;
  if (themeName === 'xmind-dark') {
    return {
      themeName: XMIND_CLASSIC_THEME.name,
      colorMode: explicitMode ?? 'dark',
    };
  }
  const validNames = new Set([
    CLASSIC_THEME.name,
    MINIMAL_ELEGANT_THEME.name,
    XMIND_CLASSIC_THEME.name,
    SOLID_THEME_NAME,
  ]);
  return {
    themeName: themeName && validNames.has(themeName) ? themeName : CLASSIC_THEME.name,
    colorMode: explicitMode ?? 'light',
  };
}

export function getThemeByName(
  name: string,
  solidAccentKey?: string,
  colorMode?: ColorMode
): MindmapTheme {
  if (colorMode !== undefined) {
    if (name === SOLID_THEME_NAME) {
      return createSolidTheme(solidAccentKey, colorMode);
    }
    if (name === MINIMAL_ELEGANT_THEME.name) {
      return colorMode === 'dark' ? MINIMAL_ELEGANT_DARK_THEME : MINIMAL_ELEGANT_THEME;
    }
    if (name === XMIND_CLASSIC_THEME.name || name === XMIND_DARK_THEME.name) {
      return colorMode === 'dark' ? XMIND_CLASSIC_DARK_THEME : XMIND_CLASSIC_THEME;
    }
    return colorMode === 'dark' ? CLASSIC_DARK_THEME : CLASSIC_THEME;
  }

  if (name === SOLID_THEME_NAME) {
    return createSolidTheme(solidAccentKey, 'light');
  }
  return MINDMAP_THEMES.find((t) => t.name === name) ?? CLASSIC_THEME;
}

export function getNodeStyleForDepth(theme: MindmapTheme, depth: number): NodeStyleToken {
  if (depth === 0) return theme.nodes.root;
  if (depth === 1) return theme.nodes.primary;
  return theme.nodes.secondary;
}

export function getBranchColor(theme: MindmapTheme, index: number): BranchColorToken {
  const palette = theme.branchPalette;
  const safeIndex = ((index % palette.length) + palette.length) % palette.length;
  return palette[safeIndex];
}

export function resolveNodeFillColor(
  style: NodeStyleToken,
  branchColor: BranchColorToken
): string {
  if (style.fillMode === 'branch') return branchColor.main;
  if (style.fillMode === 'branch-soft') return branchColor.soft;
  return style.backgroundColor;
}

/**
 * Resolves the shared canvas dot-grid specification for any theme,
 * ensuring consistent spacing/radius/minZoom while honoring each theme's dot color.
 */
export function resolveCanvasDotGrid(theme: MindmapTheme): CanvasDotGridSpec {
  return {
    color:
      theme.canvas.dotColor ??
      (theme.isDark ? SHARED_CANVAS_DOT_GRID.darkColor : SHARED_CANVAS_DOT_GRID.lightColor),
    spacing: theme.canvas.dotSpacing ?? SHARED_CANVAS_DOT_GRID.spacing,
    radius: theme.canvas.dotRadius ?? SHARED_CANVAS_DOT_GRID.radius,
    minZoom: theme.canvas.dotMinZoom ?? SHARED_CANVAS_DOT_GRID.minZoom,
  };
}
