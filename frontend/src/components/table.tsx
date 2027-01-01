import type { ReactNode } from 'react';

export interface Column { label: string; isNumber?: boolean; /** Left out on a phone. */ isExtra?: boolean }

/** The plain table used by every list except the case list. */
export function Table({ columns, rows }: { columns: Column[]; rows: { key: string | number; cells: ReactNode[] }[] }) {
  const look = ({ isNumber, isExtra }: Column) => `py-2.5 pr-4 last:pr-0 ${isNumber ? 'text-right font-mono whitespace-nowrap' : ''} ${isExtra ? 'hidden md:table-cell' : ''}`;
  return (
    <table className="w-full text-left">
      <thead className="border-y border-line text-sm text-muted">
        <tr>{columns.map((column) => <th key={column.label} className={`${look(column)} font-sans font-medium`}>{column.label}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map(({ key, cells }) => (
          <tr key={key} className="border-b border-line align-top hover:bg-panel">{cells.map((cell, index) => <td key={columns[index]!.label} className={look(columns[index]!)}>{cell}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}
