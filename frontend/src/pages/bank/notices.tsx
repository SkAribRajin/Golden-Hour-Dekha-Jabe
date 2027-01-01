import { useState, type FormEvent } from 'react';
import type { NoticeView } from '../../../../backend/src/portal/shapes.ts';
import { useNotices, useRemoveNotice, useSaveNotice } from '../../api/queries.ts';
import { ClioFace } from '../../components/clio.tsx';
import { Button, FormError } from '../../components/controls.tsx';
import { Dialog } from '../../components/dialog.tsx';
import { Empty, Loaded, PageHead, Section } from '../../components/page.tsx';
import { useArea } from '../../lib/area.tsx';
import { bankName } from '../../lib/banks.ts';
import { dateTime } from '../../lib/format.ts';

const LONGEST = 500;

export function NoticesPage() {
  const { person } = useArea();
  return (
    <>
      <PageHead title="Notices">Short messages from {bankName(person.bank)}, such as new opening hours.</PageHead>
      <div className="grid gap-10 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-10">
          <Section title="Add a notice"><NoticeForm replaces={null} /></Section>
          <Loaded size="part" query={useNotices()}>{(notices) => <NoticeLists notices={notices} />}</Loaded>
        </div>
        <aside className="flex h-fit gap-4 bg-panel p-5 cut">
          <ClioFace size={56} />
          <div className="space-y-2 text-sm"><p>I use your notices from the next answer on. If you replace or remove one, I follow the change at once.</p>
            <p className="text-muted">Notices only help to answer questions. They can never allow a freeze. Only the bank documents can.</p></div>
        </aside>
      </div>
    </>
  );
}

function NoticeForm({ replaces, onDone }: { replaces: NoticeView | null; onDone?: () => void }) {
  const [text, setText] = useState(replaces?.text ?? '');
  const save = useSaveNotice();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({ text, replaces: replaces?.id ?? null }, { onSuccess: () => { setText(''); onDone?.(); } });
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <textarea value={text} onChange={(event) => setText(event.target.value)} required minLength={3} maxLength={LONGEST} rows={3} aria-label="Notice"
        placeholder="On Thursday our branches close at 2 PM." className="w-full border border-line bg-panel px-3 py-2.5 placeholder:text-muted hover:border-muted focus:border-clio" />
      <FormError error={save.error} />
      <div className="flex items-center justify-between gap-4">
        <span className="font-mono text-sm text-muted">{text.length} of {LONGEST}</span>
        <Button type="submit" disabled={save.isPending || text.trim().length < 3}>{save.isPending ? 'Saving…' : replaces ? 'Replace notice' : 'Add notice'}</Button>
      </div>
      {save.isSuccess && !text && <p role="status" className="text-clio">Saved. Clio uses it from the next answer on.</p>}
    </form>
  );
}

function NoticeLists({ notices }: { notices: NoticeView[] }) {
  const inUse = notices.filter((notice) => notice.removedAt === null);
  const old = notices.filter((notice) => notice.removedAt !== null);
  return (
    <>
      <Section title="In use now">
        {inUse.length === 0 ? <Empty title="No notice in use">Clio answers from the bank documents alone.</Empty> : <ul className="divide-y divide-line">{inUse.map((notice) => <Notice key={notice.id} notice={notice} />)}</ul>}
      </Section>
      {old.length > 0 && (
        <Section title="Earlier notices" aside="No longer used">
          <ul className="space-y-4">{old.map((notice) => {
            const next = notices.find((other) => other.replaces === notice.id);
            return <li key={notice.id} className="text-muted"><p className="whitespace-pre-wrap">{notice.text}</p><p className="text-sm">{next ? 'Replaced' : 'Removed'} {dateTime(notice.removedAt)}</p></li>;
          })}</ul>
        </Section>
      )}
    </>
  );
}

function Notice({ notice }: { notice: NoticeView }) {
  const [open, setOpen] = useState<'replace' | 'remove' | null>(null);
  const remove = useRemoveNotice();
  const close = () => setOpen(null);
  return (
    <li className="flex flex-wrap items-start justify-between gap-4 py-4 first:pt-0">
      <div className="min-w-0 flex-1 basis-72"><p className="whitespace-pre-wrap">{notice.text}</p><p className="mt-1 text-sm text-muted">Notice {notice.id}, {notice.writtenBy ? `${notice.writtenBy}, ` : ''}{dateTime(notice.at)}</p></div>
      <div className="flex gap-2"><Button look="quiet" onClick={() => setOpen('replace')}>Replace</Button><Button look="quiet" onClick={() => setOpen('remove')}>Remove</Button></div>
      {open === 'replace' && <Dialog title="Replace this notice" onClose={close}><NoticeForm replaces={notice} onDone={close} /></Dialog>}
      {open === 'remove' && (
        <Dialog title="Remove this notice?" onClose={close}>
          <p className="border-l-2 border-line pl-3">{notice.text}</p>
          <p className="mt-4 text-muted">Clio stops using it from the next answer on.</p>
          <div className="mt-5 flex gap-2"><Button look="danger" disabled={remove.isPending} onClick={() => remove.mutate(notice.id)}>Remove notice</Button><Button look="quiet" onClick={close}>Cancel</Button></div>
          <div className="mt-4"><FormError error={remove.error} /></div>
        </Dialog>
      )}
    </li>
  );
}
