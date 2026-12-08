import type { AuditConfig } from './types'

/**
 * Default audit settings. These are rules of thumb for the demo and a starting point for users,
 * not statute: deposit law and accepted depreciation vary by jurisdiction.
 */
export const DEFAULT_AUDIT_CONFIG: AuditConfig = Object.freeze({
  itemizationThresholdCents: 5000,
  usefulLifeMonths: Object.freeze({
    painting: 36,
    carpet: 60,
    flooring: 84,
    blinds: 60,
    appliance: 120,
  }),
})
