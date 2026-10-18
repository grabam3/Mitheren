export interface Toggle {
  isOpen(): boolean;
  toggle(): void;
}

/**
 * A boolean open/closed toggle that reports its state to `onChange`,
 * including the initial state, so a caller can drive DOM updates from one place.
 */
export function createToggle(onChange: (isOpen: boolean) => void, initial: boolean = false): Toggle {
  let open = initial;
  onChange(open);

  return {
    isOpen: () => open,
    toggle: () => {
      open = !open;
      onChange(open);
    },
  };
}
