import { CaseRecords, type CaseRecord } from './case-records.ts';
import { toCaseRow, toCaseView, toFreezeView, visibilityOf } from './case-view.ts';
import type { CaseRow, CaseView, FreezeView, RunView } from './shapes.ts';
import type { Viewer } from './visibility.ts';

/** Cases, freezes and runs as one viewer may see them. */
export class CaseService {
  private readonly records: CaseRecords;

  constructor(records: CaseRecords) {
    this.records = records;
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
    const [found, steps, runs] = await Promise.all([
      this.records.find({ bank: viewer.bank, caseId }), this.records.stepsOf(caseId), this.records.runs(),
    ]);
    const record = found[0];
    if (!record) return null;
    const linked = await Promise.all(record.linkedCases.map(async (id) => (await this.records.find({ bank: null, caseId: id }))[0]));
    return toCaseView(record, steps, linked.filter((other) => other !== undefined), viewer, cityNow(record, runs));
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
