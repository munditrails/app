// Keeps a map popup, still attached to its pin, fully on screen: once its content has its real size, the map picks
// the side of the pin it fits on again (it chose with an empty popup), then pans a little if it still doesn't fit:
// clear of the bar at the top, the screen edges and the panel (a bottom sheet on phones, a side panel on computers).
// Too tall for the free space: it scrolls inside. When its pin leaves the visible area, the popup closes.
// Used by the route map, the Mappa Mundi and the safety layer.
import type * as maplibregl from 'maplibre-gl';

export interface InViewOptions {
  /** The panel that covers part of the map (e.g. 'aside', '[data-sheet]'). */
  panel?: string;
  /** Space kept free at the top for the bar, on phones and on computers. */
  topPhone?: number;
  topDesktop?: number;
}

/** Widest a popup may be: its own maximum, or the screen less a margin on phones. */
export const popupMaxWidth = (max = 320) => `min(${max}px, calc(100vw - 24px))`;

export function keepPopupInView(map: maplibregl.Map, popup: maplibregl.Popup, content: HTMLElement, opts: InViewOptions = {}): void {
  const { panel = 'aside', topPhone = 64, topDesktop = 84 } = opts;
  /** The part of the screen where the map is visible (not under the bar or the panel). */
  const visible = () => {
    const area = map.getContainer().getBoundingClientRect();
    const phone = window.innerWidth < 768;
    let bottom = area.bottom - 8, left = area.left + 8;
    const p = document.querySelector(panel)?.getBoundingClientRect();
    if (p && p.width > 0 && p.height > 0) {
      if (phone || p.width > area.width * 0.8) bottom = Math.min(bottom, p.top - 8);
      else if (p.left <= area.left + 4 && p.right < area.right) left = Math.max(left, p.right + 8);
    }
    return { top: area.top + (phone ? topPhone : topDesktop), bottom, left, right: area.right - 8, area };
  };
  let ourPan = false;
  let lastSize = '';
  const fit = () => {
    const el = popup.getElement();
    if (!el || !popup.isOpen()) return;
    const v = visible();
    const body = el.querySelector<HTMLElement>('.maplibregl-popup-content');
    if (body) {
      const room = Math.max(160, Math.floor(v.bottom - v.top - 24));
      if (body.style.maxHeight !== `${room}px`) { body.style.maxHeight = `${room}px`; body.style.overflowY = 'auto'; }
    }
    // The content now has its size: let the map choose the side of the pin again.
    const size = `${content.offsetWidth}x${content.offsetHeight}`;
    if (size !== lastSize) { lastSize = size; popup.setLngLat(popup.getLngLat()); }
    const box = el.getBoundingClientRect();
    const dx = box.left < v.left ? box.left - v.left : box.right > v.right ? Math.min(box.right - v.right, box.left - v.left) : 0;
    const dy = box.top < v.top ? box.top - v.top : box.bottom > v.bottom ? Math.min(box.bottom - v.bottom, box.top - v.top) : 0;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) { ourPan = true; map.panBy([dx, dy], { duration: 300 }); setTimeout(() => { ourPan = false; }, 400); }
  };
  // The pin left the visible area (dragged away, behind the panel): close the popup.
  const watch = () => {
    if (ourPan || !popup.isOpen()) return;
    const v = visible();
    const pt = map.project(popup.getLngLat());
    const x = v.area.left + pt.x, y = v.area.top + pt.y;
    if (x < v.area.left || x > v.area.right || y < v.area.top || y > v.bottom + 8) popup.remove();
  };
  // A popup is open: the Mappa Mundi's globe stops turning (it would carry the popup off screen).
  window.dispatchEvent(new Event('map-popup-open'));
  setTimeout(fit, 60);
  const grow = new ResizeObserver(() => fit());
  grow.observe(content);
  map.on('move', watch);
  popup.on('close', () => { grow.disconnect(); map.off('move', watch); });
}
