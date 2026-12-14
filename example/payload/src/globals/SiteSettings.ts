import type { GlobalConfig } from 'payload'

export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  fields: [
    { name: 'siteName', type: 'text', localized: true, required: true },
    { name: 'contactEmail', type: 'email' },
    { name: 'maintenanceMode', type: 'checkbox', defaultValue: false },
    {
      name: 'footerLinks',
      type: 'array',
      fields: [
        { name: 'label', type: 'text', localized: true },
        { name: 'url', type: 'text' },
      ],
    },
  ],
  custom: { accessSuite: { category: 'settings', title: 'Site configuration' } },
}
