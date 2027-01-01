import { useState, type FormEvent } from 'react';
import type { CaseView } from '../../../backend/src/portal/shapes.ts';
import { useCorrectCase, useRemoveCorrection } from '../api/queries.ts';
import { Button, Field, FormError, Select } from '../components/controls.tsx';
import { Dialog } from '../components/dialog.tsx';
import { useArea } from '../lib/area.tsx';
import { bankName } from '../lib/banks.ts';
import { dateTime } from '../lib/format.ts';
import { verdict } from '../lib/words.ts';

const CHOICES = { REPORT_THEFT: ['THEFT', 'NOT_THEFT'], RELEASE_FREEZE: ['RELEASE', 'KEEP'] };

/** An officer can say that a decision was wrong. Clio gets this as advice in later, similar cases. */
export function Corrections({ view }: { view: CaseView }) {
  const [isOpen, setOpen] = useState(false);
  const { name, person } = useArea();
  const remove = useRemoveCorrection();
  return (
    <div className="mt-5">
      {view.corrections.map((correction) => (
        <div key={correction.id} className="mb-3 border border-line px-4 py-3">
          <p className="font-medium">Correction {correction.id} by {bankName(correction.bank)}: {verdict(correction.shouldBe).toLowerCase()}</p>
          <p>{correction.why}</p>
          <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-muted">
            {correction.writtenBy && `${correction.writtenBy}, `}{dateTime(correction.at)}
            {name === 'bank' && correction.bank === person.bank && <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(correction.id)} className="text-text underline underline-offset-4">Take it back</button>}
          </p>
        </div>
      ))}
      <FormError error={remove.error} />
      {name === 'bank' && <Button look="quiet" onClick={() => setOpen(true)}>This decision is wrong</Button>}
      {isOpen && <CorrectionForm view={view} onClose={() => setOpen(false)} />}
    </div>
  );
}

function CorrectionForm({ view, onClose }: { view: CaseView; onClose: () => void }) {
  const correct = useCorrectCase();
  const choices = CHOICES[view.kind].filter((choice) => choice !== view.verdict);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    correct.mutate({ caseId: view.id, shouldBe: String(form.get('shouldBe')), why: String(form.get('why')) }, { onSuccess: onClose });
  };
  return (
    <Dialog title="Correct this decision" onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <p className="text-muted">This case stays as it is. In later, similar cases Clio reads your correction as advice and shows that it was used. It never allows a freeze by itself.</p>
        <Field label="What is right"><Select name="shouldBe">{choices.map((choice) => <option key={choice} value={choice}>{verdict(choice)}</option>)}</Select></Field>
        <Field label="Why" hint="10 to 400 characters. Names and account numbers are taken out, because other banks can read it.">
          <textarea name="why" required minLength={10} maxLength={400} rows={4} className="w-full border border-line bg-ink px-3 py-2.5" />
        </Field>
        <FormError error={correct.error} />
        <Button type="submit" disabled={correct.isPending}>{correct.isPending ? 'Saving…' : 'Save correction'}</Button>
      </form>
    </Dialog>
  );
}
