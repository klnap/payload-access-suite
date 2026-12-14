import type { CollectionConfig } from 'payload'

export const Projects: CollectionConfig = {
  slug: 'projects',
  admin: { useAsTitle: 'title' },
  versions: { drafts: true },
  fields: [
    { name: 'title', type: 'text', required: true, localized: true },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Content',
          name: 'content',
          fields: [
            { name: 'description', type: 'textarea', localized: true },
            { name: 'image', type: 'upload', relationTo: 'media' },
            {
              name: 'specs',
              type: 'group',
              fields: [
                {
                  name: 'sector',
                  type: 'select',
                  options: ['residential', 'commercial', 'cultural'],
                },
                { name: 'location', type: 'text', localized: true },
                { name: 'area', type: 'number' },
                { name: 'year', type: 'number' },
                {
                  name: 'details',
                  type: 'group',
                  fields: [
                    { name: 'client', type: 'text' },
                    { name: 'durationMonths', type: 'number' },
                  ],
                },
              ],
            },
            {
              name: 'gallery',
              type: 'array',
              fields: [
                { name: 'image', type: 'upload', relationTo: 'media', required: true },
                { name: 'caption', type: 'text', localized: true },
              ],
            },
          ],
        },
        {
          label: 'Metadata',
          fields: [
            {
              name: 'seo',
              type: 'group',
              fields: [
                { name: 'title', type: 'text', localized: true },
                { name: 'description', type: 'textarea', localized: true },
              ],
            },
            {
              name: 'socialMedia',
              type: 'group',
              fields: [
                { name: 'title', type: 'text', localized: true },
                { name: 'image', type: 'upload', relationTo: 'media' },
              ],
            },
          ],
        },
      ],
    },
  ],
  custom: { accessSuite: { category: 'projects', title: 'Project portfolio' } },
}
