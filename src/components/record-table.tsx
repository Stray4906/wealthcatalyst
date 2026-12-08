import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/kpi";
import { formatISODate, todayISO } from "@/lib/format";
import { useDeleteRow, useUpsertRow } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace-context";

export type Field = {
  name: string;
  label: string;
  type: "text" | "number" | "date" | "select" | "textarea";
  options?: { value: string; label: string }[];
  required?: boolean;
  placeholder?: string;
  min?: number;
  max?: number;
  email?: boolean;
};

export type Row = Record<string, unknown> & { id: string };

export type ColumnDef<T extends Row> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  className?: string;
  sortValue?: (row: T) => string | number | null | undefined;
};

export type RowAction<T extends Row> = {
  id: string;
  label: string;
  icon?: LucideIcon;
  onClick: (row: T) => void | Promise<void>;
  visible?: (row: T) => boolean;
  disabled?: (row: T) => boolean;
  className?: string;
};

type TableName =
  "incomes" | "expenses" | "invoices" | "customers" | "suppliers" | "inventory_items";

const ALL_CATEGORIES = "__all__";
const PAGE_SIZE_OPTIONS = [10, 15, 25, 50] as const;

function buildZodSchema(fields: Field[]) {
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const field of fields) {
    if (field.type === "number") {
      shape[field.name] = z.unknown().transform((val, ctx) => {
        const raw = val === null || val === undefined ? "" : String(val).trim();
        if (raw === "") {
          if (field.required) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} is required`,
            });
            return z.NEVER;
          }
          return null;
        }
        const num = Number(raw);
        if (!Number.isFinite(num)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${field.label} must be a valid number`,
          });
          return z.NEVER;
        }
        if (field.min !== undefined && num < field.min) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
              field.min > 0
                ? `${field.label} must be at least ${field.min}`
                : `${field.label} cannot be negative`,
          });
          return z.NEVER;
        }
        if (field.max !== undefined && num > field.max) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${field.label} must be at most ${field.max}`,
          });
          return z.NEVER;
        }
        return num;
      });
    } else if (field.type === "date") {
      shape[field.name] = z.unknown().transform((val, ctx) => {
        const raw = val === null || val === undefined ? "" : String(val).trim();
        if (raw === "") {
          if (field.required) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} is required`,
            });
            return z.NEVER;
          }
          return null;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${field.label} must be a valid date`,
          });
          return z.NEVER;
        }
        return raw;
      });
    } else {
      const checkEmail = field.email || field.name === "email";
      shape[field.name] = z.unknown().transform((val, ctx) => {
        const raw = val === null || val === undefined ? "" : String(val).trim();
        if (raw === "") {
          if (field.required) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `${field.label} is required`,
            });
            return z.NEVER;
          }
          return null;
        }
        if (checkEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Enter a valid ${field.label.toLowerCase()}`,
          });
          return z.NEVER;
        }
        return raw;
      });
    }
  }

  return z.object(shape);
}

function readAccessor<T extends Row>(
  row: T,
  accessor?: keyof T | ((row: T) => string | null | undefined),
): string {
  if (!accessor) return "";
  const val = typeof accessor === "function" ? accessor(row) : row[accessor];
  return val === null || val === undefined ? "" : String(val);
}

export function RecordTable<T extends Row>({
  table,
  fields,
  rows,
  loading,
  columns,
  searchKeys,
  emptyTitle,
  emptyDescription,
  addLabel,
  defaults,
  toolbar,
  readOnly,
  dateKey,
  dateLabel = "Date",
  categoryKey,
  categoryLabel = "Category",
  categoryOptions,
  rowActions,
  onRowClick,
  rowClassName,
  filterExtra,
  pageSize: initialPageSize = 15,
  getRowLabel,
  initialQuery,
  initialCategory,
}: {
  table: TableName;
  fields: Field[];
  rows: T[];
  loading?: boolean;
  columns: ColumnDef<T>[];
  searchKeys: (keyof T)[];
  emptyTitle: string;
  emptyDescription: string;
  addLabel: string;
  defaults?: Record<string, unknown>;
  toolbar?: ReactNode;
  readOnly?: boolean;
  dateKey?: keyof T | ((row: T) => string | null | undefined);
  dateLabel?: string;
  categoryKey?: keyof T | ((row: T) => string | null | undefined);
  categoryLabel?: string;
  categoryOptions?: string[];
  rowActions?: ((row: T) => ReactNode) | RowAction<T>[];
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
  filterExtra?: ReactNode;
  pageSize?: number;
  getRowLabel?: (row: T) => string;
  initialQuery?: string | undefined;
  initialCategory?: string | undefined;
}) {
  const [query, setQuery] = useState(initialQuery ?? "");
  const [categoryFilter, setCategoryFilter] = useState<string>(initialCategory ?? ALL_CATEGORIES);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  useEffect(() => {
    if (initialQuery !== undefined) {
      setQuery(initialQuery);
      setPage(1);
    }
  }, [initialQuery]);

  useEffect(() => {
    if (initialCategory !== undefined) {
      setCategoryFilter(initialCategory || ALL_CATEGORIES);
      setPage(1);
    }
  }, [initialCategory]);

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<T | null>(null);

  const { canWrite } = useWorkspace();
  const isReadOnly = readOnly ?? !canWrite;
  const upsert = useUpsertRow(table);
  const remove = useDeleteRow(table);

  const schema = useMemo(() => buildZodSchema(fields), [fields]);

  const derivedCategories = useMemo(() => {
    if (!categoryKey) return [];
    if (categoryOptions && categoryOptions.length > 0) return categoryOptions;
    const values = new Set<string>();
    for (const row of rows) {
      const val = readAccessor(row, categoryKey).trim();
      if (val) values.add(val);
    }
    return Array.from(values).sort((a, b) => a.localeCompare(b));
  }, [categoryKey, categoryOptions, rows]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!categoryKey) return counts;
    for (const row of rows) {
      const val = readAccessor(row, categoryKey).trim().toLowerCase();
      if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    return counts;
  }, [categoryKey, rows]);

  const chipCategories = useMemo(() => {
    if (!categoryKey || derivedCategories.length === 0) return [];
    if (derivedCategories.length <= 8) return derivedCategories;
    const withCounts = derivedCategories
      .map((cat) => ({
        cat,
        count: categoryCounts.get(cat.toLowerCase()) ?? 0,
      }))
      .filter((item) => item.count > 0 || item.cat.toLowerCase() === categoryFilter.toLowerCase())
      .sort((a, b) => b.count - a.count || a.cat.localeCompare(b.cat));
    const top = withCounts.slice(0, 6).map((item) => item.cat);
    if (
      categoryFilter !== ALL_CATEGORIES &&
      !top.some((c) => c.toLowerCase() === categoryFilter.toLowerCase())
    ) {
      top.unshift(categoryFilter);
    }
    return top;
  }, [categoryKey, derivedCategories, categoryCounts, categoryFilter]);

  const datePresets = useMemo(() => {
    if (!dateKey) return [];
    const now = new Date();
    const today = todayISO();
    const d30 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    const d90 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 89);
    const ytd = new Date(now.getFullYear(), 0, 1);
    return [
      { id: "30d", label: "Last 30d", from: formatISODate(d30), to: today },
      { id: "90d", label: "Last 90d", from: formatISODate(d90), to: today },
      { id: "ytd", label: "This year", from: formatISODate(ytd), to: today },
    ];
  }, [dateKey]);

  const hasActiveFilters = Boolean(
    query.trim() || categoryFilter !== ALL_CATEGORIES || dateFrom || dateTo,
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (q) {
        const matchesSearch = searchKeys.some((key) =>
          String(row[key] ?? "")
            .toLowerCase()
            .includes(q),
        );
        if (!matchesSearch) return false;
      }

      if (categoryKey && categoryFilter !== ALL_CATEGORIES) {
        const cat = readAccessor(row, categoryKey);
        if (cat.toLowerCase() !== categoryFilter.toLowerCase()) return false;
      }

      if (dateKey && (dateFrom || dateTo)) {
        const iso = readAccessor(row, dateKey).slice(0, 10);
        if (!iso) return false;
        if (dateFrom && iso < dateFrom) return false;
        if (dateTo && iso > dateTo) return false;
      }

      return true;
    });
  }, [rows, query, searchKeys, categoryKey, categoryFilter, dateKey, dateFrom, dateTo]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sortValue) return filtered;
    const getter = col.sortValue;
    const mult = sort.dir === "asc" ? 1 : -1;

    return [...filtered].sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      if (va === null || va === undefined || va === "") return 1;
      if (vb === null || vb === undefined || vb === "") return -1;
      if (typeof va === "number" && typeof vb === "number") {
        return (va - vb) * mult;
      }
      return String(va).localeCompare(String(vb), undefined, { numeric: true }) * mult;
    });
  }, [filtered, sort, columns]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const pagedRows = sorted.slice(startIndex, startIndex + pageSize);

  function clearFilters() {
    setQuery("");
    setCategoryFilter(ALL_CATEGORIES);
    setDateFrom("");
    setDateTo("");
    setPage(1);
  }

  function toggleSort(key: string) {
    setPage(1);
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: "asc" };
      if (prev.dir === "asc") return { key, dir: "desc" };
      return null;
    });
  }

  function startCreate() {
    const base: Record<string, unknown> = { ...defaults };
    fields.forEach((f) => {
      if (base[f.name] === undefined) base[f.name] = f.type === "number" ? 0 : "";
    });
    setDraft(base);
    setFieldErrors({});
    setOpen(true);
  }

  function startEdit(row: T) {
    const base: Record<string, unknown> = { id: row.id };
    fields.forEach((f) => {
      base[f.name] = row[f.name] ?? (f.type === "number" ? 0 : "");
    });
    setDraft(base);
    setFieldErrors({});
    setOpen(true);
  }

  function updateDraftField(name: string, value: unknown) {
    setDraft((d) => ({ ...d, [name]: value }));
    setFieldErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  }

  async function save() {
    const parsed = schema.safeParse(draft);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      const firstMessage = parsed.error.issues[0]?.message ?? "Check highlighted fields";
      toast.error(firstMessage);
      return;
    }

    const payload: Record<string, unknown> = {
      ...(draft["id"] ? { id: draft["id"] } : {}),
      ...parsed.data,
    };

    try {
      await upsert.mutateAsync(payload);
      toast.success(draft["id"] ? "Record updated" : "Record added");
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save record");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      await remove.mutateAsync(target.id);
      toast.success("Record deleted");
      setDeleteTarget(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete record");
    }
  }

  function describeRow(row: T): string {
    if (getRowLabel) return getRowLabel(row);
    for (const key of searchKeys) {
      const val = row[key];
      if (val !== null && val !== undefined && String(val).trim() !== "") {
        return String(val);
      }
    }
    return "this record";
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search records"
            className="pl-9"
          />
        </div>

        {categoryKey && derivedCategories.length > 0 && (
          <Select
            value={categoryFilter}
            onValueChange={(value) => {
              setCategoryFilter(value);
              setPage(1);
            }}
          >
            <SelectTrigger
              aria-label={`Filter by ${categoryLabel.toLowerCase()}`}
              className="w-full sm:w-[170px]"
            >
              <SelectValue placeholder={`All ${categoryLabel}`} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_CATEGORIES}>All {categoryLabel}</SelectItem>
              {derivedCategories.map((cat) => (
                <SelectItem key={cat} value={cat} className="capitalize">
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {dateKey && (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              aria-label={`${dateLabel} from`}
              title={`${dateLabel} from`}
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="w-[142px] text-xs"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <Input
              type="date"
              aria-label={`${dateLabel} to`}
              title={`${dateLabel} to`}
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="w-[142px] text-xs"
            />
          </div>
        )}

        {hasActiveFilters && (
          <Button type="button" variant="ghost" size="sm" onClick={clearFilters} className="gap-1">
            <X className="size-3.5" /> Reset
          </Button>
        )}

        {toolbar}
        {isReadOnly ? (
          <Badge variant="outline" className="text-xs text-muted-foreground">
            Read-only audit access
          </Badge>
        ) : (
          <Button onClick={startCreate} className="gap-2">
            <Plus className="size-4" /> {addLabel}
          </Button>
        )}
      </div>

      {(chipCategories.length > 0 || datePresets.length > 0 || filterExtra) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chipCategories.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter(ALL_CATEGORIES);
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                  categoryFilter === ALL_CATEGORIES
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
              >
                <span>All {categoryLabel}</span>
                <span className="num text-[10px] opacity-75">{rows.length}</span>
              </button>
              {chipCategories.map((cat) => {
                const count = categoryCounts.get(cat.toLowerCase()) ?? 0;
                const active = categoryFilter.toLowerCase() === cat.toLowerCase();
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategoryFilter(active ? ALL_CATEGORIES : cat);
                      setPage(1);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium capitalize transition-colors cursor-pointer",
                      active
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
                    )}
                  >
                    <span>{cat}</span>
                    <span className="num text-[10px] opacity-75">{count}</span>
                  </button>
                );
              })}
            </>
          )}

          {chipCategories.length > 0 && (datePresets.length > 0 || filterExtra) && (
            <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
          )}

          {datePresets.map((preset) => {
            const active = dateFrom === preset.from && dateTo === preset.to;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  if (active) {
                    setDateFrom("");
                    setDateTo("");
                  } else {
                    setDateFrom(preset.from);
                    setDateTo(preset.to);
                  }
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                  active
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
              >
                {preset.label}
              </button>
            );
          })}

          {filterExtra}
        </div>
      )}

      {loading ? (
        <div className="surface space-y-3 p-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : sorted.length === 0 ? (
        rows.length > 0 && hasActiveFilters ? (
          <EmptyState
            title="No matching records"
            description="Adjust your search term, category filter, or date range to see results."
            action={
              <Button variant="outline" onClick={clearFilters} className="gap-2">
                <X className="size-4" /> Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            title={emptyTitle}
            description={emptyDescription}
            action={
              isReadOnly ? undefined : (
                <Button onClick={startCreate} className="gap-2">
                  <Plus className="size-4" /> {addLabel}
                </Button>
              )
            }
          />
        )
      ) : (
        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {columns.map((c) => {
                    const sortable = Boolean(c.sortValue);
                    const activeDir = sort?.key === c.key ? sort.dir : null;
                    const isRight = c.className?.includes("text-right");
                    return (
                      <TableHead
                        key={c.key}
                        className={c.className}
                        aria-sort={
                          activeDir === "asc"
                            ? "ascending"
                            : activeDir === "desc"
                              ? "descending"
                              : sortable
                                ? "none"
                                : undefined
                        }
                      >
                        {sortable ? (
                          <button
                            type="button"
                            onClick={() => toggleSort(c.key)}
                            className={cn(
                              "inline-flex items-center gap-1.5 font-semibold text-foreground/85 hover:text-primary transition-colors cursor-pointer",
                              isRight && "ml-auto flex-row-reverse",
                            )}
                          >
                            <span>{c.header}</span>
                            {activeDir === "asc" ? (
                              <ArrowUp className="size-3.5 text-primary" />
                            ) : activeDir === "desc" ? (
                              <ArrowDown className="size-3.5 text-primary" />
                            ) : (
                              <ArrowUpDown className="size-3.5 text-muted-foreground/60" />
                            )}
                          </button>
                        ) : (
                          c.header
                        )}
                      </TableHead>
                    );
                  })}
                  {(!isReadOnly || Boolean(rowActions)) && (
                    <TableHead className="text-right">Actions</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedRows.map((row) => {
                  const visibleActions = Array.isArray(rowActions)
                    ? rowActions.filter((action) => !action.visible || action.visible(row))
                    : [];
                  const renderedActions =
                    typeof rowActions === "function" ? rowActions(row) : null;
                  const showActionsCell = !isReadOnly || Boolean(rowActions);
                  return (
                    <TableRow
                      key={row.id}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      onKeyDown={
                        onRowClick
                          ? (e) => {
                              if (
                                e.target === e.currentTarget &&
                                (e.key === "Enter" || e.key === " ")
                              ) {
                                e.preventDefault();
                                onRowClick(row);
                              }
                            }
                          : undefined
                      }
                      tabIndex={onRowClick ? 0 : undefined}
                      className={cn(
                        "transition-colors hover:bg-accent/40",
                        onRowClick && "cursor-pointer",
                        rowClassName?.(row),
                      )}
                    >
                      {columns.map((c) => (
                        <TableCell key={c.key} className={c.className}>
                          {c.render(row)}
                        </TableCell>
                      ))}
                      {showActionsCell && (
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            {renderedActions}
                            {visibleActions.map((action) => {
                              const ActionIcon = action.icon;
                              return (
                                <Button
                                  key={action.id}
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={action.disabled?.(row)}
                                  onClick={() => void action.onClick(row)}
                                  className={cn(
                                    "h-8 gap-1 whitespace-nowrap px-2 text-xs text-primary hover:text-primary",
                                    action.className,
                                  )}
                                >
                                  {ActionIcon && <ActionIcon className="size-3.5" />}
                                  <span>{action.label}</span>
                                </Button>
                              );
                            })}
                            {!isReadOnly && (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label="Edit record"
                                  onClick={() => startEdit(row)}
                                >
                                  <Pencil className="size-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label="Delete record"
                                  onClick={() => setDeleteTarget(row)}
                                >
                                  <Trash2 className="size-4 text-destructive" />
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-4 py-3 text-xs text-muted-foreground">
            <span>
              Showing <strong className="text-foreground">{startIndex + 1}</strong>–
              <strong className="text-foreground">
                {Math.min(startIndex + pageSize, sorted.length)}
              </strong>{" "}
              of <strong className="text-foreground">{sorted.length}</strong> records
            </span>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span>Rows</span>
                <Select
                  value={String(pageSize)}
                  onValueChange={(value) => {
                    setPageSize(Number(value));
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Rows per page" className="h-8 w-[68px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZE_OPTIONS.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="px-2 font-medium text-foreground">
                  {safePage} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{draft["id"] ? "Edit record" : addLabel}</DialogTitle>
            <DialogDescription>
              Every entry instantly refreshes your dashboard and AI agent insights.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((field) => {
              const error = fieldErrors[field.name];
              return (
                <div
                  key={field.name}
                  className={field.type === "textarea" ? "sm:col-span-2" : undefined}
                >
                  <Label className="mb-1.5 block text-xs font-medium">
                    {field.label}
                    {field.required && <span className="ml-1 text-destructive">*</span>}
                  </Label>
                  {field.type === "select" ? (
                    <Select
                      value={String(draft[field.name] ?? "")}
                      onValueChange={(value) => updateDraftField(field.name, value)}
                    >
                      <SelectTrigger aria-invalid={Boolean(error)}>
                        <SelectValue placeholder={`Select ${field.label.toLowerCase()}`} />
                      </SelectTrigger>
                      <SelectContent>
                        {(field.options ?? []).map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : field.type === "textarea" ? (
                    <Textarea
                      value={String(draft[field.name] ?? "")}
                      placeholder={field.placeholder}
                      aria-invalid={Boolean(error)}
                      onChange={(e) => updateDraftField(field.name, e.target.value)}
                    />
                  ) : (
                    <Input
                      type={field.type}
                      value={String(draft[field.name] ?? "")}
                      placeholder={field.placeholder}
                      aria-invalid={Boolean(error)}
                      onChange={(e) => updateDraftField(field.name, e.target.value)}
                    />
                  )}
                  {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={upsert.isPending}>
              {upsert.isPending ? "Saving…" : "Save record"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete record?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove{" "}
              <strong className="text-foreground">
                {deleteTarget ? describeRow(deleteTarget) : "this record"}
              </strong>{" "}
              and recalculate your financial forecasts and analytics.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              className={buttonVariants({ variant: "destructive" })}
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
            >
              {remove.isPending ? "Deleting…" : "Delete record"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
