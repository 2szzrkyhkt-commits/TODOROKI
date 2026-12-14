// The table is the single source of displayed amounts, including locale-specific separators.
(() => {
  const chart = document.querySelector('#fiscal');
  const choices = chart.querySelector('fieldset');
  const rows = [...document.querySelectorAll('.costs tbody tr')];
  const bar = chart.querySelector('.bar');
  function render() {
    const selected = rows[Number(choices.querySelector(':checked').value)];
    for (const row of rows) row.classList.toggle('active', row === selected);
    bar.querySelector('b').textContent = selected.cells[1].querySelector('span').textContent;
    bar.querySelector('i').style.width = selected.dataset.share + '%';
    chart.querySelector('output').textContent = selected.cells[0].querySelector('span').textContent;
  }
  choices.addEventListener('change', render);
  render();
  choices.hidden = false;
})();