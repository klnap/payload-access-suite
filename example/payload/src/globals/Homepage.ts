import type { GlobalConfig } from 'payload'

export const Homepage: GlobalConfig = {
  slug: 'homepage',
  fields: [
    { name: 'headline', type: 'text', localized: true },
    { name: 'intro', type: 'richText', localized: true },
    { name: 'featuredProjects', type: 'relationship', relationTo: 'projects', hasMany: true },
    {
      name: 'hero',
      type: 'group',
      fields: [
        { name: 'image', type: 'upload', relationTo: 'media' },
        { name: 'alt', type: 'text', localized: true },
      ],
    },
  ],
  custom: { accessSuite: { category: 'content', title: 'Homepage' } },
}
