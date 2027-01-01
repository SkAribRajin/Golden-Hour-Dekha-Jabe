import { useFreezes } from '../../api/queries.ts';
import { FreezeTag } from '../../components/freeze-tag.tsx';
import { CaseLink, DocumentLink } from '../../components/links.tsx';
import { Empty, Loaded, PageHead } from '../../components/page.tsx';
import { Table } from '../../components/table.tsx';
import { taka, time } from '../../lib/format.ts';

export function FreezesPage() {
  return (
    <>
      <PageHead title="Freezes">Money held in accounts at your bank, and the document that allowed each freeze.</PageHead>
      <Loaded query={useFreezes()}>
        {(freezes) => (freezes.length === 0 ? <Empty title="No freezes at your bank in this run">When Clio asks your bank to hold stolen money, it appears here.</Empty> : (
          <Table columns={[{ label: 'Account' }, { label: 'Amount', isNumber: true }, { label: 'Status' }, { label: 'Kind', isExtra: true }, { label: 'Allowed by', isExtra: true }, { label: 'Case' }]}
            rows={freezes.map((freeze) => ({
              key: `${freeze.run}-${freeze.caseId}-${freeze.id}`,
              cells: [
                <span className="font-mono">{freeze.account}</span>, taka(freeze.amount), <FreezeTag status={freeze.status} />,
                `${freeze.kind === 'PERMANENT' ? 'Permanent' : 'Temporary'}${freeze.expiresAt && freeze.status === 'ACTIVE' ? `, ends ${time(freeze.expiresAt)}` : ''}`,
                <DocumentLink id={freeze.document} />, <><CaseLink id={freeze.caseId} />, {freeze.run}</>,
              ],
            }))} />
        ))}
      </Loaded>
    </>
  );
}
