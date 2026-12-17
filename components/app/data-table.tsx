"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type PaginationState,
  type RowData,
  type SortingState,
} from "@tanstack/react-table";
import { Pagination } from "@/components/base/pagination/pagination";
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from "@/components/base/table/table";
import { ChevronSortDown, ChevronUpDownSmall } from "@/components/foundations/icons/chevrons";
import { useIsDesktop } from "@/lib/use-media";
import { cx } from "@/utils/cx";

export interface DataColumnMeta {
  align?: "start" | "end";
  className?: string;
}

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic, datetime: sortFn_datetime, text: sortFn_text },
  columnMeta: {} as DataColumnMeta,
});

type Features = typeof features;

export const columnHelper = <T extends RowData>() => createColumnHelper<Features, T>();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DataColumns<T extends RowData> = ColumnDef<Features, T, any>[];

export interface MobileRow {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
}

export interface DataTableProps<T extends RowData> {
  label: string;
  rows: T[];
  columns: DataColumns<T>;
  rowKey: (row: T) => string;
  mobile: (row: T) => MobileRow;
  rowHref?: (row: T) => string | undefined;
  empty?: ReactNode;
  defaultSort?: SortingState;
  pageSize?: number;
  size?: "sm" | "md";
  className?: string;
}

export function DataTable<T extends RowData>({
  label,
  rows,
  columns,
  rowKey,
  mobile,
  rowHref,
  empty,
  defaultSort = [],
  pageSize = 20,
  size = "md",
  className,
}: DataTableProps<T>) {
  const desktop = useIsDesktop();
  const [sorting, setSorting] = useState<SortingState>(defaultSort);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize });

  const table = useTable({
    features,
    columns,
    data: rows,
    getRowId: (row) => rowKey(row),
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    autoResetPageIndex: true,
  });

  if (rows.length === 0 && empty) return <>{empty}</>;

  const pageRows = table.getRowModel().rows;
  const pager = (
    <Pagination
      page={pagination.pageIndex + 1}
      totalPages={table.getPageCount()}
      onChange={(p) => table.setPageIndex(p - 1)}
      previousLabel="Sebelumnya"
      nextLabel="Berikutnya"
      aria-label="Halaman"
      className="pt-3"
    />
  );

  if (!desktop) {
    return (
      <div className={className}>
        <ul className="divide-y divide-separator-border overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default">
          {pageRows.map((row) => {
            const m = mobile(row.original);
            const href = rowHref?.(row.original);
            const body = (
              <>
                {m.leading}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="truncate text-body-medium text-text-primary">{m.title}</div>
                  {m.subtitle ? <div className="truncate text-body-2-regular text-text-secondary">{m.subtitle}</div> : null}
                </div>
                {m.trailing ? <div className="flex shrink-0 flex-col items-end gap-1 text-end">{m.trailing}</div> : null}
              </>
            );
            const cls = "flex min-h-14 w-full items-center gap-3 px-4 py-3 text-start outline-none";
            return (
              <li key={row.id}>
                {href ? (
                  <Link href={href} className={cx(cls, "transition-colors hover:bg-background-secondary-hover focus-visible:bg-background-secondary-hover")}>
                    {body}
                  </Link>
                ) : (
                  <div className={cls}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
        {pager}
      </div>
    );
  }

  const sorted = sorting[0];
  const headers = table.getHeaderGroups()[0]?.headers ?? [];

  return (
    <div className={className}>
      <div className="overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default">
        <Table
          aria-label={label}
          size={size}
          sortDescriptor={sorted ? { column: sorted.id, direction: sorted.desc ? "descending" : "ascending" } : undefined}
          onSortChange={(d) => setSorting([{ id: String(d.column), desc: d.direction === "descending" }])}
        >
          <TableHeader>
            {headers.map((header, i) => {
              const meta = header.column.columnDef.meta;
              const canSort = header.column.getCanSort();
              const dir = header.column.getIsSorted();
              return (
                <TableColumn
                  key={header.id}
                  id={header.column.id}
                  isRowHeader={i === 0}
                  allowsSorting={canSort}
                  className={cx(
                    meta?.align === "end" && "text-end",
                    canSort && "cursor-pointer select-none transition-colors hover:bg-background-secondary-hover hover:text-text-primary",
                    meta?.className,
                  )}
                >
                  <span className={cx("flex items-center gap-1", meta?.align === "end" && "flex-row-reverse justify-start")}>
                    <table.FlexRender header={header} />
                    {canSort ? (
                      dir ? (
                        <ChevronSortDown className={cx("size-4 shrink-0 text-foreground-icon-secondary", dir === "asc" && "rotate-180")} aria-hidden />
                      ) : (
                        <ChevronUpDownSmall className="size-4 shrink-0 text-foreground-icon-quaternary" aria-hidden />
                      )
                    ) : null}
                  </span>
                </TableColumn>
              );
            })}
          </TableHeader>
          <TableBody items={pageRows}>
            {(row) => (
              <TableRow id={row.id} href={rowHref?.(row.original)} className={cx(rowHref && "cursor-pointer hover:bg-background-secondary-hover")}>
                {row.getAllCells().map((cell) => {
                  const meta = cell.column.columnDef.meta;
                  return (
                    <TableCell key={cell.id} className={cx(meta?.align === "end" && "text-end tabular-nums", meta?.className)}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  );
                })}
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {pager}
    </div>
  );
}
