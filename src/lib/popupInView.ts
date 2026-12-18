// Keeps a map popup fully on screen as its content loads and grows: clear of the bar at the top, the screen edges
// and the panel (a bottom sheet on phones, a side panel on computers). The map pans to make room; a popup taller
// than the free space scrolls inside itself, its top in view. Used by the route map, the Mappa Mundi and the safety
// layer.
import type * as maplibregl from 'maplibre-gl';

export interface InViewOptions {
  /** The panel that covers part of the map (e.g. 'aside', '[data-sheet]'). */
  panel?: string;
  /** Space kept free at the top for the bar, on phones and on computers. */
  topPhone?: number;
  topDesktop?: number;
  /** Phones: show it as a card pinned under the bar (full width, above the panel) instead of next to its pin.
   *  Panning a globe to make room isn't reliable (it turns instead of sliding). */
  phoneCard?: boolean;
}

/** Widest a popup may be: its own maximum, or the screen less a margin on phones. */
export const popupMaxWidth = (max = 320) => `min(${max}px, calc(100vw - 24px))`;

export function keepPopupInView(map: maplibregl.Map, popup: maplibregl.Popup, content: HTMLElement, opts: InViewOptions = {}): void {
  const { panel = 'aside', topPhone = 64, topDesktop = 84, phoneCard = false } = opts;
  const fit = () => {
    const el = popup.getElement();
    if (!el || !popup.isOpen()) return;
    if (phoneCard && window.innerWidth < 768) {
      // Pinned card (styles in index.css): only its height needs fitting, between the bar and the panel.
      el.classList.add('popup-card');
      el.style.top = `${topPhone + 8}px`;
      const panelTop = document.querySelector(panel)?.getBoundingClientRect().top ?? window.innerHeight;
      const body = el.querySelector<HTMLElement>('.maplibregl-popup-content');
      const room = Math.max(160, Math.floor(panelTop - topPhone - 24));
      if (body && body.style.maxHeight !== `${room}px`) { body.style.maxHeight = `${room}px`; body.style.overflowY = 'auto'; }
      return;
    }
    const box = el.getBoundingClientRect();
    const area = map.getContainer().getBoundingClientRect();
    const phone = window.innerWidth < 768;
    const top = area.top + (phone ? topPhone : topDesktop);
    let bottom = area.bottom - 8;
    let left = area.left + 8;
    const right = area.right - 8;
    const p = document.querySelector(panel)?.getBoundingClientRect();
    if (p && p.width > 0 && p.height > 0) {
      // A bottom sheet (phones) takes the bottom; a side panel (computers) takes the left.
      if (phone || p.width > area.width * 0.8) bottom = Math.min(bottom, p.top - 8);
      else if (p.left <= area.left + 4 && p.right < area.right) left = Math.max(left, p.right + 8);
    }
    const body = el.querySelector<HTMLElement>('.maplibregl-popup-content');
    if (body) {
      const room = Math.max(160, Math.floor(bottom - top));
      if (body.style.maxHeight !== `${room}px`) { body.style.maxHeight = `${room}px`; body.style.overflowY = 'auto'; }
    }
    const dx = box.left < left ? box.left - left : box.right > right ? Math.min(box.right - right, box.left - left) : 0;
    const dy = box.top < top ? box.top - top : box.bottom > bottom ? Math.min(box.bottom - bottom, box.top - top) : 0;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) map.panBy([dx, dy], { duration: 300 });
  };
  setTimeout(fit, 80);
  const grow = new ResizeObserver(() => fit());
  grow.observe(content);
  popup.on('close', () => grow.disconnect());
}
