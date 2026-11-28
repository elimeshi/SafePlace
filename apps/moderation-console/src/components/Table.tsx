import type { ReactNode } from "react";

/** Lab `.c-tablecard` + `.c-table`. Rows are composed by the caller (`<tr className="hl|mine">`). */
export function Table({ columns, children }: { columns: readonly ReactNode[]; children: ReactNode }) {
  return (
    <div className="c-tablecard">
      <table className="c-table">
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
