import type { ReactNode } from 'react';
import {
  Table as Root,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from 'vitrea-ui/table';

export type TableColumnsType<T> = Array<{
  key?: string;
  dataIndex?: keyof T | string;
  title?: ReactNode;
  width?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  render?: (value: any, row: T, index: number) => ReactNode;
}>;

export function Table<T extends object>({
  rowKey,
  columns,
  dataSource,
  loading,
  locale,
}: {
  rowKey: keyof T | string | ((row: T) => string);
  columns: TableColumnsType<T>;
  dataSource: T[];
  loading?: boolean;
  pagination?: false;
  size?: string;
  locale?: { emptyText?: ReactNode };
}) {
  const keyOf = (row: T, index: number) =>
    typeof rowKey === 'function' ? rowKey(row) : String((row as Record<string, unknown>)[rowKey as string] ?? index);
  return (
    <Root scrollable>
      <TableHeader sticky>
        <TableRow>
          {columns.map((column, index) => (
            <TableHead key={column.key ?? String(column.dataIndex ?? index)} style={{ width: column.width }}>
              {column.title}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading ? (
          <TableRow>
            <TableCell colSpan={columns.length} className="text-[var(--label-2)]">
              …
            </TableCell>
          </TableRow>
        ) : dataSource.length === 0 ? (
          <TableRow>
            <TableCell colSpan={columns.length} className="text-[var(--label-2)]">
              {locale?.emptyText ?? ''}
            </TableCell>
          </TableRow>
        ) : (
          dataSource.map((row, rowIndex) => (
            <TableRow key={keyOf(row, rowIndex)}>
              {columns.map((column, index) => {
                const value = column.dataIndex ? (row as Record<string, unknown>)[column.dataIndex as string] : undefined;
                return (
                  <TableCell key={column.key ?? String(column.dataIndex ?? index)}>
                    {column.render ? column.render(value, row, rowIndex) : (value as ReactNode)}
                  </TableCell>
                );
              })}
            </TableRow>
          ))
        )}
      </TableBody>
    </Root>
  );
}
