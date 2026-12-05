const printButton = document.getElementById('print-reading');
if (printButton) {
  printButton.addEventListener('click', () => window.print());
  printButton.hidden = false;
}
