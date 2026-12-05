const day = 86_400_000;
const jstOffset = 9 * 3_600_000;
const jstCutover = 5 * 3_600_000; // UTC+9 minus the 04:00 JST boundary.
const midnight = date => Date.parse(date+'T00:00:00Z');
const articlePath = /^\/[a-z0-9-]+$/;

export function latestSelection(entries, now = Date.now()) {
  const today = new Date(now + jstOffset).toISOString().slice(0, 10);
  const seen = new Set();
  return entries.filter(({url, title, date}) => {
    if (!articlePath.test(url) || !title || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || seen.has(url)) return false;
    seen.add(url);
    return true;
  }).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
}

export function archiveSelection({minAge, candidates}, latest, now = Date.now(), limit = 24) {
  const dayIndex = Math.floor((now+jstCutover)/day);
  const eligible = candidates.filter(entry =>
    articlePath.test(entry.url) && entry.title && !latest.has(entry.url) && midnight(entry.date) <= (dayIndex-minAge)*day)
    .sort((a, b) => a.url.localeCompare(b.url));
  if (!eligible.length) return [];
  const count = Math.min(limit, eligible.length > 1 ? eligible.length - 1 : 1);
  const start = ((dayIndex*count)%eligible.length+eligible.length)%eligible.length;
  return Array.from({length:count}, (_, index) => eligible[(start+index)%eligible.length]);
}

function mountTicker(element, eventName) {
  const windowElement = element?.querySelector('.news-ticker-window');
  const track = element?.querySelector('.news-ticker-track');
  if (!windowElement || !track) return () => {};
  let primary = track.firstElementChild;
  for (const copy of track.querySelectorAll(':scope > [aria-hidden="true"]')) copy.remove();
  let copies = 0;
  const update = () => {
    const width = primary?.getBoundingClientRect().width ?? 0;
    if (!width || !windowElement.clientWidth) return;
    const repetitions = Math.ceil(windowElement.clientWidth / width);
    const requiredCopies = repetitions * 2 - 1;
    // Both halves must contain the same sequence for translateX(-50%) to wrap.
    while (copies > requiredCopies) {
      track.lastElementChild.remove();
      copies--;
    }
    while (copies < requiredCopies) {
      const copy = primary.cloneNode(true);
      copy.setAttribute('aria-hidden', 'true');
      for (const link of copy.querySelectorAll('a')) link.tabIndex = -1;
      track.append(copy);
      copies++;
    }
    const distance = width * repetitions;
    track.style.setProperty('--ticker-distance', -distance + 'px');
    track.style.setProperty('--ticker-duration', (distance / 62) + 's');
    element.dataset.tickerReady = 'true';
  };
  const resize = new ResizeObserver(update);
  resize.observe(windowElement);
  track.addEventListener('focusout', () => queueMicrotask(() => {
    if (!track.contains(document.activeElement)) windowElement.scrollLeft = 0;
  }));
  if (primary) {
    for (const link of primary.querySelectorAll('a')) link.dataset.articleEvent = eventName;
    resize.observe(primary);
  }
  update();
  let signature;
  return entries => {
    const key = JSON.stringify(entries);
    if (key === signature || element.contains(document.activeElement)) return;
    signature = key;
    if (!entries.length) {
      element.hidden = true;
      return;
    }
    if (primary) resize.unobserve(primary);
    primary = document.createElement('div');
    primary.className = 'news-ticker-group';
    for (const entry of entries) primary.append(articleLink(entry, eventName));
    track.replaceChildren(primary);
    copies = 0;
    element.hidden = false;
    resize.observe(primary);
    update();
  };
}

function ticker(element, eventName) {
  let render;
  try {
    render = mountTicker(element, eventName);
  } catch (error) {
    console.error(eventName, error);
  }
  return entries => {
    try {
      render?.(entries);
    } catch (error) {
      console.error(eventName, error);
    }
  };
}

function articleLink(entry, eventName) {
  const anchor = document.createElement('a');
  const locale = document.documentElement.lang;
  const prefix = ['en','es','pt','zh-Hans','zh-Hant'].includes(locale) ? '/'+locale : '';
  anchor.href = prefix + entry.url;
  anchor.textContent = entry.title;
  anchor.dataset.articleEvent = eventName;
  return anchor;
}

function init() {
  const latestTicker = ticker(document.querySelector('#news-ticker'), 'ticker_new_click');
  const archive = document.querySelector('#archive-ticker');
  const archiveTicker = archive ? ticker(archive, 'ticker_archive_click') : () => {};
  const entries = [...document.querySelectorAll('#home-article-catalog > .card-link')].map(card => ({
    url:card.dataset.articlePath || card.getAttribute('href'), title:card.querySelector('h3')?.textContent.trim(),
    date:card.querySelector('time')?.dateTime,
  }));
  let data;
  try { data = JSON.parse(document.querySelector('#archive-article-data')?.textContent); } catch {}
  const directory = document.querySelector('#recommended-archive');
  let timer;
  let archiveKey;
  function update() {
    const now = Date.now();
    const latest = latestSelection(entries, now);
    latestTicker(latest);
    if (Array.isArray(data?.candidates)) {
      const selected = archiveSelection(data, new Set(latest.map(entry => entry.url)), now);
      archiveTicker(selected);
      if (directory && !selected.length && !directory.contains(document.activeElement)) {
        directory.hidden = true;
        archiveKey = undefined;
      }
      if (selected.length) {
        const key = JSON.stringify(selected);
        if (directory && archiveKey !== key && !directory.contains(document.activeElement)) {
          directory.querySelector('ul').replaceChildren(...selected.map(entry => {
            const item = document.createElement('li');
            item.append(articleLink(entry,'recommended_article_click'));
            return item;
          }));
          directory.hidden = false;
          archiveKey = key;
        }
      }
    }
    clearTimeout(timer);
    const nextLatest = day - (now + jstOffset) % day;
    const nextArchive = day - (now + jstCutover) % day;
    timer = setTimeout(update, Math.min(nextLatest, nextArchive) + 25);
  }
  update();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
  document.addEventListener('focusout', () => queueMicrotask(update));
}

if (typeof document !== 'undefined' && document.querySelector('#news-ticker')) init();
