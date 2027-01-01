import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Person } from '../../../backend/src/portal/shapes.ts';
import { get, send } from './client.ts';

const SESSION_KEY = ['me'];
/** An approval or a suspension shows up within this time, without a refresh. */
const CHECK_EVERY_MS = 5_000;

export function useSession() {
  const { data, isPending, error } = useQuery({
    queryKey: SESSION_KEY,
    queryFn: () => get<{ person: Person | null }>('/me'),
    refetchInterval: (query) => (query.state.data?.person ? CHECK_EVERY_MS : false),
  });
  return { person: data?.person ?? null, isPending, error };
}

export interface SignUpForm { name: string; email: string; password: string; bank: string }

export function useSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (form: { email: string; password: string }) => send<{ person: Person | null }>('POST', '/sign-in', form),
    onSuccess: (answer) => client.setQueryData(SESSION_KEY, answer),
  });
}

/** Signs in right after signing up, so the officer lands on the waiting page. */
export function useSignUp() {
  const signIn = useSignIn();
  return useMutation({
    mutationFn: async (form: SignUpForm) => {
      await send('POST', '/sign-up', form);
      await signIn.mutateAsync({ email: form.email, password: form.password });
    },
  });
}

/** Clears everything we loaded, so the next person on this computer can't see it. */
export function useSignOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => send('POST', '/sign-out'),
    onSuccess: () => {
      client.clear();
      client.setQueryData(SESSION_KEY, { person: null });
    },
  });
}
