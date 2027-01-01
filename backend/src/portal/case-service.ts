import type { CorrectionStore } from '../store/correction-store.ts';
import { CaseRecords, type CaseRecord } from './case-records.ts';
import { toCaseRow, toCaseView, toFreezeView, visibilityOf } from './case-view.ts';
import type { CaseRow, CaseView, FreezeView, RunView } from './shapes.ts';
import type { Viewer } from './visibility.ts';

const DECISIONS = { REPORT_THEFT: ['THEFT', 'NOT_THEFT'], RELEASE_FREEZE: ['RELEASE', 'KEEP'] };

/** Cases, freezes and runs as one viewer may see them. */
export class CaseService {
  private readonly records: CaseRecords;
  private readonly corrections: CorrectionStore;

  constructor(records: CaseRecords, corrections: CorrectionStore) {
    this.records = records;
    this.corrections = corrections;
  }

  runs(): Promise<RunView[]> {
    return this.records.runs();
  }

  async list(viewer: Viewer, runId?: number): Promise<CaseRow[]> {
    const [found, runs] = await Promise.all([this.records.find({ bank: viewer.bank, runId }), this.records.runs()]);
    return found.map((record) => toCaseRow(record, viewer, cityNow(record, runs)));
  }

  /** Null when the case does not exist or does not involve the viewer's bank. They can't tell which. */
  async open(viewer: Viewer, caseId: number): Promise<CaseView | null> {
    const [found, steps, runs, corrections] = await Promise.all([
      this.records.find({ bank: viewer.bank, caseId }), this.records.stepsOf(caseId), this.records.runs(), this.corrections.ofCase(caseId),
    ]);
    const record = found[0];
    if (!record) return null;
    const linked = await Promise.all(record.linkedCases.map(async (id) => (await this.records.find({ bank: null, caseId: id }))[0]));
    return {
      ...toCaseView(record, steps, linked.filter((other) => other !== undefined), viewer, cityNow(record, runs)),
      corrections: corrections.map(({ id, bank, writtenBy, was, shouldBe, why, at }) => ({
        id, bank, was, shouldBe, why, at: at.toISOString(), writtenBy: viewer.bank === null || viewer.bank === bank ? writtenBy : null,
      })),
    };
  }

  /** An officer says that a decision was wrong. The closed case stays as it is. Later, similar cases get this as advice. */
  async correct(officer: { bank: string; name: string }, caseId: number, shouldBe: string, why: string): Promise<boolean> {
    const record = (await this.records.find({ bank: officer.bank, caseId }))[0];
    const was = record?.judgement?.verdict;
    if (!record || !was || was === shouldBe || DECISIONS[record.kind].every((decision) => decision !== shouldBe)) return false;
    // Other banks will read this, so names and account numbers are taken out first.
    const safeWhy = visibilityOf(record, { bank: '' }).text(why);
    await this.corrections.add(caseId, { bank: officer.bank, writtenBy: officer.name, was, shouldBe, why: safeWhy });
    return true;
  }

  /** Freezes at the viewer's bank, or everywhere for the admin. */
  async freezes(viewer: Viewer, runId?: number): Promise<FreezeView[]> {
    const found = await this.records.find({ bank: viewer.bank, runId });
    return found.flatMap((record) => {
      const see = visibilityOf(record, viewer);
      return record.freezes.filter((freeze) => see.isOwnBank(freeze.bank)).map((freeze) => toFreezeView(freeze, record, see));
    });
  }
}

function cityNow(record: CaseRecord, runs: RunView[]): Date | null {
  const run = runs.find((other) => other.id === record.runId);
  return run?.status === 'RUNNING' && run.cityTime ? new Date(run.cityTime) : null;
}
