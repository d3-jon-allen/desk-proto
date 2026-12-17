// Standalone gallery page (gallery.html); the desk embeds the same gallery via renderGallery.
import { renderGallery } from './gallery.ts';

const app = document.querySelector<HTMLDivElement>('#app')!;
const mount = { base: '', backHref: '/' };

function render(): void {
  app.innerHTML = renderGallery(mount);
}

window.addEventListener('hashchange', render);
if (!location.hash) location.hash = '#issue';
render();
