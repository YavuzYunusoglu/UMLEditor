'use strict';
/* Sunum sayfasını önizleme ölçeğinden ve ekran çözünürlüğünden bağımsız kaydet. */
(function (global) {
  const { U, IO } = global.App;
  const scripts = new Map();

  // Yerel dosyadan açıldığında da çalışır. PDF araçlarını yalnızca ilk istekte yükle.
  function loadScript(src) {
    if (!scripts.has(src)) {
      scripts.set(src, new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        script.onerror = () => {
          scripts.delete(src);
          script.remove();
          reject(new Error(src));
        };
        document.head.append(script);
      }));
    }
    return scripts.get(src);
  }

  function dimensions(width, height, units) {
    return [width * units / 25.4, height * units / 25.4];
  }

  // Önizlemede viewBox dışındaki boşluklar da kâğıdın parçasıdır.
  function pageBox(box, width, height) {
    const scale = Math.max(box.width / width, box.height / height);
    const w = width * scale, h = height * scale;
    return [box.x + (box.width - w) / 2, box.y + (box.height - h) / 2, w, h];
  }

  function snapshot(source, width, height, background) {
    const svg = source.cloneNode(true);
    const [x, y, w, h] = pageBox(source.viewBox.baseVal, width, height);
    svg.setAttribute('viewBox', [x, y, w, h].join(' '));
    if (background) {
      const rect = document.createElementNS(svg.namespaceURI, 'rect');
      for (const [k, v] of Object.entries({ x, y, width: w, height: h, fill: background })) rect.setAttribute(k, v);
      svg.prepend(rect);
    }
    // Farklı platformlarda yazı tipi değişse de satırlar kart genişliğini korur.
    const texts = svg.querySelectorAll('text, tspan[x]');
    source.querySelectorAll('text, tspan[x]').forEach((node, i) => {
      // Markdown her parçanın x konumunu ayrıca verir. Uzunluğunu da ayrı ölç.
      if (node.querySelector('tspan[x]')) return;
      const length = node.getComputedTextLength();
      if (length > 0) {
        texts[i].setAttribute('textLength', length);
        texts[i].setAttribute('lengthAdjust', 'spacingAndGlyphs');
      }
    });
    return svg;
  }

  // PDFKit PNG ve JPEG okur. Varsa yalnızca diğer biçimlerdeki portreleri dönüştür.
  async function preparePortrait(image) {
    const src = image.getAttribute('href');
    if (/^data:image\/(png|jpe?g);base64,/.test(src)) return;
    if (!/^data:image\/(webp|gif);base64,/.test(src)) throw new Error('image');
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext('2d').drawImage(img, 0, 0);
    image.setAttribute('href', canvas.toDataURL('image/png'));
  }

  async function vectorPDF(svg, width, height, title) {
    await Promise.all([
      ...['pdfkit', 'svg-to-pdfkit', 'fonts'].map(name => loadScript('vendor/pdf/' + name + '.js')),
      ...Array.from(svg.querySelectorAll('image'), preparePortrait),
    ]);
    const size = dimensions(width, height, 72);
    svg.setAttribute('width', size[0]);
    svg.setAttribute('height', size[1]);
    const doc = new global.PDFDocument({ size, margin: 0, info: { Title: title, Creator: 'UML Studio' } });
    const fonts = new Set();
    return new Promise((resolve, reject) => {
      const chunks = [];
      doc.on('data', chunk => chunks.push(chunk));
      doc.on('error', reject);
      doc.on('end', () => resolve(new Blob(chunks, { type: 'application/pdf' })));
      global.SVGtoPDF(doc, svg, 0, 0, {
        assumePt: true,
        fontCallback(family, bold, italic, options) {
          const name = (/mono|consolas/i.test(family) ? 'RobotoMono' : 'Inter') + (bold ? 'Bold' : '');
          if (!fonts.has(name)) {
            const bytes = Uint8Array.from(atob(global.App.pdfFonts[name]), ch => ch.charCodeAt(0));
            doc.registerFont(name, bytes);
            fonts.add(name);
          }
          options.fauxItalic = italic;
          return name;
        },
        warningCallback(message) { throw new Error(message.slice(0, 100)); },
      });
      doc.end();
    });
  }

  async function save(format, source, width, height, background) {
    const svg = snapshot(source, width, height, background);
    const { doc, tab } = global.App.Store;
    const name = U.safeFileName(doc.name) + '-' + U.safeFileName(tab.name);
    let file;
    if (format === 'pdf') {
      file = await vectorPDF(svg, width, height, name);
    } else {
      const png = format === 'png';
      const [w, h] = dimensions(width, height, 300).map(Math.round);
      svg.setAttribute('width', png ? w : width + 'mm');
      svg.setAttribute('height', png ? h : height + 'mm');
      const xml = new XMLSerializer().serializeToString(svg);
      file = png ? await IO.pngBlob({ svg: xml, w, h }, 1) : new Blob([xml], { type: 'image/svg+xml' });
    }
    U.download(name + '.' + format, file);
  }

  function cardPDF(out, title) {
    const host = U.h('div', { html: out.svg, style: { position: 'fixed', visibility: 'hidden', pointerEvents: 'none' } });
    document.body.append(host);
    try {
      const w = out.w * 25.4 / 96, h = out.h * 25.4 / 96;
      return vectorPDF(snapshot(host.firstElementChild, w, h), w, h, title);
    } finally {
      host.remove();
    }
  }

  global.App.PageExport = { save, pageBox, dimensions, cardPDF };
})(typeof window !== 'undefined' ? window : globalThis);
