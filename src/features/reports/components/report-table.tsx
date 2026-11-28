import type { ReactNode } from "react";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export interface ReportColumn<T> {
  key: string;
  /** What the header shows: text, or a sort link. */
  header: ReactNode;
  /** The column's name as plain text: shown above each value when the table turns into cards on a phone. */
  label: string;
  cell: (row: T) => ReactNode;
  /** A number: right-aligned (on a wide screen) with digits of equal width, so a column lines up. */
  numeric?: boolean;
  /** The row's name (the first column): medium weight. */
  strong?: boolean;
}

/**
 * One report as a table. Wide screens: a real table with a screen-reader caption. Phones: each row becomes a small card (the
 * ordinary Table's stack-on-mobile), so nothing is cut off and the page never scrolls sideways.
 */
export function ReportTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  testId,
  empty,
}: {
  caption: string;
  columns: readonly ReportColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  testId: string;
  /** Shown instead of the table when there are no rows. */
  empty: string;
}) {
  if (rows.length === 0) {
    return (
      <p data-testid={`${testId}-empty`} className="rounded-lg border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
        {empty}
      </p>
    );
  }
  return (
    <div data-testid={testId}>
      <Table stackOnMobile>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column.key} className={cn(column.numeric && "md:text-end")}>
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={rowKey(row)}>
              {columns.map((column) => (
                <TableCell key={column.key} data-label={column.label} className={cn(column.numeric && "md:text-end tabular-nums", column.strong && "font-medium md:min-w-40 [overflow-wrap:break-word]")}>
                  {column.cell(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
