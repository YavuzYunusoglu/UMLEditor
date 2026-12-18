'use strict';
/* Salt okunur kısa bağlantılar: tarayıcıda sıkıştırıp şifrele, Worker KV'den kodla al. */
(function (global) {
  const App = (global.App = global.App || {});
  const MAX_LINK_CHARS = 100_000;
  const MAX_DOC_BYTES = 5 * 1024 * 1024;
  const PREFIX = '#share=';
  const SHORT_PREFIX = '#s/';
  const LEGACY_SHORT_PREFIX = '#short=';
  let readOnly = false;
  let sharing = false;

  function isShareLink(hash) {
    return hash.startsWith(SHORT_PREFIX) || hash.startsWith(LEGACY_SHORT_PREFIX) || hash.startsWith(PREFIX);
  }

  function serviceUrl() {
    return (global.UMLSTUDIO_CONFIG?.shareApiUrl || '').trim().replace(/\/$/, '');
  }

  async function requestJson(url, options) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal, referrerPolicy: 'origin' });
      if (!res.ok) {
        if (res.status === 429 && options) {
          const seconds = Number(res.headers.get('Retry-After')) || 60;
          if (seconds <= 60) {
            throw new Error(App.$t('Bu ağdan çok sık bağlantı oluşturuldu. {n} saniye sonra tekrar deneyin.', { n: seconds }));
          }
          const reset = new Date(Date.now() + seconds * 1000);
          const time = reset.toLocaleString(App.I18n.locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
          throw new Error(App.$t('Bu ağın günlük paylaşım sınırına ulaşıldı. {time} itibarıyla tekrar deneyin.', { time }));
        }
        if (res.status === 404 && !options) throw new Error(App.$t('Bu kısa bağlantı bulunamadı veya süresi doldu.'));
        if (res.status === 403) throw new Error(App.$t('Kısa bağlantı servisi bu site adresini kabul etmiyor.'));
        throw new Error(options ? App.$t('Kısa bağlantı oluşturulamadı.') : App.$t('Paylaşılan belge alınamadı.'));
      }
      return await res.json();
    } catch (e) {
      if (e.name === 'AbortError' || e instanceof TypeError) throw new Error(App.$t('Paylaşım servisine ulaşılamadı. İnternet bağlantınızı kontrol edip yeniden deneyin.'));
      throw e;
    } finally { clearTimeout(timeout); }
  }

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
    const endpoint = serviceUrl();
    if (!/^https?:$/.test(global.location.protocol) || /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(global.location.hostname)) {
      throw new Error(App.$t('Paylaşım bağlantısı için yayımlanmış site adresini açın.'));
    }
    if (endpoint && global.location.protocol !== 'https:') throw new Error(App.$t('Kısa bağlantı için yayımlanmış site adresini açın.'));
    const doc = App.Store.doc;
    if (doc.tabs.length > 500) throw new Error(App.$t('Belge paylaşım bağlantısı için çok büyük.'));
    const json = JSON.stringify(doc);
    const name = App.Dialogue.slug(doc.name, 'diagram').replace(/_/g, '-').slice(0, 32).replace(/-$/, '');
    if (new TextEncoder().encode(json).length > MAX_DOC_BYTES) throw new Error(App.$t('Belge paylaşım bağlantısı için çok büyük.'));
    const compressed = await compress(json);
    const url = new URL(global.location.href);
    url.search = '';
    url.pathname = url.pathname.replace(/\/index\.html$/, '/');
    if (!endpoint) {
      url.hash = PREFIX + toBase64Url(compressed);
      if (url.href.length > MAX_LINK_CHARS) throw new Error(App.$t('Paylaşım bağlantısı çok uzun. Büyük görselleri kaldırıp yeniden deneyin.'));
      return url.href;
    }
    const keyBytes = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, compressed);
    const stored = new Uint8Array(iv.length + cipher.byteLength);
    stored.set(iv);
    stored.set(new Uint8Array(cipher), iv.length);
    const result = await requestJson(endpoint + '/api/shorten', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload: toBase64Url(stored) }),
    });
    if (!/^[A-Za-z0-9_-]{12}$/.test(result?.id || '')) throw new Error(App.$t('Kısa bağlantı servisi geçersiz yanıt verdi.'));
    // Tek kodun ilk 12 karakteri KV kimliği, kalan 22 karakteri yalnızca tarayıcıda kullanılan anahtar.
    url.hash = SHORT_PREFIX + name + '-' + result.id + toBase64Url(keyBytes);
    return url.href;
  }

  async function readLink() {
    const { hash } = global.location;
    if (!isShareLink(hash)) return { shared: false, doc: null };
    let compressed;
    if (hash.startsWith(PREFIX)) {
      const payload = hash.slice(PREFIX.length);
      if (!payload || payload.length > MAX_LINK_CHARS) throw new Error(App.$t('Paylaşım bağlantısı geçersiz veya çok uzun.'));
      compressed = fromBase64Url(payload);
    } else {
      const endpoint = serviceUrl();
      if (!endpoint) throw new Error(App.$t('Kısa bağlantı servisi henüz yapılandırılmadı.'));
      const match = hash.startsWith(SHORT_PREFIX)
        ? hash.slice(SHORT_PREFIX.length).match(/^[a-z0-9-]{1,32}-([A-Za-z0-9_-]{12})([A-Za-z0-9_-]{22})$/)
        : hash.slice(LEGACY_SHORT_PREFIX.length).match(/^[a-z0-9-]{1,48}-([A-Za-z0-9_-]{12})\.([A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})(?:\.([A-Za-z0-9_-]{16}))?$/);
      if (!match) throw new Error(App.$t('Paylaşım bağlantısı geçersiz.'));
      const [, id, keyText, legacyIvText] = match;
      const result = await requestJson(endpoint + '/api/resolve/' + id);
      if (typeof result?.payload !== 'string' || result.payload.length > 8 * 1024 * 1024) throw new Error(App.$t('Paylaşılan belge okunamadı.'));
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
      try { compressed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, encrypted)); }
      catch (_) { throw new Error(App.$t('Paylaşılan belge açılamadı; bağlantı eksik veya değiştirilmiş olabilir.')); }
    }
    let doc;
    try { doc = JSON.parse(await decompressBytes(compressed)); }
    catch (e) {
      if (e instanceof SyntaxError || e instanceof TypeError) throw new Error(App.$t('Paylaşılan belge okunamadı.'));
      throw e;
    }
    if (!Array.isArray(doc?.tabs) || !doc.tabs.length || doc.tabs.length > 500) throw new Error(App.$t('Paylaşılan belge okunamadı.'));
    // Her sekmeyi alıcının ekranına göre ortala.
    for (const tab of doc.tabs) delete tab.view;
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
      badge.textContent = App.$t('Salt okunur görünüm');
      document.querySelector('.topbar').appendChild(badge);
    }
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
      note.textContent = serviceUrl()
        ? App.$t('Bağlantıya sahip herkes belgenin tüm sekmelerini 1 yıl boyunca görüntüleyebilir.')
        : App.$t('Bağlantıya sahip olan herkes bu belgenin bir kopyasını görüntüleyebilir.');
      body.append(note, input);
      App.UI.modal({ title: App.$t('Salt okunur paylaşım bağlantısı'), body, buttons: [{ spacer: true }, { label: App.$t('Kapat') }], noFocus: true });
      input.focus(); input.select();
    }
  }

  async function share() {
    if (sharing || readOnly) return;
    sharing = true;
    const button = document.getElementById('btnShare');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      const link = await createLink();
      await copyLink(link, serviceUrl()
        ? App.$t('Kısa bağlantı kopyalandı. Bağlantıya sahip herkes tüm sekmeleri 1 yıl boyunca görüntüleyebilir.')
        : App.$t('Kısa servis kurulana kadar uzun bağlantı kopyalandı.'));
    } catch (e) {
      App.UI.toast(e.message || App.$t('Paylaşım bağlantısı oluşturulamadı.'), 'error');
    } finally {
      sharing = false;
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }

  App.Share = { createLink, isShareLink, readLink, setReadOnly, share, get readOnly() { return readOnly; } };
})(typeof window !== 'undefined' ? window : globalThis);
