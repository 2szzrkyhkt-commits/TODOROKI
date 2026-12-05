const printButton = document.getElementById('print-reading');
const libraryLink = document.getElementById('back');
if (libraryLink) {
  const current = new URLSearchParams(location.search);
  const library = new URL(libraryLink.href);
  for (const name of ['q','category']) {
    if (current.has(name)) library.searchParams.set(name, current.get(name));
  }
  libraryLink.href = library.pathname + library.search;
}
if (printButton) {
  printButton.addEventListener('click', () => window.print());
  printButton.hidden = false;
}
