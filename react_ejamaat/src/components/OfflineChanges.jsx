import React, { useState } from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import { useGlobalContext } from '../Screen/AuthContext';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';

export default function OfflineChanges() {
  const { workflowState, legacyQueue, manualSyncing, syncAll, syncFeedback, discardRequestWorkflow } = useGlobalContext();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  if (!window.requestWorkflows) return null;
  const items = workflowState?.pending || [];
  const householdChanges = legacyQueue?.households || 0;
  const count = items.length + householdChanges + Number(Boolean(legacyQueue?.adminPending));
  const busy = workflowState?.syncing || manualSyncing;
  const title = busy ? 'Syncing changes' : count
    ? `${count} offline change${count === 1 ? '' : 's'}`
    : workflowState?.online === false ? 'Saved data' : 'Offline changes';

  async function synchronize() {
    setError('');
    try { await syncAll(); } catch (failure) { setError(failure.message); }
  }
  async function discard(id) {
    setError('');
    try { await discardRequestWorkflow(id); } catch (failure) { setError(failure.message); }
  }

  return <>
    <Button variant="outline" size="sm" onClick={() => setOpen(true)} aria-label={title} className="gap-2">
      <CloudOff className="h-4 w-4" />
      <span className="hidden sm:inline">{title}</span>
      {count > 0 && <span className="sm:hidden">{count}</span>}
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Offline changes</DialogTitle>
          <DialogDescription>Saved changes stay on this desktop until the server confirms them.</DialogDescription>
        </DialogHeader>
        <p className="break-all text-xs text-muted-foreground">API: {workflowState?.baseUrl}</p>
        {workflowState?.lastError && <p role="status" className="rounded-lg bg-muted p-3 text-sm">{workflowState.lastError}</p>}
        {legacyQueue?.error && <p role="alert" className="text-sm text-destructive">{legacyQueue.error}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="max-h-[45dvh] space-y-3 overflow-y-auto">
          {householdChanges > 0 && <p className="text-sm">{householdChanges} household {householdChanges === 1 ? 'change' : 'changes'} awaiting sync.</p>}
          {legacyQueue?.adminPending && <p className="text-sm">Administrator profile update awaiting sync.</p>}
          {count === 0 && !legacyQueue?.error && <p className="py-5 text-sm text-muted-foreground">No changes awaiting synchronization.</p>}
          {items.map(item => (
            <div key={item.id} className="space-y-2 rounded-xl border p-3">
              <p className="text-sm font-semibold">{item.route.startsWith('/user/') ? 'Household request' : item.route.startsWith('/marriage-aid/') ? 'Marriage assistance' : 'Demise report'}</p>
              <p className="break-all text-xs text-muted-foreground">Request {item.resourceId}</p>
              <p className="text-sm">{item.status === 'queued' ? 'Awaiting sync' : 'Needs review'}</p>
              {item.message && <p className="text-xs text-destructive">{item.message}</p>}
              <Button size="sm" variant="outline" disabled={busy} onClick={() => discard(item.id)}>Remove local decision</Button>
            </div>
          ))}
        </div>
        {syncFeedback && <p role="status" className={syncFeedback.success ? "text-sm text-muted-foreground" : "text-sm text-destructive"}>{syncFeedback.message}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Close</Button>
          <Button disabled={busy} onClick={synchronize}>
            <RefreshCw className={`mr-2 h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
            {busy ? 'Synchronizing…' : 'Sync now'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
