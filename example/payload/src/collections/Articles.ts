import type { CollectionConfig } from 'payload'

export const Articles: CollectionConfig = {
  slug: 'articles',
  admin: { useAsTitle: 'title', defaultColumns: ['title', '_status', 'updatedAt'] },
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
            { name: 'summary', type: 'textarea', localized: true },
            { name: 'body', type: 'richText', localized: true },
            { name: 'category', type: 'relationship', relationTo: 'categories' },
            { name: 'hero', type: 'upload', relationTo: 'media' },
            { name: 'featured', type: 'checkbox', defaultValue: false },
            { name: 'readingMinutes', type: 'number' },
            {
              name: 'editorial',
              type: 'group',
              fields: [
                { name: 'source', type: 'text' },
                { name: 'reviewed', type: 'checkbox' },
              ],
            },
            {
              name: 'references',
              type: 'array',
              fields: [
                { name: 'label', type: 'text', required: true },
                { name: 'url', type: 'text' },
              ],
            },
          ],
        },
        {
          label: 'Metadata',
          name: 'metadata',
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
              name: 'social',
              type: 'group',
              label: 'Social',
              fields: [
                { name: 'socialImage', type: 'upload', relationTo: 'media' },
                { name: 'socialTitle', type: 'text', localized: true },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'internalNote',
      type: 'textarea',
      access: { read: () => false, update: () => false },
      admin: { hidden: true },
    },
  ],
  custom: { accessSuite: { category: 'content' } },
}
