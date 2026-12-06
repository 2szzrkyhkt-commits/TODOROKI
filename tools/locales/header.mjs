import {parse, parseFragment, serialize} from 'parse5';

const sections = ['latest-articles', 'articles', 'themes', 'pdf-library', 'study', 'company-analysis'];
const languages = [['ja', '日本語'], ['en', 'English'], ['es', 'Español'], ['pt', 'Português'], ['zh-Hant', '繁體中文'], ['zh-Hans', '简体中文']];
const words = {
  en: {
    menu: ['Latest articles', 'Basics', 'Topics', 'Glossary & PDFs', 'Learn', 'Tools'],
    tagline: 'Evidence-led investing and economics',
    home: 'TODOROKI home', nav: 'Main menu', language: 'Display language', support: 'Support TODOROKI', japanese: 'Japanese page',
    login: 'Log in', member: 'Signed in', logout: 'Log out', edinet: 'Connect to EDINET (separate sign-in)', related: 'On this page'
  },
  es: {
    menu: ['Novedades', 'Conceptos básicos', 'Temas', 'Glosario y PDF', 'Aprender', 'Herramientas'],
    tagline: 'Inversión y economía con datos y evidencia',
    home: 'Inicio de TODOROKI', nav: 'Menú principal', language: 'Idioma de visualización', support: 'Apoyar a TODOROKI', japanese: 'Página en japonés',
    login: 'Iniciar sesión', member: 'Sesión iniciada', logout: 'Cerrar sesión', edinet: 'Conectar con EDINET (acceso independiente)', related: 'En esta página'
  },
  pt: {
    menu: ['Artigos recentes', 'Conceitos básicos', 'Temas', 'Glossário e PDFs', 'Aprender', 'Ferramentas'],
    tagline: 'Investimentos e economia com dados e evidências',
    home: 'Página inicial do TODOROKI', nav: 'Menu principal', language: 'Idioma de exibição', support: 'Apoiar o TODOROKI', japanese: 'Página em japonês',
    login: 'Entrar', member: 'Sessão iniciada', logout: 'Sair', edinet: 'Conectar ao EDINET (acesso separado)', related: 'Nesta página'
  },
  'zh-Hans': {
    menu: ['最新文章', '基础知识', '专题', '术语与 PDF', '学习', '工具'],
    tagline: '以数据和证据理解投资与经济',
    home: 'TODOROKI 首页', nav: '主菜单', language: '显示语言', support: '支持 TODOROKI', japanese: '日语页面',
    login: '登录', member: '已登录', logout: '退出登录', edinet: '连接 EDINET（需另行登录）', related: '本页导航'
  },
  'zh-Hant': {
    menu: ['最新文章', '基礎知識', '專題', '術語與 PDF', '學習', '工具'],
    tagline: '以數據與證據理解投資與經濟',
    home: 'TODOROKI 首頁', nav: '主選單', language: '顯示語言', support: '支持 TODOROKI', japanese: '日文頁面',
    login: '登入', member: '已登入', logout: '登出', edinet: '連接 EDINET（需另外登入）', related: '本頁導覽'
  }
};

const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const attr = (node, name) => node.attrs?.find(item => item.name === name)?.value;
function all(root, match) {
  const found = [];
  function visit(node) {
    if (match(node)) found.push(node);
    for (const child of node.childNodes || []) visit(child);
  }
  visit(root);
  return found;
}
function remove(node) {
  const siblings = node.parentNode.childNodes;
  siblings.splice(siblings.indexOf(node), 1);
}
function insert(parent, i, children) {
  for (const node of children) node.parentNode = parent;
  parent.childNodes.splice(i, 0, ...children);
}
function fragment(markup) {
  return parseFragment(markup, {scriptingEnabled: false}).childNodes;
}
function scriptPath(node) {
  return (attr(node, 'src') || '').split('?')[0];
}

function headerMarkup(locale, currentLogin, viewerHome) {
  const t = words[locale];
  const home = '/' + locale + '/';
  const links = sections.map((section, index) =>
    '<a href="' + home + '#' + section + '">' + escape(t.menu[index]) + '</a>').join('');
  const nav = (kind) => '<nav class="' + kind + '-links" aria-label="' + escape(t.nav) + '">' + links + '</nav>';
  const options = languages.map(([key, name]) =>
    '<option value="' + key + '"' + (key === locale ? ' selected' : '') + '>' + name + '</option>').join('');
  const note = ' (' + t.japanese + ')';
  return '<header class="site-header localized-site-header" data-localized-header>' +
    '<div class="wrap brand-row"><a class="logo"' + (viewerHome ? ' id="home"' : '') +
    ' href="' + home + '" aria-label="' + escape(t.home) + '"><span class="brand-name">TODOROKI</span><span class="brand-tagline" lang="' + locale + '">' + escape(t.tagline) + '</span></a>' +
    nav('desktop') +
    '<a class="header-support" hreflang="ja" href="/#todoroki-support" aria-label="' + escape(t.support + note) +
    '" title="' + escape(t.support + note) + '">' + escape(t.support) + '</a>' +
    '<label class="todoroki-language-picker"><span aria-hidden="true">🌐</span><select data-todoroki-language aria-label="' +
    escape(t.language) + '">' + options + '</select></label>' +
    '<div class="header-account" data-header-account><a class="account-link" href="' + home + 'login"' +
    (currentLogin ? ' aria-current="page"' : '') + '><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="6" r="3"></circle>' +
    '<path d="M4 18v-2a6 6 0 0 1 12 0v2"></path></svg><span data-account-login-label>' + escape(t.login) + '</span></a>' +
    '<details hidden><summary class="account-link">✓ ' + escape(t.member) + ' ▾</summary><div class="header-account-panel">' +
    '<button type="button">' + escape(t.logout) + '</button><a class="header-edinet" href="/#member-edinet" hreflang="ja">' +
    escape(t.edinet + note) + '</a><p role="status" hidden></p></div></details></div></div>' + nav('mobile') + '</header>';
}

// Keep page-specific shortcuts from small tool and reader headers outside the global menu.
function preserveContext(header, main, locale) {
  if (!main || (attr(header, 'class') || '').split(/\s+/).includes('site-header')) return;
  const root = '/' + locale + '/';
  const shared = new Set([root, root + 'login', ...sections.map(section => root + '#' + section)]);
  const seen = new Set();
  const links = all(header, node => node.tagName === 'a').filter(link => {
    const href = attr(link, 'href');
    if (!href?.startsWith('/') || href.startsWith('//') || shared.has(href) || seen.has(href)) return false;
    seen.add(href);
    return true;
  });
  if (!links.length) return;
  const nav = fragment('<nav class="localized-page-links" aria-label="' + escape(words[locale].related) + '"></nav>')[0];
  for (const link of links) {
    remove(link);
    insert(nav, nav.childNodes.length, [link]);
  }
  insert(main, 0, [nav]);
}

export function withLocalizedHeader(source, locale, file = '') {
  if (!Object.hasOwn(words, locale)) throw new Error('Unsupported header language ' + locale);
  const doc = parse(source, {scriptingEnabled: false});
  const [html] = all(doc, node => node.tagName === 'html');
  const [head] = all(html, node => node.tagName === 'head');
  const [body] = all(html, node => node.tagName === 'body');
  const [main] = all(body, node => node.tagName === 'main');
  if (!html.attrs.some(item => item.name === 'data-localized-content')) html.attrs.push({name: 'data-localized-content', value: ''});

  // Site navigation is the header outside main/article. An article title header is content.
  const [original] = all(body, node => {
    if (node.tagName !== 'header') return false;
    for (let p = node.parentNode; p && p !== body; p = p.parentNode) {
      if (['main', 'article', 'section'].includes(p.tagName)) return false;
    }
    return true;
  });
  const viewerHome = !!original && all(original, node => attr(node, 'id') === 'home').length > 0;
  if (original) {
    preserveContext(original, main, locale);
    remove(original);
  }
  // Some older pages have their language control outside the header.
  for (const picker of all(body, node => node.tagName === 'select' && attr(node, 'data-todoroki-language') !== undefined))
    remove(picker.parentNode.tagName === 'label' ? picker.parentNode : picker);
  const skip = body.childNodes.findIndex(node => node.tagName === 'a' && (attr(node, 'class') || '').split(/\s+/).includes('skip-link'));
  insert(body, skip + 1, fragment(headerMarkup(locale, /\/login(?:\.html)?\/?$/.test(file), viewerHome)));

  // Load shared styles after page-local rules. Other scripts and inline handlers keep their order.
  for (const node of all(head, node => node.tagName === 'link' &&
    ['/assets/site-header.css', '/assets/localized-content.css'].includes((attr(node, 'href') || '').split('?')[0]))) remove(node);
  for (const script of all(doc, node => node.tagName === 'script' && /\/(?:site-header|header-account)\.js$/.test(scriptPath(node)))) remove(script);
  const pickers = all(doc, node => node.tagName === 'script' && scriptPath(node) === '/assets/language-picker.js');
  for (const extra of pickers.slice(1)) remove(extra);
  if (!pickers.length) insert(head, head.childNodes.length, fragment('<script defer src="/assets/language-picker.js"></script>'));
  insert(head, head.childNodes.length, fragment('<link rel="stylesheet" href="/assets/site-header.css"><link rel="stylesheet" href="/assets/localized-content.css">'));
  insert(head, head.childNodes.length, fragment('<script defer src="/assets/locales/' + locale + '/header-account.js"></script>'));
  return serialize(doc);
}
