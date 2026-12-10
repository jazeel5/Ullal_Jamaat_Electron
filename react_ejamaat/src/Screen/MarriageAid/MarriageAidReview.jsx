import { RecordSearch } from "@/components/Directory";
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Heart, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import MarriageAidDetails, { MarriageAidApprovalSummary } from './MarriageAidDetails';
import RequestPagination from '../UpdateRequests/RequestPagination';
import OfflineWorkflowNotice, { OfflineWorkflowBadge } from '../UpdateRequests/OfflineWorkflowNotice';
import { addQueuedWorkflow, canChangeWorkflowRecord, isQueuedResponse, workflowEvent } from '../../lib/offlineWorkflow';
import DocumentPreviewDialog from '../../components/DocumentPreviewDialog';
import { fetchMarriageAidRequests, formatAidMoney, submitAidDecision } from '../../lib/marriageAidReview';
import { matchesRequestSearch, paginateItems } from '../../lib/requestPagination';
import { applyReviewRecord, refreshReviewConflict } from '../../lib/requestLifecycle';
import { apiFetch } from '../../lib/apiClient';
import { useInboxActivity } from '../../lib/useRequestActivity';

const dateLabel = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleDateString('en-IN', {day:'numeric',month:'short',year:'numeric'}) : 'Not recorded';

export default function MarriageAidReview() {
  const [requests, setRequests] = useState([]);
  const [offlineMetadata, setOfflineMetadata] = useState(null);
  const [syncMessage, setSyncMessage] = useState('');
  const [selectedRequest, setSelectedRequest] = useState(null);
  const canReview = selectedRequest?.status === 'Pending' && canChangeWorkflowRecord(selectedRequest,offlineMetadata,'/marriage-aid/');
  const [detailOpen, setDetailOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [loadError, setLoadError] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [dialog, setDialog] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [preview, setPreview] = useState(null);
  const fetchRevision = useRef(0);
  const inFlight = useRef(false);
  const fetchRequests = useCallback(async ({ background = false, live = !background } = {}) => {
    const revision = ++fetchRevision.current;
    if (!background) setRefreshing(true);
    setLoadError('');
    try {
      let metadata;
      const read = route => apiFetch(route, live ? { cache: 'reload' } : undefined);
      const items = await fetchMarriageAidRequests(read, value => { metadata = value; });
      if (fetchRevision.current === revision) {
        setOfflineMetadata(metadata);
        setRequests(items);
        setSelectedRequest(previous => previous ? items.find(item => item._id === previous._id) || null : null);
      }
    } catch (error) {
      if (fetchRevision.current === revision) setLoadError(error.message);
    } finally {
      if (fetchRevision.current === revision) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);
  const reloadLiveRequests = useCallback(() => fetchRequests({ background: true, live: true }), [fetchRequests]);
  useInboxActivity(reloadLiveRequests, inFlight, processing, 'Assistance');

  useEffect(() => {
    const revision = fetchRevision;
    const onSyncChange = event => {
      if (!inFlight.current && !event.detail?.syncing) fetchRequests({ background: true });
    };
    const onOnline = () => { if (!inFlight.current) fetchRequests({ background: true, live: true }); };
    fetchRequests();
    window.addEventListener(workflowEvent,onSyncChange);
    window.addEventListener('online', onOnline);
    return () => {
      revision.current++;
      window.removeEventListener(workflowEvent, onSyncChange);
      window.removeEventListener('online', onOnline);
    };
  }, [fetchRequests]);
  const filteredRequests = useMemo(() => requests.filter(request => (filterStatus === 'ALL' || request.status === filterStatus) && matchesRequestSearch(request, search)), [requests, filterStatus, search]);
  const pagination = paginateItems(filteredRequests, page, pageSize);
  const chooseFilter = status => { setFilterStatus(status); setPage(1); };
  const openDecision = status => { if (!canReview) return; setDialog(status); setDecisionError(''); setRejectionReason(''); };
  const processDecision = async () => {
    if (inFlight.current || !canReview) return;
    fetchRevision.current++;
    setRefreshing(false);
    inFlight.current = true; setProcessing(true); setDecisionError('');
    try {
      const result = await submitAidDecision(selectedRequest, dialog, rejectionReason);
      setDialog(null); setDetailOpen(false);
      if (isQueuedResponse(result)) {
        setOfflineMetadata(previous => addQueuedWorkflow(previous,result,{resourceId:selectedRequest._id,route:`/marriage-aid/process/${selectedRequest._id}`}));
        setSyncMessage('Decision saved on this desktop. Awaiting sync; the application status has not changed.');
      } else {
        if (result.offline) setOfflineMetadata(result.offline);
        if (result.aidRequest?._id) setRequests(previous => applyReviewRecord(previous, result.aidRequest));
        else fetchRequests({ background: true });
        setSyncMessage('Marriage assistance decision confirmed by the server.');
      }
    } catch (error) {
      if (await refreshReviewConflict(error, () => fetchRequests({ background: true }))) {
        setDialog(null); setDetailOpen(false); setLoadError(error.message);
      } else setDecisionError(error.message);
    }
    finally { inFlight.current = false; setProcessing(false); }
  };

  return <div className="app-page space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
      <div className="space-y-2"><h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Heart className="h-5 w-5" /></span>Marriage financial aid</h1><p className="max-w-2xl text-sm text-muted-foreground">Review household applications and supporting documents. Assistance is fixed at ₹12,000.</p></div>
      <Button variant="outline" onClick={() => fetchRequests()} disabled={loading || refreshing || processing}><RefreshCw className={`mr-2 h-4 w-4 ${loading || refreshing ? 'animate-spin' : ''}`} />Refresh</Button>
    </header>
    <OfflineWorkflowNotice metadata={offlineMetadata} prefix="/marriage-aid/">{syncMessage && <p>{syncMessage}</p>}</OfflineWorkflowNotice>
    <Card className="review-inbox gap-0 overflow-hidden py-0">
      <div className="space-y-4 border-b p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2" aria-label="Filter marriage aid requests">{['ALL', 'Pending', 'Approved', 'Rejected'].map(status => <Button key={status} variant={filterStatus === status ? 'default' : 'outline'} size="sm" disabled={processing} aria-pressed={filterStatus === status} onClick={() => chooseFilter(status)}>{status === 'ALL' ? 'All requests' : status}<span className="ml-2 rounded-full bg-background/20 px-1.5 text-xs tabular-nums">{status === 'ALL' ? requests.length : requests.filter(item => item.status === status).length}</span></Button>)}</div>
          <div className="w-full sm:min-w-60 sm:flex-1">
            <RecordSearch label="Search marriage aid requests" placeholder="Bride, groom, household or door"
              value={search} onChange={value => { setSearch(value); setPage(1); }} />
          </div>
        </div>
        {search || filterStatus !== 'ALL' ? <Button variant="ghost" size="sm" onClick={() => { setSearch(''); chooseFilter('ALL'); }}>Clear filters</Button> : null}
      </div>
      {loadError ? <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"><p>{loadError}</p><Button variant="outline" size="sm" onClick={fetchRequests}>Retry</Button></div> : null}
      {loading ? <div role="status" className="flex items-center justify-center gap-3 py-20 text-muted-foreground"><RefreshCw className="h-5 w-5 animate-spin" />Loading applications…</div> : !filteredRequests.length ? <CardContent className="space-y-2 py-16 text-center"><Heart className="mx-auto mb-4 h-8 w-8 text-primary/50" /><h2 className="font-semibold">{loadError ? 'Applications unavailable' : requests.length ? 'No matching applications' : 'No applications yet'}</h2><p className="text-sm text-muted-foreground">{loadError ? 'Retry to load the latest applications.' : search || filterStatus !== 'ALL' ? 'Change or clear the filters to see other requests.' : 'Applications submitted by households will appear here.'}</p></CardContent> : <div className="review-table-wrap"><table className="review-table" role="table" aria-label="Marriage aid applications"><thead role="rowgroup" className="border-b bg-muted/40 text-xs text-muted-foreground"><tr role="row"><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Bride & household</th><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Groom</th><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Marriage date</th><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Assistance</th><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Status</th><th role="columnheader" scope="col" className="px-5 py-3 text-right font-medium">Action</th></tr></thead><tbody role="rowgroup" className="divide-y">{pagination.items.map(request => <tr role="row" key={request._id} className="transition-colors hover:bg-primary/5"><td role="cell" data-primary="" className="max-w-64 px-5 py-4"><p className="break-words font-semibold">{request.memberName}</p><p className="mt-1 break-words text-xs text-muted-foreground">{request.houseOwnerName || 'Household'} · Door {request.doorNumber || '—'}</p></td><td role="cell" data-field="Groom" className="max-w-52 break-words px-5 py-4">{request.spouseName || '—'}</td><td role="cell" data-field="Marriage date" className="whitespace-nowrap px-5 py-4 text-muted-foreground">{dateLabel(request.marriageDate)}</td><td role="cell" data-field="Assistance" className="whitespace-nowrap px-5 py-4 font-semibold tabular-nums">{formatAidMoney(request.requestedAmount)}</td><td role="cell" data-field="Status" className="px-5 py-4"><Badge variant="outline">{request.status}</Badge><OfflineWorkflowBadge record={request} metadata={offlineMetadata} prefix="/marriage-aid/" /></td><td role="cell" data-actions="" className="px-5 py-4 text-right"><Button size="sm" variant="outline" disabled={processing} onClick={() => { setSelectedRequest(request); setDetailOpen(true); }}>{request.status === 'Pending' && canChangeWorkflowRecord(request,offlineMetadata,'/marriage-aid/') ? 'Review' : 'View'}</Button></td></tr>)}</tbody></table></div>}
      {!loading && <RequestPagination pagination={pagination} disabled={processing} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />}
    </Card>
    <Dialog open={detailOpen && !!selectedRequest} onOpenChange={open => { if (!processing) setDetailOpen(open); }}><DialogContent className="flex max-h-[90dvh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"><DialogHeader className="shrink-0 border-b px-5 py-5 pr-12 sm:px-6"><DialogTitle>Review marriage assistance</DialogTitle><DialogDescription>Application details and documents in one place.</DialogDescription><OfflineWorkflowBadge record={selectedRequest} metadata={offlineMetadata} prefix="/marriage-aid/" /></DialogHeader><div className="min-h-0 overflow-y-auto p-4 sm:p-6">{selectedRequest && <MarriageAidDetails request={selectedRequest} onPreview={(url, title) => setPreview({ url, title })} />}</div><DialogFooter className="shrink-0 border-t bg-muted/20 p-4 sm:px-6"><Button variant="outline" disabled={processing} onClick={() => setDetailOpen(false)}>Close</Button>{canReview ? <><Button variant="outline" disabled={processing} onClick={() => openDecision('Rejected')}><X className="mr-2 h-4 w-4" />Reject</Button><Button disabled={processing} onClick={() => openDecision('Approved')}><Check className="mr-2 h-4 w-4" />Approve ₹12,000</Button></> : null}</DialogFooter></DialogContent></Dialog>
    <DocumentPreviewDialog preview={preview} onClose={() => setPreview(null)} />
    <Dialog open={!!dialog && canReview} onOpenChange={open => { if (!open && !processing) setDialog(null); }}><DialogContent><DialogHeader><DialogTitle>{dialog === 'Approved' ? 'Approve marriage assistance' : 'Reject marriage assistance'}</DialogTitle><DialogDescription>Review the decision before confirming.</DialogDescription></DialogHeader>{dialog === 'Approved' ? <MarriageAidApprovalSummary request={selectedRequest} /> : <div className="space-y-2"><label htmlFor="aid-rejection-reason" className="text-sm font-medium">Rejection reason</label><textarea id="aid-rejection-reason" value={rejectionReason} onChange={event => setRejectionReason(event.target.value)} disabled={processing} placeholder="Explain what needs to be corrected" className="min-h-28 w-full rounded-lg border bg-background p-3 text-sm" /><p className="text-xs text-muted-foreground">This reason will appear in the household’s request history.</p></div>}{decisionError ? <p role="alert" className="text-sm text-destructive">{decisionError}</p> : null}<DialogFooter><Button variant="outline" disabled={processing} onClick={() => setDialog(null)}>Cancel</Button><Button disabled={processing} onClick={processDecision}>{processing ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : null}Confirm {dialog === 'Approved' ? 'approval' : 'rejection'}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
