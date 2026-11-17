import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function RequestPagination({ pagination, onPageChange, onPageSizeChange, disabled = false }) {
  const { page, pageSize, totalPages, totalItems, startItem, endItem } = pagination;
  return <nav aria-label="Results pagination" className="flex flex-wrap items-center justify-between gap-4 border-t px-4 py-4 sm:px-5">
    <p className="text-sm text-muted-foreground" aria-live="polite">{totalItems ? `${startItem}–${endItem} of ${totalItems}` : '0 results'}</p>
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 text-xs text-muted-foreground">Per page
        <select aria-label="Results per page" value={pageSize} disabled={disabled} onChange={event => onPageSizeChange(Number(event.target.value))} className="h-9 rounded-lg border bg-background px-2 text-sm text-foreground">
          {[...new Set([pageSize, 5, 10, 20, 50])].sort((a,b) => a-b).map(size => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
      <span className="text-xs tabular-nums text-muted-foreground">Page {page} of {totalPages}</span>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" aria-label="Previous page" disabled={disabled || page <= 1} onClick={() => onPageChange(page - 1)}><ChevronLeft className="h-4 w-4" /><span className="hidden sm:inline">Previous</span></Button>
        <Button type="button" variant="outline" size="sm" aria-label="Next page" disabled={disabled || page >= totalPages} onClick={() => onPageChange(page + 1)}><span className="hidden sm:inline">Next</span><ChevronRight className="h-4 w-4" /></Button>
      </div>
    </div>
  </nav>;
}
