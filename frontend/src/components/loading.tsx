import { ClioWalking } from './clio-walking.tsx';

const SIZES = {
  /** The whole window, before the site opens. */
  screen: { clio: 132, frame: 'min-h-dvh justify-center px-8', track: 'max-w-xl', words: 'text-lg', bar: 'h-1.5' },
  /** The main part of a page. */
  page: { clio: 84, frame: 'min-h-[46dvh] justify-center', track: 'max-w-md', words: '', bar: 'h-1' },
  /** One section, or a window on top of the page. */
  part: { clio: 44, frame: 'py-4', track: 'max-w-56', words: 'text-sm', bar: 'h-0.5' },
};

/** Clio walks along the bar until the answer comes. Nobody knows how long that takes, so she starts again at the end. */
export function Loading({ size = 'page', children = 'Loading…' }: { size?: keyof typeof SIZES; children?: string }) {
  const { clio, frame, track, words, bar } = SIZES[size];
  return (
    <div role="status" className={`loading flex flex-col items-center ${frame}`}>
      <div className={`w-full ${track}`} aria-hidden>
        <div className="loading-walk" style={{ width: `calc(100% - ${Math.round(clio * 0.86)}px)` }}><ClioWalking height={clio} /></div>
        <div className={`overflow-hidden bg-raised ${bar}`}><div className="loading-bar h-full bg-clio" /></div>
      </div>
      <p className={`mt-3 text-muted ${words}`}>{children}</p>
    </div>
  );
}
