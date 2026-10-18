import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createFlashController } from './flashController';

function makeFakeElement() {
  return { classList: { add: vi.fn(), remove: vi.fn() } };
}

describe('createFlashController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('adds the class immediately on trigger', () => {
    const el = makeFakeElement();
    const controller = createFlashController(el, 'flash', 150);

    controller.trigger();

    expect(el.classList.add).toHaveBeenCalledWith('flash');
    expect(el.classList.remove).not.toHaveBeenCalled();
  });

  it('removes the class once the duration elapses', () => {
    const el = makeFakeElement();
    const controller = createFlashController(el, 'flash', 150);

    controller.trigger();
    vi.advanceTimersByTime(150);

    expect(el.classList.remove).toHaveBeenCalledWith('flash');
  });

  it('extends the flash instead of flickering when retriggered before expiry', () => {
    const el = makeFakeElement();
    const controller = createFlashController(el, 'flash', 150);

    controller.trigger();
    vi.advanceTimersByTime(100);
    controller.trigger(); // retrigger with 50ms left on the original timer

    vi.advanceTimersByTime(100); // 200ms since first trigger, 100ms since second
    expect(el.classList.remove).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50); // 150ms since the second trigger
    expect(el.classList.remove).toHaveBeenCalledWith('flash');
    expect(el.classList.remove).toHaveBeenCalledTimes(1);
  });
});
