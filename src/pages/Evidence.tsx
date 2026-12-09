import { DocumentsPanel } from '@/components/DocumentsPanel'
import { PhotoEvidence } from '@/pages/Baseline'

/** Dispute mode: whatever the tenant already has. Documents first (the deduction statement is usually the start). */
export default function Evidence() {
  return (
    <div className="grid grid-cols-1 gap-8">
      <DocumentsPanel intro="Start with the landlord's deduction statement, then your rental agreement, deposit receipt, any invoices they sent, and messages." />
      <PhotoEvidence variant="dispute" />
    </div>
  )
}
