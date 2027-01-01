import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

/** The browser's own dialog: it traps the focus and closes with Escape. */
export function Dialog({ title, onClose, children, isWide = false }: { title: string; onClose: () => void; children: ReactNode; isWide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} aria-label={title} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => event.target === dialog.current && onClose()}
      className={`m-auto max-h-[86dvh] w-[calc(100%-2rem)] border border-line bg-panel text-text backdrop:bg-black/70 ${isWide ? 'max-w-3xl' : 'max-w-lg'}`}>
      <div className="sticky top-0 flex items-start justify-between gap-4 border-b border-line bg-panel px-6 py-4">
        <h2 className="text-xl">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="press -m-1 p-1 text-muted hover:text-text"><X size={22} /></button>
      </div>
      <div className="px-6 py-5">{children}</div>
    </dialog>
  );
}
