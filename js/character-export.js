'use strict';
/* Sahneye düğüm eklemeden karakter kaydından bağımsız bir kart üretir. */
(function (global) {
  const App = global.App;
  const { U, Store, Model, Dialogue: D, $t } = App;
  const h = U.h;

  function cardNode(c) {
    const role = c.role ? App.Md.strip(c.role, true) : '@' + c.id;
    const width = Math.max(420, 84 + Math.ceil(Math.max(
      U.measure(c.name, U.font(15, { bold: true })),
      U.measure(role, U.font(12)), U.measure(role, U.font(12, { italic: true })))));
    return Model.createNode('dlgCard', 0, 0, { charId: c.id, w: width, wrapKeys: true });
  }

  // Yalnızca istenen kayıtları taşı. Oyundaki replikler ve değişkenler bu dosyaya girmez.
  function cardDocument(characters) {
    const doc = Model.newDoc(characters.length === 1 ? characters[0].name : $t('Karakterler'));
    const tab = doc.tabs[0];
    tab.kind = 'dialogue';
    tab.name = $t('Karakterler');
    doc.dialogue = { characters: characters.map(D.cleanCharacter), variables: [] };
    const columns = Math.ceil(Math.sqrt(characters.length));
    let x = 0, y = 0, height = 0;
    characters.forEach((c, i) => {
      if (i && i % columns === 0) { y += height + 36; x = height = 0; }
      const node = cardNode(c);
      node.x = x;
      node.y = y;
      tab.nodes.push(node);
      height = Math.max(height, App.Geo.nodeSize(node).h);
      x += node.w + 36;
    });
    return doc;
  }

  function picture(c, opts) {
    const card = Object.assign(cardNode(c), { showDesc: opts.desc, showProps: opts.props });
    return App.IO.buildSVG({
      tab: { nodes: [card], edges: [] }, padding: opts.transparent ? 2 : 18,
      theme: opts.theme, transparent: opts.transparent,
    });
  }

  async function imageFile(c, opts) {
    const out = picture(c, opts);
    if (opts.format === 'png') return App.IO.pngBlob(out, 3);
    if (opts.format === 'svg') return new Blob([out.svg], { type: 'image/svg+xml' });
    return App.PageExport.cardPDF(out, c.name);
  }

  function fileName(c, format, index) {
    const prefix = index == null ? '' : String(index + 1).padStart(3, '0') + '-';
    const name = U.safeFileName(c.name, 'card').replace(/[\x00-\x1f]/g, '_').slice(0, 90);
    return prefix + name + '-' + D.slug(c.id, 'card').slice(0, 45) + '.' + format;
  }

  function open(id, node) {
    const { UI } = App;
    const list = D.reg(Store.doc).characters;
    if (!list.length) return UI.toast($t('Henüz karakter yok.'), 'warn');
    if (!id) {
      id = App.CharactersUI.selectedId;
      if (!id && Store.sel.nodes.size === 1) {
        node = Store.tab.nodes.find(n => n.type === 'dlgCard' && Store.sel.nodes.has(n.id));
        id = node?.charId;
      }
    }
    const opts = { format: 'png', theme: App.Theme.name, transparent: true, all: false,
      desc: node?.showDesc !== false, props: node?.showProps !== false };
    const picker = h('select', { class: 'input' }, list.map(c => h('option', { value: c.id }, c.name + ' · @' + c.id)));
    picker.value = list.some(c => c.id === id) ? id : list[0].id;
    picker.onchange = update;
    const selected = () => list[picker.selectedIndex];
    const field = (label, control) => h('label', { class: 'p-field' }, h('span', { class: 'p-label' }, label), control);
    function choices(key, title, items) {
      const group = h('div', { class: 'seg', role: 'group', 'aria-label': title });
      for (const [v, label] of items) {
        const active = opts[key] === v;
        const button = h('button', { class: 'seg-btn' + (active ? ' active' : ''), 'aria-pressed': String(active) }, label);
        button.onclick = () => {
          opts[key] = v;
          for (const el of group.children) {
            el.classList.toggle('active', el === button);
            el.setAttribute('aria-pressed', String(el === button));
          }
          update();
        };
        group.append(button);
      }
      return h('div', { class: 'p-field' }, h('span', { class: 'p-label' }, title), group);
    }
    function check(key, label) {
      const input = h('input', { type: 'checkbox', checked: opts[key] });
      input.onchange = () => { opts[key] = input.checked; update(); };
      return h('label', { class: 'p-check' }, input, label);
    }
    const preview = h('div', { class: 'export-preview', role: 'img' });
    const info = h('div', { class: 'p-hint', role: 'status' });
    const visual = h('div', { class: 'card-visual' },
      choices('theme', $t('Tema'), [['dark', $t('Koyu')], ['light', $t('Açık')]]),
      check('transparent', $t('Saydam arka plan')), check('desc', $t('Açıklamayı göster')), check('props', $t('Özellikleri göster')));
    const characterField = field($t('Karakter'), picker);
    const panel = h('div', { class: 'export-opts' },
      list.length > 1 ? choices('all', $t('Kapsam'), [[false, $t('Tek kart')], [true, $t('Tüm kartlar ({n})', { n: list.length })]]) : null,
      characterField,
      choices('format', $t('Biçim'), ['png', 'svg', 'pdf', 'json'].map(f => [f, f.toUpperCase()])),
      visual, info);
    const previous = document.activeElement;
    const view = UI.modal({
      title: $t('Karakter kartlarını dışa aktar'), className: 'card-export', wide: true,
      body: h('div', { class: 'export-grid' }, preview, panel),
      buttons: [{ spacer: true }, { label: $t('Vazgeç') },
        { label: $t('Dışa Aktar'), primary: true, icon: 'download', action: () => { save(); return false; } }],
      onClose: () => previous?.focus({ preventScroll: true }),
    });
    const download = view.box.querySelector('.modal-foot .primary');
    view.box.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const items = [...view.box.querySelectorAll('button:enabled, select:enabled, input:enabled')].filter(el => el.offsetWidth);
      if (e.shiftKey && e.target === items[0]) { e.preventDefault(); items.at(-1).focus(); }
      if (!e.shiftKey && e.target === items.at(-1)) { e.preventDefault(); items[0].focus(); }
    });
    function update() {
      const json = opts.format === 'json';
      characterField.firstChild.textContent = opts.all ? $t('Önizlenen kart') : $t('Karakter');
      visual.hidden = json;
      const c = selected();
      const img = picture(c, json ? { ...opts, props: true, desc: true, transparent: true } : opts);
      preview.innerHTML = img.svg;
      preview.classList.toggle('checker', json || opts.transparent);
      preview.setAttribute('aria-label', c.name);
      const ext = json ? 'uml.json' : opts.all ? 'zip' : opts.format;
      download.lastChild.textContent = $t('İndir ({ext})', { ext: '.' + ext });
      info.textContent = json ? $t('Portre ve tüm kart bilgileriyle yeniden açılabilir. Diyaloglar dahil edilmez.')
        : opts.all ? $t('Her kart ZIP içinde ayrı bir {fmt} dosyasıdır.', { fmt: opts.format.toUpperCase() })
        : opts.format === 'png' ? img.w * 3 + ' × ' + img.h * 3 + ' px' : $t('Kart boyutunda vektör dosyası.');
    }
    async function save() {
      if (download.disabled) return;
      const cards = opts.all ? list : [selected()];
      const format = opts.format;
      const base = U.safeFileName(Store.doc.name).slice(0, 90) + '-cards';
      const name = opts.all ? base + (format === 'json' ? '.uml.json' : '.zip')
        : fileName(cards[0], format === 'json' ? 'uml.json' : format);
      download.disabled = true;
      view.box.querySelector('.modal-foot .btn').focus();
      panel.querySelectorAll('select, button, input').forEach(el => { el.disabled = true; });
      try {
        let file;
        if (format === 'json') {
          file = new Blob([JSON.stringify(cardDocument(cards), null, 2)], { type: 'application/json' });
        } else if (!opts.all) {
          info.textContent = $t('{fmt} hazırlanıyor…', { fmt: format.toUpperCase() });
          file = await imageFile(cards[0], opts);
        } else {
          const entries = [];
          for (const [i, c] of cards.entries()) {
            info.textContent = $t('Kart hazırlanıyor ({i}/{n})', { i: i + 1, n: cards.length });
            await new Promise(resolve => setTimeout(resolve, 0));
            if (!view.overlay.isConnected) return;
            const blob = await imageFile(c, opts);
            entries.push({ name: fileName(c, format, i), data: new Uint8Array(await blob.arrayBuffer()) });
          }
          file = new Blob([App.Zip.build(entries)], { type: 'application/zip' });
        }
        if (!view.overlay.isConnected) return;
        U.download(name, file);
        view.close();
        UI.toast($t('İndirildi: {name}', { name }), 'ok');
      } catch (error) {
        console.error(error);
        download.disabled = false;
        panel.querySelectorAll('select, button, input').forEach(el => { el.disabled = false; });
        info.textContent = $t('Kart dışa aktarılamadı. Başka bir biçim deneyin.');
      }
    }
    update();
  }

  App.CharacterExport = { open, cardDocument, picture, fileName };
})(typeof window !== 'undefined' ? window : globalThis);
