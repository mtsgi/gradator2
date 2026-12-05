export interface PointerFallbackHandlers {
  readonly onMove: (event: PointerEvent) => void;
  readonly onUp: (event: PointerEvent) => void;
  readonly onCancel: (event: PointerEvent) => void;
}

export interface PointerFallbackController {
  readonly markHandled: (event: PointerEvent) => void;
  readonly attach: (pointerId: number) => void;
  readonly clear: () => void;
}

/**
 * Moves keyboard focus to an SVG or HTML control without scrolling the viewport.
 * Essential on mobile browsers where `focus()` during touchstart/pointerdown
 * would otherwise trigger scroll-into-view and abort the active touch drag.
 */
export function focusWithoutScroll(el: Element): void {
  if (el instanceof SVGElement || el instanceof HTMLElement) {
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  }
}

/**
 * Captures pointer events on a static container element and confirms capture
 * was actually granted (returning `false` when fallback listeners are needed).
 */
export function setCaptureSafely(el: Element, pointerId: number): boolean {
  try {
    el.setPointerCapture(pointerId);
    return el.hasPointerCapture(pointerId);
  } catch {
    return false;
  }
}

/**
 * Safely releases pointer capture when still held on `el`.
 */
export function releaseCaptureSafely(el: Element, pointerId: number): void {
  try {
    if (el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore when capture is not held
  }
}

/**
 * Manages window-level pointer fallback listeners for environments or synthetic
 * events where `setPointerCapture()` is rejected, deduplicating events already
 * handled on the static container element and isolating by `pointerId`.
 */
export function createPointerFallbackController(
  handlers: PointerFallbackHandlers,
): PointerFallbackController {
  let removeListeners: (() => void) | null = null;
  let lastHandledEvent: PointerEvent | null = null;

  function clear(): void {
    if (removeListeners !== null) {
      removeListeners();
      removeListeners = null;
    }
  }

  function markHandled(event: PointerEvent): void {
    lastHandledEvent = event;
  }

  function attach(pointerId: number): void {
    clear();
    if (typeof window === 'undefined') {
      return;
    }

    const onWindowMove = (event: PointerEvent): void => {
      if (event === lastHandledEvent || event.pointerId !== pointerId) {
        return;
      }
      handlers.onMove(event);
    };
    const onWindowUp = (event: PointerEvent): void => {
      if (event === lastHandledEvent || event.pointerId !== pointerId) {
        return;
      }
      handlers.onUp(event);
    };
    const onWindowCancel = (event: PointerEvent): void => {
      if (event === lastHandledEvent || event.pointerId !== pointerId) {
        return;
      }
      handlers.onCancel(event);
    };

    window.addEventListener('pointermove', onWindowMove, false);
    window.addEventListener('pointerup', onWindowUp, false);
    window.addEventListener('pointercancel', onWindowCancel, false);

    removeListeners = () => {
      window.removeEventListener('pointermove', onWindowMove, false);
      window.removeEventListener('pointerup', onWindowUp, false);
      window.removeEventListener('pointercancel', onWindowCancel, false);
    };
  }

  return {
    markHandled,
    attach,
    clear,
  };
}
