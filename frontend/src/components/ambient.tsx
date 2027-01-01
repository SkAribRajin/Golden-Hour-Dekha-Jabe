import { useEffect, useRef } from 'react';
import { hasMotion } from '../lib/motion.ts';

/** How much of the remaining way the glow covers in one frame. Small, so it drifts and never snaps. */
const LERP = 0.04;
const CLOSE_ENOUGH = 0.5;

/** A quiet layer behind the site: two slow lights, one that drifts toward the pointer, and a little grain against colour bands. */
export function Ambient() {
  const layer = useRef<HTMLDivElement>(null);
  const glow = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const place = { x: innerWidth * 0.65, y: innerHeight * 0.3 };
    const goal = { ...place };
    let frame = 0;
    const draw = () => { glow.current!.style.transform = `translate(${place.x}px, ${place.y}px)`; };
    const step = () => {
      place.x += (goal.x - place.x) * LERP;
      place.y += (goal.y - place.y) * LERP;
      draw();
      // Once it has arrived it costs nothing until the pointer moves again.
      frame = Math.hypot(goal.x - place.x, goal.y - place.y) > CLOSE_ENOUGH ? requestAnimationFrame(step) : 0;
    };
    const start = () => { if (!frame && !document.hidden && hasMotion()) frame = requestAnimationFrame(step); };
    const follow = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      goal.x = event.clientX;
      goal.y = event.clientY;
      start();
    };
    const rest = () => {
      layer.current!.toggleAttribute('data-paused', document.hidden);
      if (document.hidden) { cancelAnimationFrame(frame); frame = 0; } else start();
    };
    draw();
    addEventListener('pointermove', follow, { passive: true });
    document.addEventListener('visibilitychange', rest);
    return () => { cancelAnimationFrame(frame); removeEventListener('pointermove', follow); document.removeEventListener('visibilitychange', rest); };
  }, []);

  return (
    <div ref={layer} className="ambient" aria-hidden>
      <div className="ambient-light ambient-a" />
      <div className="ambient-light ambient-b" />
      <div ref={glow} className="ambient-pointer" />
      <div className="ambient-grain" />
    </div>
  );
}
