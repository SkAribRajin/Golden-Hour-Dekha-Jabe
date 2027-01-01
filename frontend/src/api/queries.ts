import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ActivityRow, BankRow, CaseRow, CaseView, CostView, DocumentView, Failure, FreezeView, NoticeView, Overview, PortalLogEntry, QuestionView, RunView,
} from '../../../backend/src/portal/shapes.ts';
import { useArea } from '../lib/area.tsx';
import { get, send } from './client.ts';

/** Asks again this often while the tab is visible, so new work appears by itself. */
const LIVE_MS = 3_000;

function useLive<T>(path: string | null, every: number | false = LIVE_MS) {
  return useQuery({ queryKey: ['data', path], queryFn: () => get<T>(path!), enabled: path !== null, refetchInterval: every });
}

export function useRuns() {
  return useLive<RunView[]>(`/${useArea().name}/runs`);
}

/** The run that the choice in the header stands for right now. */
export function useRun(): { run: RunView | null; runId: number | undefined; isReady: boolean } {
  const { runChoice } = useArea();
  const { data } = useRuns();
  if (runChoice === 'all') return { run: null, runId: undefined, isReady: true };
  const run = (runChoice === 'newest' ? data?.[0] : data?.find((other) => other.id === runChoice)) ?? null;
  return { run, runId: run?.id, isReady: data !== undefined };
}

/** The list holds the newest runs only, so a run that is missing from it ended long ago. */
export function useIsRunOver(runId: number): boolean {
  const { data } = useRuns();
  return data !== undefined && !data.some((run) => run.id === runId && run.status !== 'ENDED');
}

/** A list for the chosen run. It waits until we know which run that is. */
function useRunList<T>(path: string, filters: Record<string, string> = {}) {
  const { name } = useArea();
  const { runId, isReady } = useRun();
  const query = new URLSearchParams({ ...(runId ? { run: String(runId) } : {}), ...filters }).toString();
  return useLive<T>(isReady ? `/${name}/${path}${query ? `?${query}` : ''}` : null);
}

export const useCases = () => useRunList<CaseRow[]>('cases');
export const useFreezes = () => useRunList<FreezeView[]>('freezes');
export const useQuestions = () => useRunList<QuestionView[]>('questions');
export const useOverview = () => useRunList<Overview>('overview');
export const useFailures = () => useRunList<Failure[]>('failures');
export const useCosts = () => useRunList<CostView>('costs');
export const useActivity = (filters: Record<string, string>) => useRunList<ActivityRow[]>('activity', filters);

export const useCase = (id: string) => useLive<CaseView>(`/${useArea().name}/cases/${encodeURIComponent(id)}`);
export const useDocuments = () => useLive<DocumentView[]>(`/${useArea().name}/documents`, false);
export const useDocumentText = (id: string) => useLive<{ text: string }>(`/${useArea().name}/documents/${encodeURIComponent(id)}`, false);
export const useNotices = () => useLive<NoticeView[]>('/bank/notices', false);
export const useBanks = () => useLive<BankRow[]>('/admin/banks');
export const usePortalLog = () => useLive<PortalLogEntry[]>('/admin/log');

/** Sends a change, then reads everything on the screen again. */
function useChange<T>(change: (input: T) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: change, onSuccess: () => client.invalidateQueries({ queryKey: ['data'] }) });
}

export const useDecideOfficer = () => useChange((input: { id: number; status: 'ACTIVE' | 'REJECTED' }) => send('POST', `/admin/officers/${input.id}`, { status: input.status }));
export const useSetBankAccess = () => useChange((input: { bank: string; status: 'ACTIVE' | 'SUSPENDED' }) => send('POST', `/admin/banks/${input.bank}`, { status: input.status }));
export const useSaveNotice = () => useChange((input: { text: string; replaces: number | null }) => (
  input.replaces ? send('PUT', `/bank/notices/${input.replaces}`, { text: input.text }) : send('POST', '/bank/notices', { text: input.text })));
export const useRemoveNotice = () => useChange((id: number) => send('POST', `/bank/notices/${id}/remove`));
export const useCorrectCase = () => useChange((input: { caseId: number; shouldBe: string; why: string }) => (
  send('POST', `/bank/cases/${input.caseId}/corrections`, { shouldBe: input.shouldBe, why: input.why })));
export const useRemoveCorrection = () => useChange((id: number) => send('POST', `/bank/corrections/${id}/remove`));
