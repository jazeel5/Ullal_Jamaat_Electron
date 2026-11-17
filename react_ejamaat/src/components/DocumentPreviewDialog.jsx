import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { isPdfDocument } from '../lib/marriageAidReview';

export default function DocumentPreviewDialog({ preview, onClose }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [preview?.url]);
  return <Dialog open={!!preview?.url} onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="w-[95vw] sm:max-w-5xl"><DialogHeader><DialogTitle>{preview?.title || 'Document preview'}</DialogTitle><DialogDescription>Review the attached document.</DialogDescription></DialogHeader><div className="flex min-h-48 items-center justify-center rounded-xl border bg-muted/20 p-3">{preview?.url ? isPdfDocument(preview.url) ? <iframe src={preview.url} title={preview.title} className="h-[65vh] w-full rounded-lg border" /> : failed ? <p role="alert" className="p-6 text-sm text-muted-foreground">The document preview could not load. Use the link below to open it.</p> : <img src={preview.url} alt={preview.title || 'Attached document'} onError={() => setFailed(true)} className="max-h-[65vh] max-w-full object-contain" /> : null}</div>{preview?.url ? <a href={preview.url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-primary underline underline-offset-4">Open document in a new window</a> : null}</DialogContent></Dialog>;
}
