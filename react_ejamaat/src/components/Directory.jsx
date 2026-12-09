import { useMemo, useState } from "react";
import { ArrowDown, ArrowDownUp, ArrowUp, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTablePagination } from "@/components/ui/data-table-pagination";
import { paginateItems } from "@/lib/requestPagination";
import { recordKey, sortRecords } from "@/lib/recordSearch";
import { cn } from "@/lib/utils";

export function DirectoryHeader({ title, description, children, stats }) {
  return (
    <header className="directory-header">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
        </div>
        {children}
      </div>
      <dl className="directory-stats">
        {stats.map(stat => {
          const { label, value, icon } = stat;
          const Icon = icon;
          return (
            <div key={label} className="directory-stat">
              <span className="directory-stat-icon"><Icon aria-hidden="true" size={20} /></span>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                <dd className="text-xl font-bold tabular-nums">{value.toLocaleString()}</dd>
              </div>
            </div>
          );
        })}
      </dl>
    </header>
  );
}

export function RecordSearch({ label, placeholder, value, onChange }) {
  return (
    <div className="relative min-w-0 flex-1">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input aria-label={label} placeholder={placeholder} value={value}
        onChange={event => onChange(event.target.value)} className="h-10 pl-9 pr-10" />
      {value && (
        <Button type="button" variant="ghost" size="icon" aria-label={`Clear ${label.toLowerCase()}`}
          className="absolute right-1 top-1/2 size-8 -translate-y-1/2" onClick={() => onChange("")}>
          <X className="size-4" />
        </Button>
      )}
    </div>
  );
}

export function DirectorySelect({ label, allLabel, value, onChange, options }) {
  return (
    <select aria-label={label} value={value} onChange={event => onChange(event.target.value)} className="directory-select">
      <option value="">{allLabel}</option>
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  );
}

export function DirectoryRecords({ label, columns, records, total = records.length, getKey = recordKey, actions, toolbar, filterPanel, pending, filterKey, onClear }) {
  const [requestedPage, setPage] = useState({ filter: undefined, page: 1 });
  const [pageSize, setPageSize] = useState(10);
  const [sort, setSort] = useState({ key: "", direction: "asc" });
  const column = columns.find(item => item.key === sort.key);
  const sorted = useMemo(() => sortRecords(records, column, sort.direction, getKey), [records, column, sort.direction, getKey]);
  const filterChanged = filterKey !== requestedPage.filter;
  if (filterChanged) setPage({ filter: filterKey, page: 1 });
  const { items, page, totalItems } = paginateItems(sorted, filterChanged ? 1 : requestedPage.page, pageSize);

  const changePage = newPage => setPage({ filter: filterKey, page: newPage });
  const changeSort = key => {
    setSort(previous => ({ key, direction: previous.key === key && previous.direction === "asc" ? "desc" : "asc" }));
    changePage(1);
  };

  return (
    <section className="directory-records" aria-label={label}>
      <div className="directory-controls">
        <div className="directory-toolbar">{toolbar}</div>
        {filterPanel}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm font-medium text-muted-foreground">
            {pending ? "Loading records…" : totalItems === total
              ? `${totalItems.toLocaleString()} ${label.toLowerCase()}`
              : `${totalItems.toLocaleString()} of ${total.toLocaleString()} ${label.toLowerCase()}`}
          </p>
          {totalItems > 0 && (
            <div className="directory-compact-sort">
              <DirectorySelect label="Sort by" allLabel="Sort by" value={sort.key} onChange={changeSort}
                options={columns.filter(item => item.key).map(item => ({ value: item.key, label: item.label }))} />
              <Button type="button" variant="outline" size="icon" disabled={!sort.key}
                aria-label={sort.direction === "asc" ? "Sort descending" : "Sort ascending"} onClick={() => changeSort(sort.key)}>
                {sort.direction === "asc" ? <ArrowUp /> : <ArrowDown />}
              </Button>
            </div>
          )}
        </div>
      </div>

      {items.length ? (
        <>
          <div className="directory-table-wrap">
            <table className="directory-table" role="table" aria-label={label}>
              <thead role="rowgroup">
                <tr role="row">
                  {columns.map(item => {
                    const active = sort.key === item.key;
                    const Icon = active ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : ArrowDownUp;
                    return (
                      <th key={item.label} role="columnheader" scope="col" aria-label={item.label} aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>
                        {item.key ? <button type="button" onClick={() => changeSort(item.key)}>{item.label}<Icon size={13} aria-hidden="true" /></button> : item.label}
                      </th>
                    );
                  })}
                  <th role="columnheader" scope="col" className="directory-actions">Actions</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {items.map(record => (
                  <tr role="row" key={getKey(record)}>
                    {columns.map(item => (
                      <td role="cell" key={item.label} className={cn(item.primary && "directory-primary", item.wide && "directory-wide", item.noWrap && "directory-nowrap")}>
                        {!item.primary && <span className="directory-field-label" aria-hidden="true">{item.label}</span>}
                        <span title={item.wide ? item.value(record) : undefined}>{item.render ? item.render(record) : item.value(record) ?? "—"}</span>
                      </td>
                    ))}
                    <td role="cell" className="directory-actions">{actions(record)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DataTablePagination currentPage={page} pageSize={pageSize} totalItems={totalItems}
            onPageChange={changePage} onPageSizeChange={setPageSize} />
        </>
      ) : (
        <div className="directory-empty">
          <Search className="size-7 text-primary" aria-hidden="true" />
          <h2 className="font-semibold">{pending ? "Loading records" : onClear ? `No matching ${label.toLowerCase()}` : `No ${label.toLowerCase()} yet`}</h2>
          {!pending && onClear && <Button variant="outline" size="sm" onClick={onClear}>Clear filters</Button>}
        </div>
      )}
    </section>
  );
}
