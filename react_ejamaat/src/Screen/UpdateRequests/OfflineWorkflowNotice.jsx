import React from 'react';
import { needsWorkflowReview, recordWorkflow, workflowCacheLabel, workflowTasks } from '../../lib/offlineWorkflow';
import { Badge } from '@/components/ui/badge';

export function OfflineWorkflowBadge({ record, metadata, prefix }) {
  const pending = recordWorkflow(record, metadata, prefix);
  return pending ? <Badge variant="outline" className="mt-1 block w-fit text-xs">{pending.label}</Badge> : null;
}

export default function OfflineWorkflowNotice({ metadata, prefix, recordIds, children }) {
  const cached = workflowCacheLabel(metadata);
  const tasks = workflowTasks(metadata, prefix, recordIds);
  const needsReview = tasks.filter(needsWorkflowReview).length;
  const awaitingSync = tasks.length - needsReview;
  if (!cached && !tasks.length && !children) return null;
  return <div role="status" className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm">
    {cached && <p className="text-muted-foreground">{cached}</p>}
    {awaitingSync > 0 && <p>{awaitingSync} {awaitingSync === 1 ? 'decision is' : 'decisions are'} awaiting sync.</p>}
    {needsReview > 0 && <p>{needsReview} {needsReview === 1 ? 'saved decision needs' : 'saved decisions need'} attention. {recordIds ? 'Choose Resolve on the request.' : 'Open Offline changes to review.'}</p>}
    {children}
  </div>;
}
