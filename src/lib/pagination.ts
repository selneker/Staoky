export interface PageQuery {
  page?: number;
  pageSize?: number;
}

export interface Page<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export function pageArgs(query: PageQuery, maxPageSize = 100): { limit: number; offset: number; page: number; pageSize: number } {
  const page = Math.max(1, Math.trunc(query.page ?? 1));
  const pageSize = Math.min(maxPageSize, Math.max(1, Math.trunc(query.pageSize ?? 20)));
  return { limit: pageSize, offset: (page - 1) * pageSize, page, pageSize };
}

export function paginated<T>(data: T[], total: number, page: number, pageSize: number): Page<T> {
  return { data, meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } };
}
