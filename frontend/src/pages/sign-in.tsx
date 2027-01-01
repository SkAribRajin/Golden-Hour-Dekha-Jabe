import type { FormEvent } from 'react';
import { Link } from 'react-router';
import { useSignIn } from '../api/session.ts';
import { Button, Field, FormError, TextInput } from '../components/controls.tsx';
import { EntryLayout } from './entry-layout.tsx';

export function SignIn() {
  const signIn = useSignIn();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    signIn.mutate({ email: String(form.get('email')), password: String(form.get('password')) });
  };
  return (
    <EntryLayout>
      <h1 className="text-3xl">Sign in</h1>
      <p className="mt-2 text-muted">For bank fraud officers and the Golden Hour team.</p>
      <form onSubmit={submit} className="mt-8 space-y-5">
        <Field label="Email"><TextInput name="email" type="email" autoComplete="username" required autoFocus /></Field>
        <Field label="Password"><TextInput name="password" type="password" autoComplete="current-password" required /></Field>
        <FormError error={signIn.error} />
        <Button type="submit" className="w-full" disabled={signIn.isPending}>{signIn.isPending ? 'Signing in…' : 'Sign in'}</Button>
      </form>
      <p className="mt-8 text-muted">New here? <Link to="/sign-up" className="text-text underline underline-offset-4">Sign up for your bank</Link></p>
    </EntryLayout>
  );
}
