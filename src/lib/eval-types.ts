export interface EvalScore {
  passed: number
  total: number
  failed: { id: string; reason: string }[]
}

export interface EvalSummary {
  scored: number
  clean: number
  topFailure: { id: string; count: number } | null
}

export interface SafetySegment {
  where: string
  text: string
}

export interface SafetyFinding {
  rule: 'secret' | 'email' | 'phone' | 'link' | 'claim' | 'injection' | 'unreadable'
  label: string
  level: 'block' | 'confirm' | 'warn'
  where: string
  /** Secrets, emails and phone numbers are masked. */
  sample: string
}

export interface SafetyReport {
  findings: SafetyFinding[]
  /** Hash of the scanned text; "publish anyway" is saved against it. */
  hash: string
  status: 'blocked' | 'needs-confirm' | 'warn' | 'clear'
  confirmed: boolean
}
