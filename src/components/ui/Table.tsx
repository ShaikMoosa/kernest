import type { KeyboardEvent, ReactNode } from "react";

export interface Column<R> {
  key: string;
  label: string;
  cell: (row: R) => ReactNode;
  /** Any CSS width; columns without one share what is left. */
  width?: string;
  /** Numbers line up at the far side. */
  numeric?: boolean;
}

interface Props<R> {
  /** Names the table for screen readers. */
  label: string;
  columns: Column<R>[];
  rows: R[];
  rowKey: (row: R) => string;
  selected?: string;
  /** Makes rows selectable by click, Enter, Space and the up and down keys. */
  onSelect?: (key: string) => void;
}

export function Table<R>({ label, columns, rows, rowKey, selected, onSelect }: Props<R>) {
  // One row is in the Tab order: the selected one, else the first.
  const stop = rows.some((r) => rowKey(r) === selected) ? selected : rows[0] && rowKey(rows[0]);
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, key: string) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect?.(key);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = e.key === "ArrowUp" ? e.currentTarget.previousElementSibling : e.currentTarget.nextElementSibling;
      if (next instanceof HTMLElement) next.focus();
    }
  };
  return (
    <div className="ui-table-wrap">
      {/* A grid, so screen readers announce which row is selected. */}
      <table className="ui-table" role={onSelect ? "grid" : undefined} aria-label={label}>
        <thead>
          <tr>{columns.map((c) => <th key={c.key} className={c.numeric ? "num" : undefined} style={{ width: c.width }}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const key = rowKey(r);
            return (
              <tr key={key} className={key === selected ? "is-selected" : undefined} aria-selected={onSelect ? key === selected : undefined}
                tabIndex={onSelect ? (key === stop ? 0 : -1) : undefined}
                onClick={onSelect && (() => onSelect(key))} onKeyDown={onSelect && ((e) => onKey(e, key))}>
                {columns.map((c) => <td key={c.key} className={c.numeric ? "num" : undefined}>{c.numeric ? <bdi dir="ltr">{c.cell(r)}</bdi> : c.cell(r)}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
