import { describe, expect, it } from 'bun:test';
import { project, rubberband, startDrag } from '../src/utils/pointer-drag';
import { stepSpring } from '../src/utils/spring';

function pointer(type: string, x: number, t: number, id = 1): PointerEvent {
  const e = new Event(type, { bubbles: true });
  for (const [k, v] of Object.entries({
    pointerId: id,
    clientX: x,
    clientY: 0,
    isPrimary: true,
    timeStamp: t,
  })) {
    Object.defineProperty(e, k, { value: v, configurable: true });
  }
  return e as unknown as PointerEvent;
}

describe('startDrag', () => {
  it('reports moves and the release velocity, then stops listening', () => {
    const el = document.createElement('div');
    const moves: number[] = [];
    let ended: { v: number; cancelled: boolean } | null = null;
    startDrag(el, pointer('pointerdown', 0, 0), {
      onMove: (e) => moves.push(e.clientX),
      onEnd: (_e, v, cancelled) => {
        ended = { v: v.x, cancelled };
      },
    });
    el.dispatchEvent(pointer('pointermove', 50, 50));
    el.dispatchEvent(pointer('pointermove', 100, 100));
    el.dispatchEvent(pointer('pointerup', 100, 100));
    el.dispatchEvent(pointer('pointermove', 500, 200));
    expect(moves).toEqual([50, 100]);
    expect(ended).toEqual({ v: 1000, cancelled: false });
  });

  it('ignores other pointers and treats pointercancel as cancelled with no velocity', () => {
    const el = document.createElement('div');
    const moves: number[] = [];
    let ended: { v: number; cancelled: boolean } | null = null;
    startDrag(el, pointer('pointerdown', 0, 0), {
      onMove: (e) => moves.push(e.clientX),
      onEnd: (_e, v, cancelled) => {
        ended = { v: v.x, cancelled };
      },
    });
    el.dispatchEvent(pointer('pointermove', 30, 30, 2));
    el.dispatchEvent(pointer('pointermove', 60, 60));
    el.dispatchEvent(pointer('pointercancel', 60, 60));
    expect(moves).toEqual([60]);
    expect(ended).toEqual({ v: 0, cancelled: true });
  });

  it('the returned function ends the drag early', () => {
    const el = document.createElement('div');
    let ends = 0;
    const stop = startDrag(el, pointer('pointerdown', 0, 0), { onMove() {}, onEnd: () => ends++ });
    stop();
    stop();
    expect(ends).toBe(1);
  });
});

describe('momentum helpers', () => {
  it('projects a flick forward and none for a stationary release', () => {
    expect(project(0)).toBe(0);
    expect(project(1000)).toBeCloseTo(499, 0);
    expect(project(-1000)).toBeCloseTo(-499, 0);
  });

  it('rubberband resists more the further past the edge, never beyond the dimension', () => {
    expect(rubberband(0, 300)).toBe(0);
    expect(rubberband(50, 300)).toBeLessThan(50);
    expect(rubberband(5000, 300)).toBeLessThan(300);
    expect(rubberband(100, 300) - rubberband(50, 300)).toBeLessThan(50);
  });
});

describe('stepSpring', () => {
  const settle = (damping: number, velocity = 0) => {
    const s = { x: 0, v: velocity };
    let peak = 0;
    for (let i = 0; i < 600; i++) {
      stepSpring(s, 100, damping, 0.4, 1 / 120);
      peak = Math.max(peak, s.x);
    }
    return { x: s.x, peak };
  };

  it('settles on the target without overshoot when critically damped', () => {
    const { x, peak } = settle(1);
    expect(x).toBeCloseTo(100, 1);
    expect(peak).toBeLessThanOrEqual(100.01);
  });

  it('overshoots when under-damped and still settles', () => {
    const { x, peak } = settle(0.6);
    expect(peak).toBeGreaterThan(101);
    expect(x).toBeCloseTo(100, 1);
  });

  it('carries release velocity: a flick toward the target arrives sooner', () => {
    const slow = { x: 0, v: 0 };
    const flick = { x: 0, v: 800 };
    for (let i = 0; i < 15; i++) {
      stepSpring(slow, 100, 1, 0.4, 1 / 120);
      stepSpring(flick, 100, 1, 0.4, 1 / 120);
    }
    expect(flick.x).toBeGreaterThan(slow.x);
  });
});
