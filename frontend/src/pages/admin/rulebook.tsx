import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import type { RulebookEntry } from '../../../../backend/src/portal/shapes.ts';
import { useRulebook } from '../../api/queries.ts';
import { ClioFace } from '../../components/clio.tsx';
import { Button } from '../../components/controls.tsx';
import { DocumentLink } from '../../components/links.tsx';
import { Empty, Loaded, PageHead } from '../../components/page.tsx';
import { bankName } from '../../lib/banks.ts';
import { useGlider } from '../../lib/motion.ts';
import { RuleScene } from './rulebook-scene.tsx';
import { slidesOf, type Slide } from './rulebook-slides.ts';

export function RulebookPage() {
  return (
    <>
      <PageHead title="Rulebook">Each bank's freeze rules, what the system does about them, and what you can do when something goes wrong. No case waits for you.</PageHead>
      <Loaded query={useRulebook()}>{(entries) => <Rulebook entries={entries} />}</Loaded>
    </>
  );
}

function Rulebook({ entries }: { entries: RulebookEntry[] }) {
  const [bank, setBank] = useState(entries[0]!.bank);
  const { group, glider } = useGlider<HTMLDivElement>(bank);
  const { card } = entries.find((entry) => entry.bank === bank)!;
  return (
    <>
      <div ref={group} className="relative mb-5 flex flex-wrap gap-1" role="group" aria-label="Bank">
        <span ref={glider} hidden aria-hidden className="cut-sm pointer-events-none absolute origin-top-left bg-text" />
        {entries.map((entry) => (
          <button key={entry.bank} type="button" aria-pressed={entry.bank === bank} onClick={() => setBank(entry.bank)}
            className={`press cut-sm relative px-3 py-2 font-medium ${entry.bank === bank ? 'text-ink' : 'text-muted hover:bg-raised hover:text-text'}`}>{bankName(entry.bank)}</button>
        ))}
      </div>
      {card ? <Slides key={bank} bank={bank} slides={slidesOf(card)} /> : <Empty title="Clio has not read this bank's documents yet">Open this page again in a minute.</Empty>}
    </>
  );
}

function Slides({ bank, slides }: { bank: string; slides: Slide[] }) {
  const [index, setIndex] = useState(0);
  const [isPaused, setPaused] = useState(false);
  const slide = slides[index]!;
  const go = (by: number) => setIndex((index + by + slides.length) % slides.length);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowRight') go(1);
    if (event.key === 'ArrowLeft') go(-1);
  };
  return (
    <section aria-label={`Rules of ${bankName(bank)}`} onKeyDown={onKey} className="cut border border-line bg-panel">
      <div className="flex gap-1.5 px-5 pt-5 sm:px-8">
        {slides.map((one, position) => (
          <button key={one.id} type="button" onClick={() => setIndex(position)} aria-label={`Rule ${position + 1}: ${one.title}`} aria-current={position === index || undefined} className="flex-1 py-2">
            <span className="block h-1 overflow-hidden bg-line">
              {position < index && <span className="block h-full bg-clio" />}
              {position === index && <span className="slide-time block h-full bg-clio" data-paused={isPaused || undefined} onAnimationEnd={() => go(1)} />}
            </span>
          </button>
        ))}
      </div>
      <div key={slide.id} className="grid items-center gap-x-10 gap-y-6 px-5 py-6 sm:px-8 lg:min-h-[27rem] lg:grid-cols-[1.05fr_1fr]">
        <div className="mx-auto w-full max-w-xl"><RuleScene scene={slide.scene} /></div>
        <div className="animate-rise" aria-live={isPaused ? 'polite' : 'off'}>
          <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted">Rule {index + 1} of {slides.length} <DocumentLink id={slide.document} /></p>
          <h2 className="mt-1 text-3xl">{slide.title}</h2>
          <p className="mt-2 text-lg">{slide.rule}</p>
          {slide.quote && <blockquote className="mt-3 border-l-2 border-line pl-3 text-sm text-muted">“{slide.quote}”</blockquote>}
          <dl className="mt-5 space-y-4">
            <div className="flex gap-3"><ClioFace size={36} /><div><dt className="text-sm text-clio">What the system does</dt><dd>{slide.weDo}</dd></div></div>
            <div className="border-l-4 border-unsure bg-unsure/10 px-4 py-3"><dt className="text-sm text-unsure">What you can do</dt><dd>{slide.youDo}</dd></div>
          </dl>
        </div>
      </div>
      <div className="flex gap-2 border-t border-line px-5 py-4 sm:px-8">
        <Button look="quiet" onClick={() => go(-1)}><ChevronLeft size={18} aria-hidden /> Back</Button>
        <Button look="quiet" onClick={() => setPaused(!isPaused)}>{isPaused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}{isPaused ? 'Play' : 'Pause'}</Button>
        <Button onClick={() => go(1)}>Next <ChevronRight size={18} aria-hidden /></Button>
      </div>
    </section>
  );
}
