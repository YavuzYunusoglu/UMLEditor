'use strict';
/* Diyagram renk temaları. Arayüz renkleri css/style.css içinde. */
(function (global) {
  const App = (global.App = global.App || {});

  const themes = {
    dark: {
      name: 'dark', dark: true,
      canvas: '#13141d', node: '#212333', nodeStroke: '#565d78', header: '#303448',
      text: '#f1f3ff', textDim: '#c2c8df', edge: '#9199b6', labelBg: '#13141d',
      accent: '#9986ff', frameStroke: '#565d78',
      vis: { '+': '#3ecf8e', '-': '#ff6b6b', '#': '#f5a623', '~': '#5bc0eb' },
    },
    light: {
      name: 'light', dark: false,
      canvas: '#f7f8fc', node: '#ffffff', nodeStroke: '#9ba3bc', header: '#e8ebf4',
      text: '#202239', textDim: '#464c64', edge: '#69718e', labelBg: '#f7f8fc',
      accent: '#6244df', frameStroke: '#a8b0c0',
      vis: { '+': '#087449', '-': '#be304d', '#': '#925907', '~': '#17688e' },
    },
  };

  /* Bir vurgu rengini temaya göre dolgu/çizgi/başlık renklerine çevir */
  function tint(T, color) {
    const U = App.U;
    if (!color) return { fill: T.node, stroke: T.nodeStroke, header: T.header };
    if (T.dark) {
      return { fill: U.mix(T.node, color, 0.16), stroke: U.mix(T.node, color, 0.8), header: U.mix(T.node, color, 0.36) };
    }
    return { fill: U.mix('#ffffff', color, 0.12), stroke: U.mix(color, '#000000', 0.12), header: U.mix('#ffffff', color, 0.3) };
  }

  const scheme = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)');
  let preference = 'system';
  try {
    const saved = global.localStorage && localStorage.getItem('umlstudio.theme');
    if (saved === 'light' || saved === 'dark') preference = saved;
  } catch (e) { /* depolama yok */ }

  App.Theme = {
    themes, tint,
    get preference() { return preference; },
    get name() { return preference === 'system' ? (scheme && !scheme.matches ? 'light' : 'dark') : preference; },
    current() { return themes[this.name]; },
    set(name) {
      if (name !== 'system' && !themes[name]) return;
      preference = name;
      if (typeof document !== 'undefined') document.documentElement.dataset.theme = this.name;
      try { localStorage.setItem('umlstudio.theme', name); } catch (e) { /* yok say */ }
    },
    toggle() { this.set(this.name === 'dark' ? 'light' : 'dark'); },
  };
})(typeof window !== 'undefined' ? window : globalThis);
