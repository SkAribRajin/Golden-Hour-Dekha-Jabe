import { FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useArea } from '../lib/area.tsx';

export function CaseLink({ id, children }: { id: number; children?: ReactNode }) {
  return <Link to={`/${useArea().name}/cases/${id}`} className="underline decoration-line underline-offset-4 hover:decoration-clio">{children ?? `Case ${id}`}</Link>;
}

/** A bank document. Its text opens on the documents page. */
export function DocumentLink({ id }: { id: string }) {
  return (
    <Link to={`/${useArea().name}/documents?open=${encodeURIComponent(id)}`} className="inline-flex items-center gap-1 font-mono text-sm underline decoration-line underline-offset-4 hover:decoration-clio">
      <FileText size={14} aria-hidden />{id}
    </Link>
  );
}

/** Notices answer questions too, but they have no page of their own. */
export function SourceLink({ id }: { id: string }) {
  return id.startsWith('NOTICE-') ? <span className="text-sm">your notice {id.slice(7)}</span> : <DocumentLink id={id} />;
}
