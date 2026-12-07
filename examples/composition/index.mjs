import unregister from './composition.gss';

const width = document.querySelector('#width');
const widthValue = document.querySelector('#width-value');
const status = document.querySelector('#status');
const compositions = document.querySelector('#compositions');

width.addEventListener('input', () => {
  widthValue.value = `${width.value}px`;
  for (const root of compositions.querySelectorAll('.composition')) root.style.width = `${width.value}px`;
});
document.querySelector('#long-caption').addEventListener('click', () => {
  const caption = compositions.querySelector('.caption');
  caption.textContent = caption.textContent.length > 60
    ? 'Somewhere worth getting lost.'
    : 'Somewhere worth getting lost. A longer caption wraps naturally at the width chosen by the Rust solver, keeping the same alignment and spacing.';
});
document.querySelector('#add').addEventListener('click', () => {
  const root = document.createElement('figure');
  root.className = 'composition';
  root.style.width = `${width.value}px`;
  root.innerHTML = '<div class="photo" role="img" aria-label="Abstract terracotta landscape"><div class="sun"></div><div class="ridge back"></div><div class="ridge front"></div><span class="photo-label">PLACES / 002</span></div><figcaption class="caption">An independent instance of the same layout.</figcaption>';
  compositions.append(root);
});
document.addEventListener('gss:layout', (event) => {
  const solution = event.detail.solution ?? event.detail;
  const photo = solution.boxes?.photo;
  if (photo) status.textContent = `Rust solved · image ${photo.inline_size.toFixed(1)}px · ${compositions.children.length} composition${compositions.children.length === 1 ? '' : 's'}`;
});
document.addEventListener('gss:error', (event) => {
  status.textContent = `${event.detail.code}: ${event.detail.message}`;
});
globalThis.gssDemo = { unregister };
