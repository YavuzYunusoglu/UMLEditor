'use strict';
/* Salt okunur kısa bağlantılar: tarayıcıda sıkıştırıp şifrele, Worker KV'den kodla al. */
(function (global) {
  const App = (global.App = global.App || {});
  const MAX_LINK_CHARS = 100_000;
  const MAX_DOC_BYTES = 5 * 1024 * 1024;
  const PREFIX = '#share=';
  const SHORT_PREFIX = '#short=';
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

  async function decompressBytes(bytes) {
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
    if (global.location.hash.startsWith(SHORT_PREFIX)) {
      const endpoint = ((global.UMLSTUDIO_CONFIG && global.UMLSTUDIO_CONFIG.shareApiUrl) || '').trim().replace(/\/$/, '');
      if (!endpoint) throw new Error(App.$t('Kısa bağlantı servisi henüz yapılandırılmadı.'));
      if (!/^https:$/.test(global.location.protocol) || /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(global.location.hostname)) {
        throw new Error(App.$t('Kısa bağlantı için yayımlanmış site adresini açın.'));
      }
      const match = global.location.hash.slice(SHORT_PREFIX.length).match(/^([a-z0-9-]{1,48})-([A-Za-z0-9_-]{12})\.([A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})(?:\.([A-Za-z0-9_-]{16}))?$/);
      if (!match) throw new Error(App.$t('Paylaşım bağlantısı geçersiz.'));
      const [, slug, id, keyText, legacyIvText] = match;
      const response = await fetch(endpoint + '/api/resolve/' + id);
      if (!response.ok) throw new Error(response.status === 404 ? App.$t('Bu kısa bağlantı bulunamadı veya süresi doldu.') : App.$t('Paylaşılan belge alınamadı.'));
      const result = await response.json();
      if (typeof result.payload !== 'string' || result.payload.length > 8 * 1024 * 1024) throw new Error(App.$t('Paylaşılan belge okunamadı.'));
      let encrypted = fromBase64Url(result.payload);
      let iv;
      if (legacyIvText) {
        iv = fromBase64Url(legacyIvText);
      } else {
        if (keyText.length !== 22 || encrypted.length < 29) throw new Error(App.$t('Paylaşılan belge okunamadı.'));
        iv = encrypted.slice(0, 12);
        encrypted = encrypted.slice(12);
      }
      const key = await crypto.subtle.importKey('raw', fromBase64Url(keyText), { name: 'AES-GCM' }, false, ['decrypt']);
      let compressed;
      try { compressed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, encrypted); }
      catch (_) { throw new Error(App.$t('Paylaşılan belge açılamadı; bağlantı eksik veya değiştirilmiş olabilir.')); }
      const json = await decompressBytes(new Uint8Array(compressed));
      const doc = JSON.parse(json);
      if (!doc || typeof doc !== 'object' || !Array.isArray(doc.tabs) || doc.tabs.length > 500) throw new Error(App.$t('Paylaşılan belge okunamadı.'));
      readOnly = true;
      return { shared: true, doc, slug };
    }
    if (!global.location.hash.startsWith(PREFIX)) return { shared: false, doc: null };
    const payload = global.location.hash.slice(PREFIX.length);
    if (!payload || payload.length > MAX_LINK_CHARS) throw new Error(App.$t('Paylaşım bağlantısı geçersiz veya çok uzun.'));
    const json = await decompressBytes(fromBase64Url(payload));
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

  async function copyLink(link, message) {
    try {
      await navigator.clipboard.writeText(link);
      App.UI.toast(message, 'ok');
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
  }

  async function share() {
    try {
      const endpoint = ((global.UMLSTUDIO_CONFIG && global.UMLSTUDIO_CONFIG.shareApiUrl) || '').trim().replace(/\/$/, '');
      if (!endpoint) {
        const longLink = await createLink();
        await copyLink(longLink, App.$t('Kısa servis kurulana kadar uzun bağlantı kopyalandı.'));
        return;
      }
      if (!/^https:$/.test(global.location.protocol) || /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(global.location.hostname)) {
        throw new Error(App.$t('Kısa bağlantı için yayımlanmış site adresini açın.'));
      }
      const json = JSON.stringify(App.Store.doc);
      const encoded = new TextEncoder().encode(json);
      if (encoded.length > MAX_DOC_BYTES) throw new Error(App.$t('Belge paylaşım bağlantısı için çok büyük.'));
      const compressed = await compress(json);
      const keyBytes = crypto.getRandomValues(new Uint8Array(16));
      const ivBytes = crypto.getRandomValues(new Uint8Array(12));
      const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
      const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivBytes }, key, compressed);
      const stored = new Uint8Array(ivBytes.length + cipher.byteLength);
      stored.set(ivBytes);
      stored.set(new Uint8Array(cipher), ivBytes.length);
      const name = App.U.safeFileName(App.Store.doc.name || 'diagram', 'diagram')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'diagram';
      const response = await fetch(endpoint + '/api/shorten', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload: toBase64Url(stored) }),
      });
      if (!response.ok) {
        let message = App.$t('Kısa bağlantı oluşturulamadı.');
        try { const err = await response.json(); if (err.error === 'origin') message = App.$t('Kısa bağlantı servisi bu site adresini kabul etmiyor.'); } catch (_) { /* genel hata */ }
        throw new Error(message);
      }
      const result = await response.json();
      if (!/^[A-Za-z0-9_-]{12}$/.test(result.id || '')) throw new Error(App.$t('Kısa bağlantı servisi geçersiz yanıt verdi.'));
      const linkUrl = new URL(global.location.href);
      linkUrl.search = '';
      linkUrl.hash = SHORT_PREFIX + name + '-' + result.id + '.' + toBase64Url(keyBytes);
      await copyLink(linkUrl.href, App.$t('Kısa paylaşım bağlantısı kopyalandı. Linke sahip olan herkes görüntüleyebilir.'));
    } catch (e) { App.UI.toast(e.message || App.$t('Paylaşım bağlantısı oluşturulamadı.'), 'error'); }
  }

  App.Share = { createLink, readLink, setReadOnly, share, get readOnly() { return readOnly; } };
})(typeof window !== 'undefined' ? window : globalThis);
