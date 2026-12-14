'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '../lib/utils';
import { ErrorState, LoadingState } from './states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  className?: string;
  render: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  data: readonly T[];
  rowKey: (row: T) => string;
  sortBy?: string;
  order?: 'asc' | 'desc';
  onSortChange?: (sortBy: string, order: 'asc' | 'desc') => void;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyState?: React.ReactNode;
  onRowClick?: (row: T) => void;
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  sortBy,
  order = 'desc',
  onSortChange,
  isLoading = false,
  error = null,
  onRetry,
  emptyState,
  onRowClick,
}: DataTableProps<T>) {
  if (isLoading) {
    return <LoadingState rows={5} />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }

  if (data.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  const handleSort = (columnKey: string) => {
    if (!onSortChange) {
      return;
    }
    const nextOrder: 'asc' | 'desc' =
      sortBy === columnKey && order === 'asc' ? 'desc' : 'asc';
    onSortChange(columnKey, nextOrder);
  };

  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((column) => {
            const isSorted = sortBy === column.key;
            return (
              <TableHead key={column.key} className={column.className}>
                {column.sortable && onSortChange ? (
                  <button
                    type="button"
                    onClick={() => handleSort(column.key)}
                    aria-sort={
                      isSorted ? (order === 'asc' ? 'ascending' : 'descending') : 'none'
                    }
                    className="inline-flex items-center gap-1.5 font-semibold text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span>{column.header}</span>
                    {isSorted ? (
                      order === 'asc' ? (
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                    )}
                  </button>
                ) : (
                  column.header
                )}
              </TableHead>
            );
          })}
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.length === 0 ? (
          <TableRow>
            <TableCell colSpan={columns.length} className="py-8 text-center text-text-secondary">
              No records found.
            </TableCell>
          </TableRow>
        ) : (
          data.map((row) => (
            <TableRow
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn(onRowClick ? 'cursor-pointer' : undefined)}
            >
              {columns.map((column) => (
                <TableCell key={column.key} className={column.className}>
                  {column.render(row)}
                </TableCell>
              ))}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
