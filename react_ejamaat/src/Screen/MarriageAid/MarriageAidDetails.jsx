import React, { useId } from 'react';
import { Calendar, Eye, FileText, Heart, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { FIXED_MARRIAGE_AID_AMOUNT, formatAidMoney, marriageAidDocuments } from '../../lib/marriageAidReview';

function Detail({ label, value }) {
  return <div className="min-w-0 space-y-1"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words text-sm font-semibold text-foreground">{value || 'Not provided'}</dd></div>;
}

export function MarriageAidApprovalSummary({ request }) {
  const id = useId();
  return <div className="space-y-4 py-2">
    <p className="text-sm text-muted-foreground">Approve marriage assistance for <strong className="text-foreground">{request?.memberName}</strong>.</p>
    <div className="space-y-2"><label htmlFor={id} className="text-sm font-medium">Assistance amount (₹)</label><Input id={id} aria-label="Assistance amount" readOnly aria-readonly="true" value={FIXED_MARRIAGE_AID_AMOUNT} className="bg-muted/40 text-lg font-semibold tabular-nums" /><p className="text-xs text-muted-foreground">Fixed assistance of ₹12,000.</p></div>
  </div>;
}

export default function MarriageAidDetails({ request, onPreview }) {
  const documents = marriageAidDocuments(request);
  const fixed = Number(request.requestedAmount) === FIXED_MARRIAGE_AID_AMOUNT;
  return <div className="space-y-4" data-testid="marriage-aid-details">
    <Card className="border-primary/20 bg-primary/5">
      <CardHeader><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 space-y-2"><CardTitle className="flex items-center gap-2 text-xl"><Heart className="h-5 w-5 shrink-0 text-primary" />{request.memberName}</CardTitle><CardDescription className="break-words">{request.houseOwnerName} · Door {request.doorNumber || 'not recorded'}</CardDescription></div><Badge variant="outline" className="shrink-0">{request.status === 'Pending' ? 'Pending review' : request.status}</Badge></div></CardHeader>
    </Card>
    <Card><CardHeader className="border-b pb-4"><CardTitle className="flex items-center gap-2 text-base"><Calendar className="h-4 w-4 text-primary" />Marriage & applicant details</CardTitle></CardHeader><CardContent className="pt-5"><dl className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3"><Detail label="Bride" value={request.memberName} /><Detail label="Groom" value={request.spouseName} /><Detail label="Marriage date" value={request.marriageDate} /><Detail label="Applicant" value={request.applicantName} /><Detail label="Contact mobile" value={request.contactMobile} /><Detail label="Venue" value={request.marriageVenue} /></dl><div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-muted/30 p-4"><div><p className="text-xs text-muted-foreground">Requested assistance {fixed ? '· Fixed amount' : '· Earlier application'}</p><output aria-label="Requested assistance amount" className="mt-1 block text-2xl font-semibold tabular-nums text-primary">{formatAidMoney(request.requestedAmount)}</output></div>{request.status === 'Approved' ? <div><p className="text-xs text-muted-foreground">Approved assistance</p><p className="mt-1 text-lg font-semibold tabular-nums">{formatAidMoney(request.approvedAmount)}</p></div> : null}</div></CardContent></Card>
    <Card><CardHeader className="border-b pb-4"><CardTitle className="flex items-center gap-2 text-base"><FileText className="h-4 w-4 text-primary" />Documents</CardTitle><CardDescription>Applicant, groom and bride Aadhaar, plus an optional marriage invitation.</CardDescription></CardHeader><CardContent className="grid grid-cols-1 gap-3 pt-5 sm:grid-cols-2">{documents.map(document => <div key={document.field} className="flex min-w-0 items-center justify-between gap-3 rounded-xl border p-4"><div className="min-w-0"><p className="text-sm font-semibold">{document.label}</p><p className="mt-1 text-xs text-muted-foreground">{document.url ? `${document.pdf ? 'PDF' : 'Image'} · ${document.fromHousehold ? 'Saved in household' : 'Attached'}` : document.required ? 'Not attached' : 'Optional · Not attached'}</p></div><Button type="button" variant="outline" size="sm" aria-label={`Preview ${document.label}`} disabled={!document.url} onClick={() => onPreview(document.url, document.label)}><Eye className="mr-1.5 h-4 w-4" />View</Button></div>)}</CardContent></Card>
    <div className="flex gap-3 rounded-xl border bg-muted/20 p-4 text-sm text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p>One pending or approved application is allowed per bride. A rejected application can be submitted again.</p></div>
    {request.status === 'Rejected' && request.rejectionReason ? <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4"><h3 className="text-sm font-semibold text-destructive">Rejection reason</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm">{request.rejectionReason}</p></div> : null}
  </div>;
}
