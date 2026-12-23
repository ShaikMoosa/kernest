// Reordering by dragging, driven by pointer events. Tauri's file drop takes over the
// webview's own drag and drop on Windows, so `draggable` elements never receive
// dragover or drop. This sends the same drag events from the mouse instead, which
// leaves each list's onDragStart / onDragOver / onDrop handlers as they are.

const START = 5; // px the pointer must travel before a press counts as a drag
const EDGE = 40; // px from the list's top or bottom where it starts to scroll
const STEP = 12; // px per tick

function scrollerOf(el: Element | null): Element | null {
  while (el && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
  return el;
}

export function installPointerDrag(): void {
  let source: HTMLElement | null = null;
  let over: Element | null = null;
  let ghost: HTMLElement | null = null;
  let data = new DataTransfer();
  let startX = 0;
  let startY = 0;
  let dragging = false;
  let accepted = false;
  let lastX = 0;
  let lastY = 0;
  let timer = 0;

  const send = (el: Element, type: string, x: number, y: number) =>
    el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: data }));

  // Tells whatever is under the pointer about the drag. A dragover that is
  // cancelled means a drop there is allowed, as in the browser's own version.
  const track = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y);
    if (el !== over) {
      if (over) send(over, "dragleave", x, y);
      over = el;
      if (el) send(el, "dragenter", x, y);
    }
    accepted = !!el && !send(el, "dragover", x, y);
    if (ghost) ghost.style.translate = `${x - startX}px ${y - startY}px`;
  };

  // The release would otherwise also count as a click on the dragged item. After
  // Escape the button is still down, so this waits for the release.
  const swallowClick = (released: boolean) => {
    const swallow = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
    const stop = () => setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    window.addEventListener("click", swallow, true);
    if (released) stop();
    else window.addEventListener("pointerup", stop, { capture: true, once: true });
  };

  const finish = (drop: boolean, x: number, y: number, released = true) => {
    const from = source;
    source = null;
    if (!from || !dragging) return;
    clearInterval(timer);
    if (drop) track(x, y);
    if (over) send(over, drop && accepted ? "drop" : "dragleave", x, y);
    send(from, "dragend", x, y);
    over = null;
    ghost?.remove();
    ghost = null;
    dragging = false;
    document.documentElement.classList.remove("is-reordering");
    swallowClick(released);
  };

  window.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    source = e.target.closest<HTMLElement>('[draggable="true"]');
    startX = e.clientX;
    startY = e.clientY;
  }, true);

  window.addEventListener("pointermove", (e) => {
    if (!source) return;
    if (!dragging) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) < START) return;
      data = new DataTransfer();
      if (!source.isConnected || !send(source, "dragstart", e.clientX, e.clientY)) { source = null; return; }
      dragging = true;
      // A faded copy that follows the pointer.
      const box = source.getBoundingClientRect();
      ghost = source.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("data-glyph");
      ghost.classList.add("drag-ghost");
      Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      document.body.appendChild(ghost);
      document.documentElement.classList.add("is-reordering");
      window.getSelection()?.removeAllRanges();
      // Scroll the list the item came from when the pointer nears its edge.
      const list = scrollerOf(source.parentElement);
      if (list) timer = window.setInterval(() => {
        const r = list.getBoundingClientRect();
        let dy = 0;
        if (lastY < r.top + EDGE) dy = -STEP;
        else if (lastY > r.bottom - EDGE) dy = STEP;
        const before = list.scrollTop;
        list.scrollTop += dy;
        if (list.scrollTop !== before) track(lastX, lastY);
      }, 16);
    }
    lastX = e.clientX;
    lastY = e.clientY;
    track(lastX, lastY);
  }, true);

  window.addEventListener("pointerup", (e) => finish(true, e.clientX, e.clientY), true);
  window.addEventListener("pointercancel", (e) => finish(false, e.clientX, e.clientY), true);
  window.addEventListener("blur", () => finish(false, 0, 0));
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !dragging) return;
    e.preventDefault();
    e.stopPropagation();
    finish(false, 0, 0, false);
  }, true);

  // Stop the webview starting its own drag, which would cancel the pointer events.
  window.addEventListener("dragstart", (e) => {
    if (e.isTrusted && e.target instanceof Element && e.target.closest('[draggable="true"]')) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  window.addEventListener("selectstart", (e) => { if (source) e.preventDefault(); }, true);
}
