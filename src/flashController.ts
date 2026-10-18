export interface ClassListTarget {
  classList: {
    add(className: string): void;
    remove(className: string): void;
  };
}

export interface FlashController {
  trigger(): void;
}

/**
 * Adds `className` to `element` and removes it after `durationMs`.
 * Retriggering before expiry extends the duration instead of flickering.
 */
export function createFlashController(
  element: ClassListTarget,
  className: string,
  durationMs: number
): FlashController {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  return {
    trigger(): void {
      element.classList.add(className);
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
      timeoutId = setTimeout(() => {
        element.classList.remove(className);
      }, durationMs);
    },
  };
}
