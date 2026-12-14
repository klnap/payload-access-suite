/** Host apps map `@payload-config` to their generated Payload config. */
import type { SanitizedConfig } from 'payload'

declare const config: SanitizedConfig
// biome-ignore lint/style/noDefaultExport: Mirrors Payload's default-exported @payload-config module.
export default config
