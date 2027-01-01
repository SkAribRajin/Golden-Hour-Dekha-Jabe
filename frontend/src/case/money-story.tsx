import { Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CaseView } from '../../../backend/src/portal/shapes.ts';
import { ClioFace } from '../components/clio.tsx';
import { Button } from '../components/controls.tsx';
import { time } from '../lib/format.ts';
import { plain } from '../lib/words.ts';
import { MoneyMap } from './money-map.tsx';
import { caseAt, momentsOf } from './replay.ts';

const MOMENT_MS = 1_100;

/** The money map, and a replay of how it came about. Without a replay it shows the case as it is now. */
export function MoneyStory({ view }: { view: CaseView }) {
  const [position, setPosition] = useState<number | null>(null);
  const [isPlaying, setPlaying] = useState(false);
  const moments = momentsOf(view);
  const last = moments.length - 1;
  const moment = position === null ? undefined : moments[position];

  useEffect(() => {
    if (!isPlaying || position === null) return;
    const timer = setTimeout(() => (position < last ? setPosition(position + 1) : setPlaying(false)), MOMENT_MS);
    return () => clearTimeout(timer);
  }, [isPlaying, position, last]);

  const playOrPause = () => {
    if (!isPlaying && (position === null || position >= last)) setPosition(0);
    setPlaying(!isPlaying);
  };
  const shown = moment ? caseAt(view, moment) : { moves: view.moves, stops: view.stops, step: null };
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button look="quiet" onClick={playOrPause}>{isPlaying ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}{isPlaying ? 'Pause' : position === null || position >= last ? 'Replay' : 'Play'}</Button>
        <input type="range" min={0} max={last} value={position ?? last} aria-label="Moment in the case" aria-valuetext={moment ? time(moment) : 'Now'} className="h-10 min-w-40 flex-1 accent-text"
          onChange={(event) => { setPlaying(false); setPosition(Number(event.target.value)); }} />
        {moment && <Button look="quiet" onClick={() => { setPlaying(false); setPosition(null); }}>Show the case now</Button>}
      </div>
      {moment && (
        <p className="mb-4 flex min-h-9 items-center gap-3" aria-live={isPlaying ? 'off' : 'polite'}>
          <span className="font-display text-2xl font-semibold tabular-nums">{time(moment)}</span>
          {shown.step?.actor === 'AI' && <ClioFace />}
          <span>{shown.step ? plain(shown.step.title) : 'The customer has not written yet'}</span>
        </p>
      )}
      <MoneyMap stops={shown.stops} moves={shown.moves} allMoves={view.moves} />
    </>
  );
}
