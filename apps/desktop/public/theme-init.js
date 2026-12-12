(function () {
  try {
    var t = localStorage.getItem('raymind-theme') || 'classic-light';
    var savedMode = localStorage.getItem('raymind-color-mode');
    var isDark = savedMode ? savedMode === 'dark' : t === 'xmind-dark';
    var bg = isDark
      ? t === 'minimal-elegant' || t === 'solid-color'
        ? '#121621'
        : '#131722'
      : t === 'xmind-classic'
        ? '#FFFFFF'
        : t === 'minimal-elegant' || t === 'solid-color'
          ? '#FAFBFD'
          : '#F5F6F7';
    var bgRgb = isDark
      ? t === 'minimal-elegant' || t === 'solid-color'
        ? '18, 22, 33'
        : '19, 23, 34'
      : t === 'xmind-classic'
        ? '255, 255, 255'
        : t === 'minimal-elegant' || t === 'solid-color'
          ? '250, 251, 253'
          : '245, 246, 247';
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    document.documentElement.style.setProperty('--bg-canvas', bg);
    document.documentElement.style.setProperty('--bg-canvas-rgb', bgRgb);
    document.documentElement.style.background = bg;
  } catch {
    // Ignore storage access errors in restricted environments
  }
})();
