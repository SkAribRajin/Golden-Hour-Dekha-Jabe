import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

const BUTTON_LOOK = {
  main: 'bg-text text-ink hover:bg-white',
  quiet: 'bg-raised text-text hover:bg-line',
  danger: 'bg-tab text-white hover:bg-[#cf3a3c]',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { look?: keyof typeof BUTTON_LOOK }

export function Button({ look = 'main', className = '', type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} {...rest}
      className={`cut-sm inline-flex min-h-10 items-center justify-center gap-2 px-4 py-2 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON_LOOK[look]} ${className}`} />
  );
}

const INPUT = 'w-full border border-line bg-panel px-3 py-2.5 text-text placeholder:text-muted hover:border-muted focus:border-clio';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-sm text-muted">{hint}</span>}
    </label>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={INPUT} />;
}

export function Select({ className = '', ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...rest} className={`${INPUT} ${className}`} />;
}

export function FormError({ error }: { error: Error | null }) {
  if (!error) return null;
  return <p role="alert" className="border-l-2 border-urgent bg-urgent/10 px-3 py-2 text-urgent">{error.message}</p>;
}
