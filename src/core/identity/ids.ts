import { v7 as uuidv7 } from 'uuid'

/**
 * Internal Auth Store IDs and provisioning markers only; Payload document IDs come from collections.
 * Never crypto.randomUUID() (v4). Never BA advanced.database.generateId: 'uuid' (v4).
 */
export function newId(): string {
  return uuidv7()
}
