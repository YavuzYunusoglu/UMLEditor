'use strict';
/* Sunum, etkin sekmenin geçici bir görünümüdür. Düzenleyiciye ve geçmişe yazmaz. */
(function (global) {
  const App = global.App;
  const { U, Geo, Store, $t } = App;
  const h = U.h;

  // Düğümlerin kapladığı aralıkları koru. Sadece tamamen boş şeritleri daralt.
  // Elle taşınmış çizgi noktalarını da aynı koordinat dönüşümünden geçir.
  function tighten(tab, axis, size, gap) {
    const boxes = tab.nodes.map(Geo.bounds).sort((a, b) => a[axis] - b[axis]);
    const points = tab.nodes.slice();
    for (const edge of tab.edges) {
      if (edge.points) points.push(...edge.points);
      if (edge.mid) points.push(edge.mid);
    }
    points.sort((a, b) => a[axis] - b[axis]);
    let end = -Infinity, shift = 0, i = 0;
    for (const b of boxes) {
      const space = b[axis] - end;
      if (space > gap && isFinite(end)) {
        while (i < points.length && points[i][axis] < b[axis]) {
          const p = points[i++];
          p[axis] -= shift + Math.max(0, p[axis] - end) * (1 - gap / space);
        }
        shift += space - gap;
      }
      end = Math.max(end, b[axis] + b[size]);
    }
    while (i < points.length) points[i++][axis] -= shift;
  }

  // Baskı yönü seçildiğinde katman sırasını kullan, geniş katmanları satırlara böl.
  // Ölçüler gerçek kart boyutlarıdır. Yazı ve şekiller hiçbir eksende esnetilmez.
  function pageRows(nodes, edges, ratio, gap) {
    const cards = nodes.map(n => ({ node: n, id: n.id, ...Geo.bounds(n) }));
    const linked = new Set(edges.flatMap(e => [e.from, e.to]));
    const graph = cards.filter(c => linked.has(c.id));
    const loose = cards.filter(c => !linked.has(c.id));
    const layers = [];
    if (graph.length) {
      App.Layout.layered(graph, edges, { reverse: new Set(['inheritance', 'realization']), gapX: gap, gapY: gap });
      graph.sort((a, b) => Geo.center(a).y - Geo.center(b).y);
      for (const card of graph) {
        const last = layers.at(-1);
        if (!last || Geo.center(card).y - Geo.center(last[0]).y > 1) layers.push([card]);
        else last.push(card);
      }
      for (const layer of layers) layer.sort((a, b) => a.x - b.x);
    }
    if (loose.length) layers.push(loose.sort((a, b) => a.y - b.y || a.x - b.x));

    // En iyi baskı ölçeğini seç. Aynı ölçeğe yakınsa katmanları parçalamamayı tercih et.
    if (cards.length === 2 && ratio > 1) {
      const [first, second] = layers.flat();
      const width = first.w + gap + second.w, height = Math.max(first.h, second.h);
      return { rows: [{ cards: [first, second], w: width, h: height }], width, height };
    }
    const widest = Math.max(...cards.map(c => c.w));
    const area = cards.reduce((sum, c) => sum + (c.w + gap) * (c.h + gap), 0);
    const target = Math.sqrt(area * ratio);
    let best;
    function tryRows(groups, limit, fold) {
      const rows = [];
      let carry;
      for (const group of groups) {
        // Taşan son kartı, sığıyorsa bir sonraki katmanın sağına al.
        if (carry && !fold && group !== loose) {
          const extra = group.reduce((sum, c) => sum + c.w + gap, 0);
          if (carry.w + extra <= limit) {
            carry.cards.unshift(...group);
            carry.w += extra;
            carry.h = Math.max(carry.h, ...group.map(c => c.h));
            carry = null;
            continue;
          }
        }
        let row;
        for (const card of group) {
          if (!row || row.w + gap + card.w > limit) {
            row = { cards: [], w: 0, h: 0 };
            rows.push(row);
          }
          if (row.cards.length) row.w += gap;
          row.cards.push(card);
          row.w += card.w;
          row.h = Math.max(row.h, card.h);
        }
        carry = row.cards.length < group.length ? row : null;
      }
      const width = Math.max(...rows.map(r => r.w));
      const height = rows.reduce((sum, r) => sum + r.h + gap, -gap);
      // Satır araları sonradan açılabildiği için biraz geniş bir yerleşim de
      // dikey kâğıda uyabilir. Çok uzun, tek sütunlu sonuçları tercih etme.
      const wrongWay = ratio < 1 ? width > height + 80 * (rows.length - 1) : height > width;
      const splits = Math.max(0, rows.length - groups.length);
      const cost = Math.max(width / ratio, height) *
        (1 + (wrongWay ? .18 : 0) + (fold ? .025 : .04 * splits / rows.length));
      if (best && best.cost <= cost) return;
      if (fold) rows.forEach((r, i) => { if (i % 2) r.cards.reverse(); });
      best = { rows, width, height, cost };
    }
    const chain = graph.length > 1 && layers.filter(layer => layer !== loose).every(layer => layer.length === 1);
    const limits = new Set([widest, Infinity]);
    for (const factor of [.75, .9, 1, 1.1, 1.25, 1.5, 2]) limits.add(Math.max(widest, target * factor));
    for (const limit of limits) {
      tryRows(layers, limit, false);
      // Uzun zincirlerde bir sonraki satıra aynı kenardan devam et.
      if (chain) tryRows([graph, ...(loose.length ? [loose] : [])], limit, true);
    }
    return best;
  }

  function arrange(nodes, edges, ratio, gap) {
    if (nodes.length < 2) return;
    const { rows, width, height } = pageRows(nodes, edges, ratio, gap);
    // Artan boşluğu satır aralarına paylaştır, tek tük kartları uçlara savurma.
    const step = gap + U.clamp((width / ratio - height) / Math.max(1, rows.length - 1), 0, 80);
    const lookup = new Map();
    const spread = Math.min(80, Math.max(0, height * ratio - width));
    let y = 0;
    rows.forEach((row, i) => {
      const extra = row.cards.length > 1 ? spread : 0;
      let x = (width - row.w - extra) / 2;
      row.i = i;
      row.top = y;
      row.bottom = y + row.h;
      row.cards.forEach((c, j) => {
        c.node.x = Math.round(x);
        c.node.y = Math.round(y + (row.h - c.h) / 2);
        lookup.set(c.id, { i, j, row, x: x + c.w / 2 });
        x += c.w + gap + extra / Math.max(1, row.cards.length - 1);
      });
      y += row.h + step;
    });

    // Eski mutlak büküm noktaları yeni kartlara ait değil. Satır aralarından
    // ve ara satırları atlayan bağlantılarda dış kenarlardan geçir.
    const lanes = [0, 0];
    const tracks = rows.map(() => []);
    const track = (row, assign) => tracks[row.i].push(assign);
    for (const e of edges) {
      const a = lookup.get(e.from), b = lookup.get(e.to);
      if (a === b) continue;
      delete e.mid;
      delete e.points;
      e.routing = 'orthogonal';
      if (a.i === b.i) {
        if (Math.abs(a.j - b.j) === 1) {
          e.fromSide = a.j < b.j ? 'right' : 'left';
          e.toSide = a.j < b.j ? 'left' : 'right';
        } else {
          e.fromSide = e.toSide = 'bottom';
          track(a.row, y => { e.mid = { x: (a.x + b.x) / 2, y }; });
        }
        continue;
      }
      const down = a.i < b.i;
      e.fromSide = down ? 'bottom' : 'top';
      e.toSide = down ? 'top' : 'bottom';
      const upper = down ? a : b, lower = down ? b : a;
      if (lower.i - upper.i === 1) {
        track(upper.row, y => { e.mid = { x: (a.x + b.x) / 2, y }; });
      } else {
        const side = a.x + b.x < width ? 0 : 1;
        const offset = spread / 2 + 28 + 9 * lanes[side]++;
        const x = side ? width + offset : -offset;
        const outside = c => c.j === (side ? c.row.cards.length - 1 : 0);
        if (outside(a) && outside(b)) {
          e.fromSide = e.toSide = side ? 'right' : 'left';
          e.mid = { x, y: (upper.row.bottom + lower.row.top) / 2 };
        } else {
          const first = { x }, last = { x };
          e.points = down ? [first, last] : [last, first];
          track(upper.row, y => { first.y = y; });
          track(rows[lower.i - 1], y => { last.y = y; });
        }
      }
    }
    // Yatay bağlantı parçalarını ayrı hatlara dağıt, iki uçta oklar için yer bırak.
    tracks.forEach((list, i) => {
      const spacing = Math.min(10, (step - 46) / Math.max(1, list.length - 1));
      const middle = rows[i].bottom + step / 2;
      list.forEach((assign, k) => assign(middle + (k - (list.length - 1) / 2) * spacing));
    });
  }

  function fitPage(tab, opts) {
    const [w, h] = paperSize(opts.paper, opts.orientation);
    const ratio = (w - 16) / (h - 16);
    const gap = opts.compact ? 60 : 84;
    const frames = tab.nodes.filter(n => n.type === 'frame').sort((a, b) => a.w * a.h - b.w * b.h);
    if (!frames.length) return arrange(tab.nodes, tab.edges, ratio, gap);

    // Paket sınırlarını taşımadan önce mevcut içeriklerini belirle.
    const groups = new Map();
    for (const n of tab.nodes) {
      const b = Geo.bounds(n);
      const parent = frames.find(f => f !== n && f.w * f.h > b.w * b.h &&
        f.x <= b.x && f.y <= b.y && f.x + f.w >= b.x + b.w && f.y + f.h >= b.y + b.h);
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent).push(n);
    }
    // Paketler arası bağlantılar otomatik uçlarını yeni konumlardan bulur.
    for (const e of tab.edges) {
      delete e.points; delete e.mid; delete e.fromSide; delete e.toSide;
    }
    const contents = new Map();
    for (const frame of [...frames, undefined]) {
      const children = groups.get(frame);
      if (!children) continue;
      const ids = new Set(children.map(n => n.id));
      const edges = tab.edges.filter(e => ids.has(e.from) && ids.has(e.to));
      arrange(children, edges, ratio, gap);
      if (!frame) break;
      const box = Geo.unionBounds(children.map(Geo.bounds));
      contents.set(frame, { box, edges });
      frame.w = Math.max(box.w + 80, U.measure(frame.text, U.font(13, { bold: true })) + 40);
      frame.h = box.h + 104;
    }
    for (const frame of frames.reverse()) {
      if (!contents.has(frame)) continue;
      const { box, edges } = contents.get(frame);
      const dx = frame.x + (frame.w - box.w) / 2 - box.x, dy = frame.y + 64 - box.y;
      for (const child of groups.get(frame)) { child.x += dx; child.y += dy; }
      for (const edge of edges) {
        for (const point of edge.points || (edge.mid ? [edge.mid] : [])) { point.x += dx; point.y += dy; }
      }
    }
  }

  function project(source, opts, selection) {
    const tab = U.clone(source);
    tab.nodes = tab.nodes.filter(n => (!selection || selection.has(n.id)) && (opts.notes || n.type !== 'note'));
    const ids = new Set(tab.nodes.map(n => n.id));
    tab.edges = tab.edges.filter(e => ids.has(e.from) && ids.has(e.to));
    for (const n of tab.nodes) {
      if (n.type !== 'class') continue;
      const before = Geo.nodeSize(n);
      if (!opts.fields) n.attributes = '';
      if (!opts.methods) n.methods = '';
      n.showMembers = n.showMembers !== false && !!(n.attributes || n.methods);
      // Geniş kartları daraltırken başlıktaki tür simgesine yer bırak.
      if (opts.compact) {
        const title = U.measure(n.name || ' ', Geo.CL.nameFont(n.abstract));
        const label = U.measure(App.UML.stereoLabel(n), U.font(11));
        const width = Math.max(title, label) + 2 * Geo.CL.padX + (n.stereotype ? 37 : 31);
        n.w = Math.min(before.w, Math.ceil(width * Geo.fontScale(n)));
      }
      const after = Geo.nodeSize(n);
      n.x += (before.w - after.w) / 2;
      n.y += (before.h - after.h) / 2;
    }
    if (opts.reflow !== false && (opts.orientation === 'portrait' || opts.orientation === 'landscape')) {
      fitPage(tab, opts);
    } else if (opts.compact) {
      tighten(tab, 'x', 'w', 52);
      tighten(tab, 'y', 'h', 52);
    }
    return tab;
  }

  function paperSize(format, orientation, box) {
    const [short, long] = format === 'A3' ? [297, 420] : [210, 297];
    const landscape = orientation === 'auto' ? box.width >= box.height : orientation === 'landscape';
    return landscape ? [long, short] : [short, long];
  }

  function open() {
    const { UI, IO } = App;
    if (App.Editor.editing) App.Editor.commitInline();
    const source = Store.tab;
    if (!source.nodes.length) return UI.toast($t('Boş diyagram'), 'warn');
    const selected = new Set(Store.sel.nodes);
    const hasClasses = source.nodes.some(n => n.type === 'class');
    const opts = { fields: false, methods: false, notes: true, compact: hasClasses, reflow: true,
      selection: false, transparent: false, paper: 'A4', orientation: 'auto', theme: 'light' };
    const returnTo = document.activeElement;
    const sheet = h('div', { class: 'pres-sheet' });
    const stage = h('div', { class: 'pres-stage' }, sheet);
    const info = h('span', { class: 'pres-info', role: 'status' });
    const warning = h('div', { class: 'pres-warning', role: 'status', hidden: true });
    const pageStyle = h('style');
    const page = h('div', { class: 'pres-preview' }, stage,
      h('div', { class: 'pres-caption' }, h('b', null, source.name), info));
    let busy = false, statusTimer, pageInfo;
    const downloads = h('div', { class: 'pres-downloads', role: 'group', 'aria-label': $t('Dışa Aktar') });
    for (const [format, label, title] of [
      ['svg', $t('SVG indir'), $t('Düzenlenebilir vektör görsel')],
      ['png', $t('PNG indir'), $t('Yüksek çözünürlüklü görsel (300 ppi)')],
      ['pdf', $t('PDF indir'), $t('Tek sayfalık vektörel PDF')],
    ]) {
      downloads.append(h('button', {
        class: 'btn' + (format === 'pdf' ? ' primary' : ''), title, onclick: () => save(format),
      }, UI.iconEl('download', 16), label));
    }
    function toggleDownloads() {
      for (const button of downloads.children) button.disabled = busy || !sheet.firstElementChild;
    }
    async function save(format) {
      const svg = sheet.firstElementChild;
      if (busy || !svg) return;
      busy = true;
      toggleDownloads();
      downloads.setAttribute('aria-busy', 'true');
      const fmt = format.toUpperCase();
      clearTimeout(statusTimer);
      info.textContent = $t('{fmt} hazırlanıyor…', { fmt });
      try {
        const [width, height] = paperSize(opts.paper, opts.orientation, svg.getBBox());
        await App.PageExport.save(format, svg, width, height, opts.transparent ? null : sheet.style.backgroundColor);
        if (svg === sheet.firstElementChild) {
          info.textContent = $t('{fmt} indirmesi başladı.', { fmt });
          statusTimer = setTimeout(() => { info.textContent = pageInfo; }, 2200);
        }
      } catch (error) {
        info.textContent = pageInfo;
        console.error(error);
        UI.toast($t('{fmt} oluşturulamadı. Başka bir biçim veya Yazdır / PDF seçeneğini deneyin.', { fmt }), 'error');
      } finally {
        busy = false;
        downloads.removeAttribute('aria-busy');
        toggleDownloads();
      }
    }
    const print = h('button', { class: 'btn', onclick: () => window.print() },
      UI.iconEl('printer', 17), $t('Yazdır / PDF'));
    const play = h('button', { class: 'btn', onclick: present }, UI.iconEl('present', 17), $t('Tam ekranda sun'));
    const leave = h('button', { class: 'btn pres-leave', onclick: exit, title: $t('Sunumdan çık') },
      UI.iconEl('x', 16), $t('Sunumdan çık'));
    const zoomButton = (glyph, title, factor) => h('button', { class: 'icon-btn', title, onclick: () => zoom(factor) }, UI.iconEl(glyph, 18));
    const tools = h('div', { class: 'pres-tools' },
      zoomButton('zoomOut', $t('Uzaklaştır'), .8), zoomButton('fit', $t('Ekrana sığdır'), 0),
      zoomButton('zoomIn', $t('Yakınlaştır'), 1.25), leave);
    stage.append(tools);

    function check(key, label) {
      const input = h('input', { type: 'checkbox', checked: opts[key], name: key });
      input.onchange = () => { opts[key] = input.checked; update(); };
      return h('label', { class: 'p-check' }, input, label);
    }
    function choices(key, title, items) {
      const group = h('div', { class: 'seg', role: 'group', 'aria-label': title });
      for (const [value, label] of items) {
        const active = value === opts[key];
        const b = h('button', { class: 'seg-btn' + (active ? ' active' : ''), 'aria-pressed': String(active) }, label);
        b.onclick = () => {
          opts[key] = value;
          for (const option of group.children) {
            option.classList.toggle('active', option === b);
            option.setAttribute('aria-pressed', String(option === b));
          }
          update();
        };
        group.append(b);
      }
      return h('div', { class: 'p-field' }, h('span', { class: 'p-label' }, title), group);
    }
    const reflow = check('reflow', $t('Yerleşimi sayfaya uyarla'));
    const exportHint = h('div', { class: 'p-hint' });
    const controls = h('div', { class: 'pres-controls' },
      h('div', { class: 'p-title' }, $t('Diyagram')),
      selected.size ? choices('selection', $t('Kapsam'), [[false, $t('Tüm sekme')], [true, $t('Seçim')]]) : null,
      hasClasses ? check('fields', $t('Değişkenleri göster')) : null,
      hasClasses ? check('methods', $t('Metotları göster')) : null,
      source.nodes.some(n => n.type === 'note') ? check('notes', $t('Notları göster')) : null,
      check('compact', $t('Boşlukları azalt')),
      h('div', { class: 'p-title pres-rule' }, $t('Sayfa')),
      choices('paper', $t('Kâğıt boyutu'), [['A4', 'A4'], ['A3', 'A3']]),
      choices('orientation', $t('Sayfa yönü'), [['auto', $t('Otomatik')], ['landscape', $t('Yatay')], ['portrait', $t('Dikey')]]),
      reflow,
      choices('theme', $t('Tema'), [['light', $t('Açık')], ['dark', $t('Koyu')]]),
      check('transparent', $t('Saydam arka plan')),
      warning, exportHint);
    const view = UI.modal({
      title: $t('Sunum ve PDF'), className: 'pres-modal', noFocus: true,
      body: h('div', { class: 'pres-layout' }, page, controls, pageStyle,
        h('div', { class: 'pres-footer' }, h('span', { class: 'p-hint' }, $t('Bu ayarlar belgenizi değiştirmez.')), play, print, downloads)),
      onClose() {
        clearTimeout(statusTimer);
        resize.disconnect();
        document.removeEventListener('fullscreenchange', fullscreenChanged);
        window.removeEventListener('keydown', keys, true);
        document.body.classList.remove('pres-open');
        returnTo?.focus({ preventScroll: true });
      },
    });
    document.body.classList.add('pres-open');
    view.overlay.classList.add('pres-overlay');
    let aspect = 1;
    function fit() {
      sheet.style.width = Math.min(stage.clientWidth, stage.clientHeight * aspect) + 'px';
    }
    const resize = new ResizeObserver(fit);
    resize.observe(stage);

    function update() {
      clearTimeout(statusTimer);
      reflow.hidden = opts.orientation === 'auto';
      const tab = project(source, opts, opts.selection ? selected : null);
      const output = IO.buildSVG({ tab, theme: opts.theme, transparent: true });
      print.disabled = play.disabled = !output;
      sheet.innerHTML = output ? output.svg : '';
      toggleDownloads();
      exportHint.textContent = opts.transparent
        ? $t('Dama deseni dosyaya eklenmez. PDF okuyucuları saydam alanları beyaz gösterebilir.')
        : $t('PDF ve SVG vektöreldir. PNG yüksek çözünürlüklü bir görseldir.');
      sheet.classList.toggle('checker', opts.transparent);
      sheet.classList.toggle('checker-dark', opts.transparent && opts.theme === 'dark');
      sheet.style.backgroundColor = opts.transparent ? 'transparent' : opts.theme === 'dark' ? App.Theme.themes.dark.canvas : '#fff';
      const svg = sheet.firstElementChild;
      // SVG sınırları kenar etiketlerini, eğrileri ve gölgeleri de kapsar.
      const box = svg ? svg.getBBox() : { width: 1, height: 1 };
      const [w, ht] = paperSize(opts.paper, opts.orientation, box);
      aspect = w / ht;
      sheet.style.aspectRatio = w + ' / ' + ht;
      pageStyle.textContent = '@page { size: ' + w + 'mm ' + ht + 'mm; margin: 0; }';
      fit();
      warning.hidden = true;
      if (!svg) {
        info.textContent = pageInfo = $t('Boş diyagram');
        return;
      }
      // Her kenarda yaklaşık 8 mm boşluk, en boy oranı sabit.
      const scale = Math.min((w - 16) / box.width, (ht - 16) / box.height);
      const pad = 8 / scale;
      // Baskıdaki yaklaşık üye / sınıf adı yüksekliğini punto olarak denetle.
      const small = tab.nodes.some(n => n.type === 'class' &&
        (n.showMembers ? 12 : 14) * Geo.fontScale(n) * scale * 72 / 25.4 < 8);
      if (small) {
        warning.hidden = false;
        warning.textContent = opts.paper === 'A4'
          ? $t('Yazılar küçük kalabilir. A3 seçin veya birkaç sınıfı seçerek yazdırın.')
          : $t('Yazılar küçük kalabilir. Birkaç sınıfı seçerek yazdırın.');
      }
      svg.setAttribute('viewBox', [box.x - pad, box.y - pad, box.width + 2 * pad, box.height + 2 * pad].join(' '));
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', source.name);
      info.textContent = pageInfo = opts.paper + ' · ' + (w > ht ? $t('Yatay') : $t('Dikey')) + ' · ' + $t('1 sayfa');
    }

    // Yakınlaştırma yalnız ekrandaki SVG'ye uygulanır, baskı her zaman tüm sayfadır.
    let magnification = 1, dx = 0, dy = 0, drag = null;
    function zoom(factor, x = 0, y = 0) {
      const next = U.clamp(magnification * factor, 1, 8);
      const limitX = stage.clientWidth * (next - 1) / 2;
      const limitY = stage.clientHeight * (next - 1) / 2;
      dx = U.clamp(x + (dx - x) * next / magnification, -limitX, limitX);
      dy = U.clamp(y + (dy - y) * next / magnification, -limitY, limitY);
      magnification = next;
      sheet.style.setProperty('--view', 'translate(' + dx + 'px,' + dy + 'px) scale(' + next + ')');
      sheet.classList.toggle('zoomed', next > 1);
    }
    sheet.addEventListener('wheel', e => {
      if (!stage.classList.contains('is-presenting') || e.ctrlKey) return;
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2);
    }, { passive: false });
    sheet.onpointerdown = e => {
      if (magnification === 1 || !e.isPrimary) return;
      sheet.setPointerCapture(e.pointerId);
      drag = { x: e.clientX - dx, y: e.clientY - dy };
    };
    sheet.onpointermove = e => {
      if (!drag || !e.isPrimary) return;
      dx = e.clientX - drag.x;
      dy = e.clientY - drag.y;
      zoom(1);
    };
    sheet.onlostpointercapture = () => { drag = null; };

    function present() {
      stage.classList.add('is-presenting');
      leave.focus();
      // Tam ekran izni yoksa aynı görünüm tarayıcı penceresini kaplar.
      if (document.fullscreenEnabled) stage.requestFullscreen().catch(() => {});
    }
    function exit() {
      if (document.fullscreenElement === stage) document.exitFullscreen();
      zoom(0);
      stage.classList.remove('is-presenting');
      play.focus();
    }
    function fullscreenChanged() {
      if (!document.fullscreenElement && stage.classList.contains('is-presenting')) exit();
    }
    function keys(e) {
      const presenting = stage.classList.contains('is-presenting');
      if (print.disabled && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') e.preventDefault();
      if (presenting && !e.ctrlKey && !e.metaKey && ['+', '=', '-', '0'].includes(e.key)) {
        e.preventDefault();
        zoom(e.key === '0' ? 0 : e.key === '-' ? .8 : 1.25);
      } else if (presenting && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        exit();
      } else if (e.key === 'Tab') {
        const focusable = [...view.box.querySelectorAll('button:enabled, input:enabled')].filter(el => el.offsetWidth);
        const first = presenting ? tools.firstElementChild : focusable[0], last = presenting ? leave : focusable[focusable.length - 1];
        if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    }
    window.addEventListener('keydown', keys, true);
    document.addEventListener('fullscreenchange', fullscreenChanged);
    update();
    play.focus({ preventScroll: true });
  }

  App.Presentation = { open, project, paperSize };
})(typeof window !== 'undefined' ? window : globalThis);
