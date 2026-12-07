/**
 * Timeline pan: pointer tracking, tap-vs-pan threshold, click suppression, momentum.
 */

import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Timeline } from '../src/js/timeline';

function pointer(type: string, x: number, t: number, id = 1): PointerEvent {
  const e = new Event(type, { bubbles: true });
  const props = {
    pointerId: id,
    clientX: x,
    clientY: 0,
    isPrimary: true,
    pointerType: 'touch',
    button: 0,
    timeStamp: t,
  };
  for (const [k, v] of Object.entries(props))
    Object.defineProperty(e, k, { value: v, configurable: true });
  return e as unknown as PointerEvent;
}

describe('Timeline horizontal pan', () => {
  let host: HTMLElement;
  let timeline: Timeline;
  let wrapper: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '<div id="t"></div>';
    host = document.getElementById('t') as HTMLElement;
    timeline = new Timeline(host, {
      orientation: 'horizontal',
      showZoom: true,
      events: [
        { id: '1', date: '2024-01-01', title: 'One' },
        { id: '2', date: '2024-02-01', title: 'Two' },
      ],
    });
    wrapper = host.querySelector('.aiab-timeline-wrapper') as HTMLElement;
    Object.defineProperty(wrapper, 'scrollWidth', { value: 2000, configurable: true });
    Object.defineProperty(wrapper, 'clientWidth', { value: 500, configurable: true });
    wrapper.scrollLeft = 400;
  });

  afterEach(() => timeline.destroy());

  it('a small movement is a tap, not a pan', () => {
    wrapper.dispatchEvent(pointer('pointerdown', 300, 0));
    wrapper.dispatchEvent(pointer('pointermove', 297, 10));
    wrapper.dispatchEvent(pointer('pointerup', 297, 20));
    expect(wrapper.scrollLeft).toBe(400);
    expect(wrapper.hasAttribute('data-panning')).toBe(false);
  });

  it('dragging left scrolls right, tracking from where the pointer was grabbed', () => {
    wrapper.dispatchEvent(pointer('pointerdown', 300, 0));
    wrapper.dispatchEvent(pointer('pointermove', 280, 100)); // crosses the threshold, starts the pan
    expect(wrapper.hasAttribute('data-panning')).toBe(true);
    wrapper.dispatchEvent(pointer('pointermove', 200, 200));
    expect(wrapper.scrollLeft).toBe(500); // 400 + (300 - 200)
  });

  it('the click that ends a pan is swallowed so it does not select an event', () => {
    let reached = 0;
    wrapper.addEventListener('click', () => reached++);
    wrapper.dispatchEvent(pointer('pointerdown', 300, 0));
    wrapper.dispatchEvent(pointer('pointermove', 250, 100));
    wrapper.dispatchEvent(pointer('pointerup', 250, 110));
    wrapper.dispatchEvent(new Event('click', { bubbles: true, cancelable: true }));
    expect(reached).toBe(0);
  });

  it('a pointer that is cancelled (system took it) does not start momentum', async () => {
    wrapper.dispatchEvent(pointer('pointerdown', 300, 0));
    wrapper.dispatchEvent(pointer('pointermove', 250, 100));
    wrapper.dispatchEvent(pointer('pointercancel', 250, 110));
    const at = wrapper.scrollLeft;
    await new Promise((r) => setTimeout(r, 60));
    expect(wrapper.scrollLeft).toBe(at);
  });

  it('a flick keeps scrolling after release, and never past the ends', async () => {
    wrapper.dispatchEvent(pointer('pointerdown', 400, 0));
    wrapper.dispatchEvent(pointer('pointermove', 350, 50));
    wrapper.dispatchEvent(pointer('pointermove', 250, 100));
    wrapper.dispatchEvent(pointer('pointerup', 250, 100)); // ~2000 px/s to the left
    const released = wrapper.scrollLeft;
    await new Promise((r) => setTimeout(r, 400));
    expect(wrapper.scrollLeft).toBeGreaterThan(released);
    expect(wrapper.scrollLeft).toBeLessThanOrEqual(1500); // scrollWidth - clientWidth
  });

  it('destroy stops momentum and removes the listeners', () => {
    timeline.destroy();
    wrapper.dispatchEvent(pointer('pointerdown', 300, 0));
    wrapper.dispatchEvent(pointer('pointermove', 200, 50));
    expect(wrapper.hasAttribute('data-panning')).toBe(false);
  });
});
