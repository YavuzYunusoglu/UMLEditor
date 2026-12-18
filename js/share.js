'use strict';
/* Anlık, salt okunur belge paylaşımı. Veriler bağlantının parçasıdır; sunucuya gönderilmez. */
(function (global) {
  const App = (global.App = global.App || {});
  const MAX_LINK_CHARS = 100_000;
  const MAX_DOC_BYTES = 5 * 1024 * 1024;
  const PREFIX = '#share=';
  let readOnly = false;

  function toBase64Url(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function fromBase64Url(value) {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error(App.$t('Paylaşım bağlantısı geçersiz.'));
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function compress(text) {
    if (!global.CompressionStream) throw new Error(App.$t('Bu tarayıcı paylaşım bağlantısı oluşturmayı desteklemiyor.'));
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function decompress(bytes) {
    if (!global.DecompressionStream) throw new Error(App.$t('Bu tarayıcı paylaşım bağlantısını açmayı desteklemiyor.'));
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const parts = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_DOC_BYTES) throw new Error(App.$t('Paylaşılan belge çok büyük.'));
        parts.push(value);
      }
    } finally { reader.releaseLock(); }
    const joined = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { joined.set(part, offset); offset += part.length; }
    return new TextDecoder().decode(joined);
  }

  async function createLink() {
    if (!/^https?:$/.test(global.location.protocol) || /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(global.location.hostname)) {
      throw new Error(App.$t('Paylaşım bağlantısı için yayımlanmış site adresini açın.'));
    }
    const json = JSON.stringify(App.Store.doc);
    if (new TextEncoder().encode(json).length > MAX_DOC_BYTES) throw new Error(App.$t('Belge paylaşım bağlantısı için çok büyük.'));
    const payload = toBase64Url(await compress(json));
    const url = new URL(global.location.href);
    url.search = '';
    url.hash = PREFIX + payload;
    const link = url.href;
    if (link.length > MAX_LINK_CHARS) throw new Error(App.$t('Paylaşım bağlantısı çok uzun. Büyük görselleri kaldırıp yeniden deneyin.'));
    return link;
  }

  async function readLink() {
    if (!global.location.hash.startsWith(PREFIX)) return { shared: false, doc: null };
    const payload = global.location.hash.slice(PREFIX.length);
    if (!payload || payload.length > MAX_LINK_CHARS) throw new Error(App.$t('Paylaşım bağlantısı geçersiz veya çok uzun.'));
    const json = await decompress(fromBase64Url(payload));
    const doc = JSON.parse(json);
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.tabs) || doc.tabs.length > 500) throw new Error(App.$t('Paylaşılan belge okunamadı.'));
    readOnly = true;
    return { shared: true, doc };
  }

  function setReadOnly(value) {
    readOnly = !!value;
    if (!readOnly) return;
    document.body.classList.add('share-view');
    const name = document.getElementById('docName');
    if (name) name.readOnly = true;
    let badge = document.getElementById('shareBadge');
    if (!badge) {
      badge = document.createElement('span');
      badge.id = 'shareBadge';
      badge.className = 'share-badge';
      badge.dataset.i18n = '';
      badge.textContent = App.$t('Salt okunur görünüm');
      document.querySelector('.topbar').appendChild(badge);
    }
    App.I18n.applyDom(document);
  }

  async function share() {
    try {
      const link = await createLink();
      try {
        await navigator.clipboard.writeText(link);
        App.UI.toast(App.$t('Bağlantı kopyalandı. Linke sahip olan herkes belgeyi görüntüleyebilir.'), 'ok');
      } catch (_) {
        const input = document.createElement('textarea');
        input.className = 'input share-link-input';
        input.readOnly = true;
        input.value = link;
        const body = document.createElement('div');
        const note = document.createElement('p');
        note.className = 'modal-text';
        note.textContent = App.$t('Bağlantıya sahip olan herkes bu belgenin bir kopyasını görüntüleyebilir.');
        body.append(note, input);
        App.UI.modal({ title: App.$t('Salt okunur paylaşım bağlantısı'), body, buttons: [{ spacer: true }, { label: App.$t('Kapat') }], noFocus: true });
        input.focus(); input.select();
      }
    } catch (e) { App.UI.toast(e.message || App.$t('Paylaşım bağlantısı oluşturulamadı.'), 'error'); }
  }

  App.Share = { createLink, readLink, setReadOnly, share, get readOnly() { return readOnly; } };
})(typeof window !== 'undefined' ? window : globalThis);
