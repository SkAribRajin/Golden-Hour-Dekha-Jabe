import type { FormEvent } from 'react';
import { Link } from 'react-router';
import { useSignUp } from '../api/session.ts';
import { Button, Field, FormError, Select, TextInput } from '../components/controls.tsx';
import { BANKS } from '../lib/banks.ts';
import { EntryLayout } from './entry-layout.tsx';

export function SignUp() {
  const signUp = useSignUp();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (name: string) => String(form.get(name) ?? '');
    signUp.mutate({ name: read('name'), email: read('email'), password: read('password'), bank: read('bank') });
  };
  return (
    <EntryLayout>
      <h1 className="text-3xl">Sign up for your bank</h1>
      <p className="mt-2 text-muted">We approve every officer before the portal opens.</p>
      <form onSubmit={submit} className="mt-8 space-y-5">
        <Field label="Bank">
          <Select name="bank" required defaultValue="">
            <option value="" disabled>Choose your bank</option>
            {BANKS.map((bank) => <option key={bank.id} value={bank.id}>{bank.name}</option>)}
          </Select>
        </Field>
        <Field label="Your name"><TextInput name="name" autoComplete="name" minLength={2} maxLength={80} required /></Field>
        <Field label="Work email"><TextInput name="email" type="email" autoComplete="username" required /></Field>
        <Field label="Password" hint="At least 10 characters."><TextInput name="password" type="password" autoComplete="new-password" minLength={10} required /></Field>
        <FormError error={signUp.error} />
        <Button type="submit" className="w-full" disabled={signUp.isPending}>{signUp.isPending ? 'Sending…' : 'Ask for access'}</Button>
      </form>
      <p className="mt-8 text-muted">Already have an account? <Link to="/sign-in" className="text-text underline underline-offset-4">Sign in</Link></p>
    </EntryLayout>
  );
}
