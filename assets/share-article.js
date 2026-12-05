(() => {
  'use strict';
  const labels = {
    ja: ['共有する', 'リンクをコピー', 'コピーしました', 'このURLを選択してコピーしてください。'],
    en: ['Share article', 'Copy link', 'Link copied', 'Select and copy this URL.'],
    es: ['Compartir artículo', 'Copiar enlace', 'Enlace copiado', 'Selecciona y copia esta URL.'],
    pt: ['Compartilhar artigo', 'Copiar link', 'Link copiado', 'Selecione e copie este endereço.'],
    'zh-Hans': ['分享文章', '复制链接', '链接已复制', '请选择并复制此网址。'],
    'zh-Hant': ['分享文章', '複製連結', '已複製連結', '請選取並複製此網址。']
  };
  const declared = (document.documentElement.lang || 'ja').toLowerCase();
  const lang = Object.keys(labels).find(key => declared === key.toLowerCase() || declared.startsWith(key.toLowerCase() + '-')) || 'ja';
  const [shareLabel, copyLabel, copiedLabel, manualLabel] = labels[lang];
  const localized = lang !== 'ja' || document.documentElement.hasAttribute('data-localized-content');
  const buttonStyle = 'padding:12px 20px;background:#101010;color:#d8b65c;border:1px solid #d8b65c;border-radius:7px;font:inherit;font-weight:700;cursor:pointer';

  function button(text) {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = text;
    control.style.cssText = buttonStyle;
    return control;
  }

  // Existing destinations on the Japanese edition.
  function japaneseShareLinks(fallback) {
    const article = encodeURIComponent(document.title + '\n' + location.href);
    const url = encodeURIComponent(location.href);
    const title = encodeURIComponent(document.title);
    const destinations = [
      ['WhatsApp', 'https://api.whatsapp.com/send?text=' + article],
      ['LINE', 'https://line.me/R/share?text=' + article],
      ['X', 'https://twitter.com/intent/tweet?text=' + title + '&url=' + url],
      ['Facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + url],
      ['Email', 'mailto:?subject=' + title + '&body=' + url]
    ];
    for (const [name, destination] of destinations) {
      const anchor = document.createElement('a');
      anchor.textContent = name;
      anchor.href = destination;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.style.cssText = 'color:#d8b65c;text-decoration:underline';
      fallback.append(anchor);
    }
  }

  function init() {
    if (document.querySelector('[data-todoroki-share]')) return;
    const main = document.querySelector('main article,main');
    if (!main) return;
    const old = Array.from(main.querySelectorAll('a')).find(anchor => anchor.textContent.trim() === 'LINEで送る' && anchor.href.includes('line.me'));
    const wrap = document.createElement('div');
    wrap.dataset.todorokiShare = '';
    wrap.style.cssText = 'margin:34px 0;display:flex;flex-wrap:wrap;gap:12px;align-items:center';
    const share = button(shareLabel);
    const fallback = document.createElement('span');
    fallback.hidden = true;
    fallback.style.cssText = 'gap:14px;flex-wrap:wrap;align-items:center';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');

    function showManualCopy() {
      status.textContent = manualLabel;
      const field = document.createElement('input');
      field.type = 'text';
      field.readOnly = true;
      field.value = location.href;
      field.setAttribute('aria-label', manualLabel);
      fallback.append(field);
      field.select();
    }

    function showAlternatives() {
      if (!fallback.hidden) {
        fallback.hidden = true;
        fallback.style.display = 'none';
        return;
      }
      fallback.replaceChildren();
      fallback.hidden = false;
      fallback.style.display = 'inline-flex';
      status.textContent = '';
      if (!localized) japaneseShareLinks(fallback);
      if (!localized && (navigator.share || !navigator.clipboard || !window.isSecureContext)) return;
      const copy = button(copyLabel);
      fallback.append(copy, status);
      copy.addEventListener('click', async () => {
        if (navigator.clipboard && window.isSecureContext) {
          try {
            await navigator.clipboard.writeText(location.href);
            status.textContent = copiedLabel;
            return;
          } catch {
            // The user can still select the address when clipboard access is denied.
          }
        }
        copy.remove();
        showManualCopy();
      });
    }

    share.addEventListener('click', async () => {
      if (navigator.share) {
        try {
          await navigator.share({title: document.title, text: document.title, url: location.href});
          return;
        } catch (error) {
          if (error?.name === 'AbortError') return;
        }
      }
      showAlternatives();
    });
    wrap.append(share, fallback);
    if (old) old.replaceWith(wrap);
    else {
      const related = main.querySelector('.related,.basics-related');
      if (related) related.before(wrap);
      else main.append(wrap);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
