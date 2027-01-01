import { useLayoutEffect, useRef } from 'react';

interface Box { left: number; top: number; width: number; height: number }

/** The browser may shorten "220ms" to ".22s", so both are read. */
export function toMs(duration: string): number {
  const value = Number.parseFloat(duration);
  if (!Number.isFinite(value)) return 0;
  return duration.trim().endsWith('ms') ? value : value * 1000;
}

/** The styles that put an element at its new place, but make it look as if it is still at the old one. */
export function fromOldPlace(old: Box, now: Box): string {
  return `translate(${old.left - now.left}px, ${old.top - now.top}px) scale(${old.width / now.width}, ${old.height / now.height})`;
}

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name);
}

/** False when the person asked for less motion: then styles.css sets every duration to 0. */
export function hasMotion(): boolean {
  return toMs(token('--motion-base')) > 0;
}

/**
 * One marker that glides to the active tab. The marker gets its real size and place at once, and only its transform is animated.
 * `active` is the name of the active tab, which carries aria-current or aria-pressed.
 */
export function useGlider<Group extends HTMLElement>(active: string) {
  const group = useRef<Group>(null);
  const glider = useRef<HTMLSpanElement>(null);
  const last = useRef<Box | null>(null);

  useLayoutEffect(() => {
    const [element, marker] = [group.current, glider.current];
    if (!element || !marker) return;
    const place = (isMove: boolean) => {
      const tab = element.querySelector<HTMLElement>('[aria-current="page"], [aria-pressed="true"]');
      marker.hidden = !tab;
      if (!tab) return void (last.current = null);
      const now = { left: tab.offsetLeft, top: tab.offsetTop, width: tab.offsetWidth, height: tab.offsetHeight };
      for (const side of ['left', 'top', 'width', 'height'] as const) marker.style[side] = `${now[side]}px`;
      if (isMove && last.current && now.width > 0 && hasMotion()) {
        marker.animate([{ transform: fromOldPlace(last.current, now) }, { transform: 'none' }], { duration: toMs(token('--motion-base')), easing: token('--ease-standard') });
      }
      last.current = now;
    };
    place(true);
    // Fonts, counts and the window change the tabs' sizes. The marker follows without moving visibly.
    const sizes = new ResizeObserver(() => place(false));
    for (const child of element.children) if (child !== marker) sizes.observe(child);
    return () => sizes.disconnect();
  }, [active]);

  return { group, glider };
}
