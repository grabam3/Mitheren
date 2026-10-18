import { describe, it, expect, vi } from 'vitest';
import { createToggle } from './panelToggle';

describe('createToggle', () => {
  it('starts closed by default and reports the initial state to onChange', () => {
    const onChange = vi.fn();

    createToggle(onChange);

    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('flips open/closed and notifies onChange on each call', () => {
    const onChange = vi.fn();
    const toggle = createToggle(onChange);

    toggle.toggle();
    expect(toggle.isOpen()).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith(true);

    toggle.toggle();
    expect(toggle.isOpen()).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith(false);
  });
});
