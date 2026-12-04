import React from 'react';
import { recordWorkflow, workflowCacheLabel, workflowTasks } from '../../lib/offlineWorkflow';
import { Badge } from '@/components/ui/badge';

export function OfflineWorkflowBadge({ record, metadata, prefix }) {
  const pending = recordWorkflow(record, metadata, prefix);
  return pending ? <Badge variant="outline" className="mt-1 block w-fit text-xs" title={pending.message || pending.label}>{pending.label}</Badge> : null;
}

export default function OfflineWorkflowNotice({ metadata, prefix, children }) {
  const cached = workflowCacheLabel(metadata);
  const tasks = workflowTasks(metadata, prefix);
  if (!cached && !tasks.length && !children) return null;
  return <div role="status" className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm">
    {cached && <p className="text-muted-foreground">{cached}</p>}
    {!!tasks.length && <p>{tasks.length} {tasks.length === 1 ? 'change is' : 'changes are'} awaiting sync. Server records stay unchanged until synchronization succeeds.</p>}
    {tasks.filter(task => ['failed', 'blocked', 'conflict'].includes(task.state || task.status)).map((task, index) => <p key={task.id || index} className="text-destructive">{task.message || 'A queued change needs attention. Review it in Sync before trying again.'}</p>)}
    {children}
  </div>;
}
