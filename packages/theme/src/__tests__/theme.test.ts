import { describe, expect, it } from 'vitest';
import {
  CLASSIC_DARK_THEME,
  CLASSIC_THEME,
  MINIMAL_ELEGANT_DARK_THEME,
  MINIMAL_ELEGANT_THEME,
  SOLID_ACCENT_PRESETS,
  SOLID_THEME_NAME,
  XMIND_CLASSIC_DARK_THEME,
  XMIND_CLASSIC_THEME,
  createSolidTheme,
  getSolidAccentPreset,
  getThemeByName,
  normalizeThemeSelection,
  resolveCanvasDotGrid,
  type MindmapTheme,
} from '../index';

function assertGeometryParity(light: MindmapTheme, dark: MindmapTheme): void {
  expect(light.name).toBe(dark.name);
  expect(Boolean(light.isDark)).toBe(false);
  expect(Boolean(dark.isDark)).toBe(true);
  expect(light.fontFamily).toBe(dark.fontFamily);
  expect(light.layout).toEqual(dark.layout);
  expect(light.edge.trunkWidth).toBe(dark.edge.trunkWidth);
  expect(light.edge.branchWidth).toBe(dark.edge.branchWidth);
  expect(light.edge.underlineWidth).toBe(dark.edge.underlineWidth);
  expect(light.tag.fontSize).toBe(dark.tag.fontSize);
  expect(light.tag.paddingX).toBe(dark.tag.paddingX);
  expect(light.tag.radius).toBe(dark.tag.radius);

  for (const level of ['root', 'primary', 'secondary'] as const) {
    const l = light.nodes[level];
    const d = dark.nodes[level];
    expect(l.shape).toBe(d.shape);
    expect(l.fontSize).toBe(d.fontSize);
    expect(l.fontWeight).toBe(d.fontWeight);
    expect(l.lineHeight).toBe(d.lineHeight);
    expect(l.paddingX).toBe(d.paddingX);
    expect(l.paddingY).toBe(d.paddingY);
    expect(l.borderRadius).toBe(d.borderRadius);
    expect(l.minWidth).toBe(d.minWidth);
    expect(l.maxWidth).toBe(d.maxWidth);
  }
}

describe('@raymind/theme', () => {
  it('Maintains strict Light/Dark geometry parity across every built-in theme and solid accent preset', () => {
    assertGeometryParity(CLASSIC_THEME, CLASSIC_DARK_THEME);
    assertGeometryParity(MINIMAL_ELEGANT_THEME, MINIMAL_ELEGANT_DARK_THEME);
    assertGeometryParity(XMIND_CLASSIC_THEME, XMIND_CLASSIC_DARK_THEME);

    for (const preset of SOLID_ACCENT_PRESETS) {
      const lightSolid = createSolidTheme(preset.key, 'light');
      const darkSolid = createSolidTheme(preset.key, 'dark');
      assertGeometryParity(lightSolid, darkSolid);
      expect(lightSolid.accentKey).toBe(preset.key);
      expect(darkSolid.accentKey).toBe(preset.key);
      expect(lightSolid.nodes.root.backgroundColor).toBe(preset.token.main);
      expect(darkSolid.nodes.root.backgroundColor).toBe(preset.darkToken.main);
    }
  });

  it('Normalizes theme & colorMode selections safely for unknown, null, and legacy inputs', () => {
    expect(normalizeThemeSelection(null, null)).toEqual({
      themeName: 'classic-light',
      colorMode: 'light',
    });
    expect(normalizeThemeSelection('non-existent', 'dark')).toEqual({
      themeName: 'classic-light',
      colorMode: 'dark',
    });
    expect(normalizeThemeSelection('xmind-dark', null)).toEqual({
      themeName: 'xmind-classic',
      colorMode: 'dark',
    });
    expect(normalizeThemeSelection(SOLID_THEME_NAME, 'dark')).toEqual({
      themeName: SOLID_THEME_NAME,
      colorMode: 'dark',
    });

    // Unknown solid accent falls back deterministically to the default preset
    const fallbackPreset = getSolidAccentPreset('unknown-key');
    expect(fallbackPreset.key).toBe(SOLID_ACCENT_PRESETS[0].key);
    expect(getThemeByName(SOLID_THEME_NAME, 'unknown-key', 'light').accentKey).toBe(
      fallbackPreset.key
    );
  });

  it('Resolves dot-grid colors cleanly for both Light and Dark themes', () => {
    const lightGrid = resolveCanvasDotGrid(CLASSIC_THEME);
    const darkGrid = resolveCanvasDotGrid(CLASSIC_DARK_THEME);
    expect(lightGrid.spacing).toBe(darkGrid.spacing);
    expect(lightGrid.radius).toBe(darkGrid.radius);
    expect(lightGrid.color).not.toBe(darkGrid.color);
  });
});
