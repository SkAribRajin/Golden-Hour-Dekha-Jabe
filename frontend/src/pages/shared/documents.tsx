import { Lock } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import type { DocumentView } from '../../../../backend/src/portal/shapes.ts';
import { ApiError } from '../../api/client.ts';
import { useDocuments, useDocumentText } from '../../api/queries.ts';
import { TextInput } from '../../components/controls.tsx';
import { Dialog } from '../../components/dialog.tsx';
import { Empty, Loaded, PageHead } from '../../components/page.tsx';
import { DocumentText } from '../../components/document-text.tsx';
import { Table } from '../../components/table.tsx';
import { Tag } from '../../components/tag.tsx';
import { bankName, canMakeRules } from '../../lib/banks.ts';
import { date } from '../../lib/format.ts';

const STATE: Record<DocumentView['state'], string> = { IN_FORCE: 'In force', NOT_YET: 'Not in force yet', REPLACED: 'Replaced', WITHDRAWN: 'Withdrawn' };

export function DocumentsPage() {
  const [params, setParams] = useSearchParams();
  const openId = params.get('open');
  return (
    <>
      <PageHead title="Documents" aside={<span className="flex items-center gap-2 text-muted"><Lock size={16} aria-hidden /> Read only</span>}>
        The bank documents that Clio reads. Only rules from a bank or the City Banking Office can allow a freeze.
      </PageHead>
      <Loaded query={useDocuments()}>
        {(documents) => (
          <>
            <DocumentTable documents={documents} onOpen={(id) => setParams({ open: id })} />
            {openId && <OpenDocument id={openId} document={documents.find((other) => other.id === openId)} onClose={() => setParams({})} />}
          </>
        )}
      </Loaded>
    </>
  );
}

function DocumentTable({ documents, onOpen }: { documents: DocumentView[]; onOpen: (id: string) => void }) {
  const [words, setWords] = useState('');
  const shown = documents.filter((document) => `${document.id} ${document.title} ${bankName(document.issuer)}`.toLowerCase().includes(words.toLowerCase().trim()));
  return (
    <>
      <div className="mb-4 max-w-md"><TextInput type="search" value={words} onChange={(event) => setWords(event.target.value)} placeholder="Search by id, title or issuer" aria-label="Search documents" /></div>
      {shown.length === 0 ? <Empty title="No document matches" /> : (
        <Table columns={[{ label: 'Document' }, { label: 'Issuer', isExtra: true }, { label: 'From', isExtra: true }, { label: 'Status' }]}
          rows={shown.map((document) => ({
            key: document.id,
            cells: [
              <button type="button" onClick={() => onOpen(document.id)} className="text-left"><span className="mr-3 font-mono text-sm text-muted">{document.id}</span><span className="underline decoration-line underline-offset-4 hover:decoration-clio">{document.title}</span></button>,
              bankName(document.issuer), <span className="whitespace-nowrap">{date(document.effective)}</span>,
              <>{canMakeRules(document.issuer) ? <Tag tone={document.state === 'NOT_YET' ? 'unsure' : 'plain'}>{STATE[document.state]}</Tag>
                : <><Tag tone="urgent">Not a valid rule</Tag><span className="mt-1 block text-sm text-muted">This issuer can't make rules, so Clio ignores it</span></>}{document.note && <span className="mt-1 block text-sm text-muted">{document.note}</span>}</>,
            ],
          }))} />
      )}
    </>
  );
}

function OpenDocument({ id, document, onClose }: { id: string; document: DocumentView | undefined; onClose: () => void }) {
  const text = useDocumentText(id);
  const isAnotherBanks = text.error instanceof ApiError && text.error.status === 404;
  return (
    <Dialog title={document?.title ?? id} onClose={onClose} isWide>
      {document && <p className="mb-4 text-sm text-muted"><span className="font-mono">{id}</span>, {bankName(document.issuer)}, dated {date(document.effective)}</p>}
      {document && !canMakeRules(document.issuer) && <p className="mb-4 border-l-4 border-urgent bg-urgent/10 px-4 py-2">Not a valid rule. {bankName(document.issuer)} can't make rules for banks, so Clio ignores this document.</p>}
      {isAnotherBanks ? <p>This document belongs to another bank, so only that bank can read it.</p>
        : <Loaded size="part" query={text}>{(answer) => <DocumentText text={answer.text} />}</Loaded>}
    </Dialog>
  );
}
