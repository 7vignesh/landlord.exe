import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Check, Copy, Printer, TriangleAlert } from 'lucide-react'
import { ExportPanel } from '@/components/ExportPanel'
import { ReportView } from '@/components/ReportView'
import { ShareStatusBar } from '@/components/ShareStatusBar'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { useAssessment } from '@/hooks/useAudit'
import { useGeneratedAt } from '@/hooks/useNow'
import { useWorkspace } from '@/hooks/useWorkspace'
import { buildSettlementProposal } from '@/lib/audit/v2/messages'
import { copyText } from '@/lib/clipboard'
import { formatMoney } from '@/lib/format'

export default function Report() {
  const { ws } = useWorkspace()
  const { result, error } = useAssessment(ws)
  const generatedAtUtc = useGeneratedAt()
  const [copied, setCopied] = useState(false)

  if (!result) {
    return (
      <Alert variant="destructive" role="alert">
        <TriangleAlert aria-hidden />
        <AlertTitle>The report could not be built</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    )
  }

  async function copyMessage() {
    const body = buildSettlementProposal(result!, { propertyLabel: ws.name, format: formatMoney }).body
    if (await copyText(body)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 print:hidden">
        <Link to="../audit" className={buttonVariants({ variant: 'ghost', size: 'sm' })}><ArrowLeft aria-hidden /> Back to deductions</Link>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void copyMessage()}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy message'}</Button>
          <Button type="button" onClick={() => window.print()} data-testid="print-report"><Printer aria-hidden /> Print or save as PDF</Button>
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-3 print:hidden">
        <ShareStatusBar />
        <ExportPanel />
      </div>
      <div className="-mx-4 bg-desk px-3 py-4 sm:mx-0 sm:rounded-2xl sm:px-6 sm:py-8 print:m-0 print:bg-sheet print:p-0">
        <ReportView ws={ws} result={result} generatedAtUtc={generatedAtUtc} />
      </div>
    </div>
  )
}
