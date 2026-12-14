import type { CollectionConfig } from 'payload'

/**
 * The host owns its profile fields. Access Suite supplies the managed identity (firstName, lastName, email),
 * roles and lifecycle fields; these are ordinary Payload fields with native validation, hooks and access.
 */
export const Users: CollectionConfig = {
  slug: 'users',
  auth: true,
  admin: { useAsTitle: 'email' },
  fields: [
    { name: 'jobTitle', type: 'text', label: 'Job title' },
    {
      name: 'department',
      type: 'select',
      options: [
        { label: 'Operations', value: 'operations' },
        { label: 'Editorial', value: 'editorial' },
        { label: 'Design', value: 'design' },
        { label: 'Marketing', value: 'marketing' },
        { label: 'Engineering', value: 'engineering' },
        { label: 'External', value: 'external' },
      ],
    },
  ],
}
