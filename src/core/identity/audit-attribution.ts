/** An identity established by Access Suite and included in audit output. */
export type AuditAttribution =
  | { type: 'human'; userId: string | number }
  | { type: 'system'; reason: string }
