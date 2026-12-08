import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Check, Copy, Printer, TriangleAlert } from 'lucide-react'
import { ReportView } from '@/components/ReportView'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { useAudit } from '@/hooks/useAudit'
import { useWorkspace } from '@/hooks/useWorkspace'
import { buildSettlementProposal } from '@/lib/audit'
import { copyText } from '@/lib/clipboard'
import { formatMoney } from '@/lib/format'

export default function Report() {
  const { ws } = useWorkspace()
  const { result, error } = useAudit(ws)
  const generatedAtUtc = useMemo(() => new Date().toISOString(), [])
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
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link to="../audit" className={buttonVariants({ variant: 'ghost', size: 'sm' })}><ArrowLeft aria-hidden /> Back to audit</Link>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void copyMessage()}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy message'}</Button>
          <Button type="button" onClick={() => window.print()} data-testid="print-report"><Printer aria-hidden /> Print or save as PDF</Button>
        </div>
      </div>
      <ReportView ws={ws} result={result} generatedAtUtc={generatedAtUtc} />
    </div>
  )
}
