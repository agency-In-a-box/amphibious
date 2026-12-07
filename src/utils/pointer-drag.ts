/**
 * Pointer-driven dragging shared by the range slider, colour picker and timeline.
 *
 * One code path for mouse, touch and pen. The element captures the pointer, so
 * tracking continues outside its bounds and no document-level listeners can leak.
 * Recent positions are kept so release velocity can feed a momentum animation.
 */

export interface DragVelocity {
  /** px per second */
  x: number;
  y: number;
}

export interface DragCallbacks {
  onMove: (event: PointerEvent, velocity: DragVelocity) => void;
  /** `cancelled` is true when the system took the pointer (scroll, call, lost capture). */
  onEnd?: (event: PointerEvent, velocity: DragVelocity, cancelled: boolean) => void;
}

interface Sample {
  x: number;
  y: number;
  t: number;
}

/** Only the last stretch of motion says where the pointer is heading at release. */
const VELOCITY_WINDOW_MS = 100;

function velocityFrom(samples: Sample[]): DragVelocity {
  const last = samples[samples.length - 1];
  const first = samples.find((s) => last.t - s.t <= VELOCITY_WINDOW_MS) ?? last;
  const dt = (last.t - first.t) / 1000;
  if (dt <= 0) return { x: 0, y: 0 };
  return { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };
}

/** True for the events that should start a drag: primary mouse button, any touch or pen. */
export function isPrimaryPress(event: PointerEvent): boolean {
  return event.isPrimary !== false && (event.pointerType !== 'mouse' || event.button === 0);
}

/**
 * Begin tracking a drag from a `pointerdown` event. Returns a function that ends it early.
 * The caller decides whether to `preventDefault()` the press.
 */
export function startDrag(
  element: HTMLElement,
  start: PointerEvent,
  { onMove, onEnd }: DragCallbacks,
): () => void {
  const id = start.pointerId;
  const samples: Sample[] = [{ x: start.clientX, y: start.clientY, t: start.timeStamp }];
  let active = true;
  let latest = start;

  try {
    element.setPointerCapture(id);
  } catch {
    // The pointer may already be gone (or the DOM implementation lacks capture)
  }

  const move = (e: PointerEvent): void => {
    if (!active || e.pointerId !== id) return;
    latest = e;
    samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (samples.length > 12) samples.shift();
    onMove(e, velocityFrom(samples));
  };

  const finish = (e: PointerEvent, cancelled: boolean): void => {
    if (!active || e.pointerId !== id) return;
    active = false;
    element.removeEventListener('pointermove', move);
    element.removeEventListener('pointerup', up);
    element.removeEventListener('pointercancel', cancel);
    element.removeEventListener('lostpointercapture', cancel);
    try {
      element.releasePointerCapture(id);
    } catch {
      // already released
    }
    onEnd?.(e, cancelled ? { x: 0, y: 0 } : velocityFrom(samples), cancelled);
  };
  const up = (e: PointerEvent): void => finish(e, false);
  const cancel = (e: PointerEvent): void => finish(e, true);

  element.addEventListener('pointermove', move);
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', cancel);
  element.addEventListener('lostpointercapture', cancel);

  return () => finish(latest, true);
}

/**
 * Where a flick would come to rest: exponential deceleration, the same curve as scroll
 * momentum. `velocity` in px/s; `rate` closer to 1 coasts further.
 */
export function project(velocity: number, rate = 0.998): number {
  return ((velocity / 1000) * rate) / (1 - rate);
}

/** Resistance past an edge: the further out, the less the content follows. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (overshoot === 0 || dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}
