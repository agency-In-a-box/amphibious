/**
 * A small critically-tunable spring for motion that starts from where the thing
 * is now and carries the user's release velocity (no fixed duration, so it can be
 * interrupted at any moment by calling the returned cancel function).
 *
 * `damping` 1 settles without overshoot; below 1 it overshoots. `response` is
 * roughly how many seconds it takes to arrive.
 */

export interface SpringOptions {
  from: number;
  to: number;
  /** initial velocity, units per second */
  velocity?: number;
  /** 1 = no bounce (default). Use ~0.8 only when the gesture itself carried momentum. */
  damping?: number;
  /** seconds, lower is snappier (default 0.4) */
  response?: number;
  onUpdate: (value: number) => void;
  onDone?: () => void;
}

const REST_DISTANCE = 0.01;
const REST_SPEED = 0.05;
const MAX_STEP = 1 / 30;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
}

/** Advance one step (semi-implicit Euler). Exposed so tests can run it without a clock. */
export function stepSpring(
  state: { x: number; v: number },
  to: number,
  damping: number,
  response: number,
  dt: number,
): void {
  const omega = (2 * Math.PI) / response;
  const accel = omega * omega * (to - state.x) - 2 * damping * omega * state.v;
  state.v += accel * dt;
  state.x += state.v * dt;
}

export function animateSpring(options: SpringOptions): () => void {
  const { from, to, velocity = 0, damping = 1, response = 0.4, onUpdate, onDone } = options;

  if (prefersReducedMotion() || from === to) {
    onUpdate(to);
    onDone?.();
    return () => {};
  }

  const state = { x: from, v: velocity };
  let last = 0;
  let frame = 0;
  let cancelled = false;

  const tick = (now: number): void => {
    if (cancelled) return;
    const dt = last ? Math.min((now - last) / 1000, MAX_STEP) : 1 / 60;
    last = now;
    stepSpring(state, to, damping, response, dt);

    if (Math.abs(to - state.x) < REST_DISTANCE && Math.abs(state.v) < REST_SPEED) {
      onUpdate(to);
      onDone?.();
      return;
    }
    onUpdate(state.x);
    frame = requestAnimationFrame(tick);
  };

  frame = requestAnimationFrame(tick);
  return () => {
    cancelled = true;
    cancelAnimationFrame(frame);
  };
}
