import { useRun, useRuns } from '../api/queries.ts';
import { useArea, type RunChoice } from '../lib/area.tsx';
import { minutesBetween, time } from '../lib/format.ts';

/** A run lasts a little over an hour in the city. */
const TICKS = 66;

/** The city's clock as a ruler. It fills up as the run's time passes. */
export function RunClock() {
  const { runChoice, chooseRun } = useArea();
  const { data: runs = [] } = useRuns();
  const { run } = useRun();
  const isRunning = run?.status === 'RUNNING';
  const minutesLeft = isRunning && run.cityTime && run.endsAt ? Math.max(0, minutesBetween(run.cityTime, run.endsAt)) : 0;
  const passed = isRunning ? Math.max(0, TICKS - minutesLeft) : run ? TICKS : 0;
  const words = !run ? (runChoice === 'all' ? 'Every run together' : 'No run yet')
    : isRunning ? `${time(run.cityTime)} city time, ${minutesLeft} min left` : run.status === 'JOINING' ? 'Banks are connecting' : `Ended at ${time(run.endsAt)} city time`;
  return (
    <div className="flex items-stretch bg-raised cut-sm">
      <label className="flex items-center border-r border-line">
        <span className="sr-only">Run</span>
        <select value={runChoice} onChange={(event) => chooseRun(toChoice(event.target.value))} className="h-full max-w-40 bg-raised sm:max-w-none py-2 pr-1 pl-3 font-mono text-sm">
          <option value="newest">Newest run{runs[0] ? ` (${runs[0].name})` : ''}</option>
          <option value="all">All runs</option>
          {runs.map((other) => <option key={other.id} value={other.id}>{other.name}, our no. {other.id}{other.status === 'RUNNING' ? ', live' : ''}</option>)}
        </select>
      </label>
      <div className="flex min-w-0 flex-col justify-center gap-1 px-3 py-1.5">
        <svg viewBox={`0 0 ${TICKS * 4} 10`} className="hidden h-2.5 w-66 sm:block" aria-hidden>
          {Array.from({ length: TICKS }, (_, index) => (
            <rect key={index} x={index * 4} y={index % 10 === 0 ? 0 : 3} width="1.4" height={index % 10 === 0 ? 10 : 7}
              fill={index < passed ? (isRunning ? 'var(--color-unsure)' : 'var(--color-muted)') : 'var(--color-line)'} />
          ))}
        </svg>
        <span className="font-mono text-xs whitespace-nowrap">{words}</span>
      </div>
    </div>
  );
}

function toChoice(value: string): RunChoice {
  return value === 'newest' || value === 'all' ? value : Number(value);
}
