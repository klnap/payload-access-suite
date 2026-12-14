// Fixture data of the demonstration organization: roles, people, invitations, tokens, sessions and content.
// Pure data; `seed.ts` provisions it through supported contracts.
export const lexical = (text: string) => ({
  root: {
    type: 'root',
    format: '',
    indent: 0,
    version: 1,
    direction: 'ltr',
    children: [
      {
        type: 'paragraph',
        format: '',
        indent: 0,
        version: 1,
        direction: 'ltr',
        children: [
          { type: 'text', text, format: 0, detail: 0, mode: 'normal', style: '', version: 1 },
        ],
      },
    ],
  },
})

type Grants = Record<string, Record<string, unknown>>
const roleGrants = (collections: Grants, globals: Grants = {}, register: Grants = {}) => ({
  collections,
  globals,
  register,
})
const full = { read: true, create: true, update: true, delete: true }
const editing = { read: true, create: true, update: true }
const publishing = { ...full, publish: true, readVersions: true }

/** Eight ordinary roles with deliberately different grants. Super Admin is a protected system role. */
export const ROLES: Record<string, ReturnType<typeof roleGrants>> = {
  'Operations Manager': roleGrants(
    {
      users: { read: true, create: true, update: true },
      roles: { read: true },
      invitations: { read: true, create: true, update: true },
      'api-tokens': { read: true, create: true, update: true },
      articles: publishing,
      categories: full,
      projects: publishing,
      media: full,
    },
    {
      homepage: { read: true, update: true, publish: true },
      'site-settings': { read: true, update: true },
    },
    { 'editorial-calendar': { read: true, manage: true } }
  ),
  'Managing Editor': roleGrants(
    {
      users: { read: true },
      articles: publishing,
      categories: full,
      projects: { read: true, update: true, readVersions: true },
      media: full,
    },
    { homepage: { read: true, update: true }, 'site-settings': { read: true } },
    { 'editorial-calendar': { read: true, manage: true } }
  ),
  'Content Editor': roleGrants(
    {
      articles: { read: true, create: true, update: true, readVersions: true },
      categories: { read: true, create: true, update: true },
      projects: { read: true },
      media: editing,
    },
    {},
    { 'editorial-calendar': { read: true } }
  ),
  'Content Contributor': roleGrants({
    articles: {
      read: true,
      create: true,
      update: true,
      fields: {
        title: { read: true, create: true, update: true },
        'content.summary': { read: true, create: true, update: true },
        'content.body': { read: true, create: true, update: true },
        'content.category': { read: true, create: true, update: true },
      },
    },
    categories: { read: true },
    media: { read: true, create: true },
  }),
  Designer: roleGrants(
    {
      articles: { read: true },
      projects: {
        read: true,
        update: true,
        fields: {
          title: { read: true },
          'content.image': { read: true, update: true },
          'content.gallery': { read: true, update: true },
        },
      },
      media: full,
    },
    { homepage: { read: true, update: true } }
  ),
  'Marketing Manager': roleGrants(
    {
      articles: { read: true, update: true },
      categories: { read: true },
      projects: { read: true },
      media: { read: true },
    },
    {
      homepage: { read: true, update: true, publish: true },
      'site-settings': { read: true, update: true },
    },
    { 'editorial-calendar': { read: true, manage: true } }
  ),
  'Integration Engineer': roleGrants({
    'api-tokens': { read: true, create: true, update: true },
    articles: { read: true, readVersions: true },
    categories: { read: true },
    projects: { read: true, readVersions: true },
    media: { read: true },
  }),
  // Field-level grants on application fields: the directory shows each person's job title but not their department.
  'Team Directory': roleGrants({
    users: {
      read: true,
      fields: {
        firstName: { read: true },
        lastName: { read: true },
        jobTitle: { read: true },
        department: { read: false },
      },
    },
  }),
  'External Reviewer': roleGrants(
    {
      articles: {
        read: true,
        readVersions: true,
        fields: {
          title: { read: true },
          'content.summary': { read: true },
          'content.body': { read: true },
        },
      },
      projects: { read: true },
      categories: { read: true },
    },
    {},
    { 'editorial-calendar': { read: true } }
  ),
}

/** Application-owned profile fields of the example host (`jobTitle`, `department`), by person. */
export const PROFILES: Record<string, { jobTitle: string; department: string }> = {
  'joe.doe': { jobTitle: 'Director', department: 'operations' },
  'jane.doe': { jobTitle: 'Operations Manager', department: 'operations' },
  'john.doe': { jobTitle: 'Managing Editor', department: 'editorial' },
  'alice.smith': { jobTitle: 'Content and Marketing Lead', department: 'editorial' },
  'bob.smith': { jobTitle: 'Content Editor', department: 'editorial' },
  'charlie.brown': { jobTitle: 'Product Designer', department: 'design' },
  'emily.davis': { jobTitle: 'Content Contributor', department: 'editorial' },
  'michael.wilson': { jobTitle: 'Marketing Manager', department: 'marketing' },
  'david.miller': { jobTitle: 'Integration Engineer', department: 'engineering' },
  'laura.taylor': { jobTitle: 'External Reviewer', department: 'external' },
  'chris.anderson': { jobTitle: 'Content Contributor', department: 'editorial' },
  'karen.white': { jobTitle: 'Content Contributor', department: 'editorial' },
  'robert.johnson': { jobTitle: 'Content Editor', department: 'editorial' },
  'sarah.lee': { jobTitle: 'Content Contributor', department: 'editorial' },
  'thomas.moore': { jobTitle: 'Content Editor', department: 'editorial' },
  'anna.martin': { jobTitle: 'Designer', department: 'design' },
  'peter.clark': { jobTitle: 'External Reviewer', department: 'external' },
  'rachel.green': { jobTitle: 'Content Contributor', department: 'editorial' },
}
export const profileOf = (key: string) => PROFILES[key] ?? {}

type State = 'password' | 'setup' | 'invite' | 'resend' | 'accepted' | 'inactive'
export const PEOPLE: ReadonlyArray<{
  key: string
  firstName: string
  lastName: string
  roles: string[]
  state: State
  sessions?: number
}> = [
  {
    key: 'jane.doe',
    firstName: 'Jane',
    lastName: 'Doe',
    roles: ['Operations Manager'],
    state: 'password',
    sessions: 2,
  },
  {
    key: 'john.doe',
    firstName: 'John',
    lastName: 'Doe',
    roles: ['Managing Editor'],
    state: 'password',
    sessions: 2,
  },
  {
    key: 'alice.smith',
    firstName: 'Alice',
    lastName: 'Smith',
    roles: ['Content Editor', 'Marketing Manager'],
    state: 'password',
    sessions: 1,
  },
  {
    key: 'bob.smith',
    firstName: 'Bob',
    lastName: 'Smith',
    roles: ['Content Editor'],
    state: 'accepted',
  },
  {
    key: 'charlie.brown',
    firstName: 'Charlie',
    lastName: 'Brown',
    roles: ['Designer'],
    state: 'password',
    sessions: 1,
  },
  {
    key: 'emily.davis',
    firstName: 'Emily',
    lastName: 'Davis',
    roles: ['Content Contributor'],
    state: 'password',
  },
  {
    key: 'michael.wilson',
    firstName: 'Michael',
    lastName: 'Wilson',
    roles: ['Marketing Manager'],
    state: 'password',
    sessions: 1,
  },
  {
    key: 'david.miller',
    firstName: 'David',
    lastName: 'Miller',
    roles: ['Integration Engineer'],
    state: 'password',
    sessions: 1,
  },
  {
    key: 'laura.taylor',
    firstName: 'Laura',
    lastName: 'Taylor',
    roles: ['External Reviewer'],
    state: 'password',
  },
  {
    key: 'chris.anderson',
    firstName: 'Chris',
    lastName: 'Anderson',
    roles: ['Content Contributor'],
    state: 'password',
  },
  {
    key: 'karen.white',
    firstName: 'Karen',
    lastName: 'White',
    roles: ['Content Contributor'],
    state: 'inactive',
  },
  {
    key: 'robert.johnson',
    firstName: 'Robert',
    lastName: 'Johnson',
    roles: ['Content Editor'],
    state: 'accepted',
  },
  {
    key: 'sarah.lee',
    firstName: 'Sarah',
    lastName: 'Lee',
    roles: ['Content Contributor'],
    state: 'invite',
  },
  {
    key: 'thomas.moore',
    firstName: 'Thomas',
    lastName: 'Moore',
    roles: ['Designer', 'Content Contributor'],
    state: 'setup',
  },
  {
    key: 'anna.martin',
    firstName: 'Anna',
    lastName: 'Martin',
    roles: ['Content Contributor'],
    state: 'resend',
  },
]

/** Invitations that end without creating a person: one expired, one revoked. */
export const LAPSED_INVITES = [
  {
    key: 'peter.clark',
    firstName: 'Peter',
    lastName: 'Clark',
    roles: ['Content Editor'],
    outcome: 'expired',
  },
  {
    key: 'rachel.green',
    firstName: 'Rachel',
    lastName: 'Green',
    roles: ['External Reviewer'],
    outcome: 'revoked',
  },
] as const

/** Natural keys of the earlier demo naming: matching records are renamed in place (same ids, passwords and relationships). */
export const RENAMES: ReadonlyArray<readonly [string, string, string, string]> = [
  ['amelia.morgan', 'joe.doe', 'Joe', 'Doe'],
  ['olivia.bennett', 'jane.doe', 'Jane', 'Doe'],
  ['daniel.brooks', 'john.doe', 'John', 'Doe'],
  ['sophia.turner', 'alice.smith', 'Alice', 'Smith'],
  ['ethan.clarke', 'bob.smith', 'Bob', 'Smith'],
  ['ava.mitchell', 'charlie.brown', 'Charlie', 'Brown'],
  ['noah.williams', 'emily.davis', 'Emily', 'Davis'],
  ['isabella.hayes', 'michael.wilson', 'Michael', 'Wilson'],
  ['lucas.reed', 'david.miller', 'David', 'Miller'],
  ['mia.collins', 'laura.taylor', 'Laura', 'Taylor'],
  ['benjamin.scott', 'chris.anderson', 'Chris', 'Anderson'],
  ['charlotte.evans', 'karen.white', 'Karen', 'White'],
  ['james.walker', 'robert.johnson', 'Robert', 'Johnson'],
  ['emily.carter', 'sarah.lee', 'Sarah', 'Lee'],
  ['oliver.hughes', 'thomas.moore', 'Thomas', 'Moore'],
  ['grace.wilson', 'anna.martin', 'Anna', 'Martin'],
  ['jack.turner', 'peter.clark', 'Peter', 'Clark'],
  ['zoe.harper', 'rachel.green', 'Rachel', 'Green'],
]

export const BROWSERS = [
  {
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    ip: '203.0.113.21',
  },
  {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0',
    ip: '198.51.100.44',
  },
  {
    ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    ip: '203.0.113.87',
  },
] as const

// Machine grants respect the eligibility catalog: resources with host access callbacks (here `articles`, which has a
// field-level callback) cannot be delegated to a token, so integrations use projects, categories, media and globals.
export const TOKENS = [
  {
    name: 'Website Production',
    note: 'Read-only delivery of published content to the public website.',
    days: null,
    state: 'active',
    use: true,
    grants: roleGrants(
      { projects: { read: true }, categories: { read: true } },
      { homepage: { read: true }, 'site-settings': { read: true } }
    ),
  },
  {
    name: 'Editorial Preview',
    note: 'Reads projects, categories and media for the preview environment.',
    days: 90,
    state: 'active',
    use: true,
    grants: roleGrants(
      { projects: { read: true }, categories: { read: true }, media: { read: true } },
      { homepage: { read: true } }
    ),
  },
  {
    name: 'Media Processing',
    note: 'Image pipeline: reads originals and writes derived assets.',
    days: null,
    state: 'active',
    use: true,
    grants: roleGrants({ media: { read: true, create: true, update: true } }),
  },
  {
    name: 'Content Export',
    note: 'Quarterly export to the archive. Retired when the quarter closed.',
    days: 30,
    state: 'expired',
    use: false,
    grants: roleGrants({ projects: { read: true }, categories: { read: true } }),
  },
  {
    name: 'Analytics Integration',
    note: 'Reads project and category metadata for the reporting dashboard.',
    days: 30,
    state: 'active',
    use: true,
    grants: roleGrants({ projects: { read: true }, categories: { read: true } }),
  },
  {
    name: 'Archived Integration',
    note: 'Former newsletter connector. Revoked after the vendor change.',
    days: null,
    state: 'revoked',
    use: false,
    grants: roleGrants({ categories: { read: true } }),
  },
] as const

export const CATEGORIES = [
  { title: 'Practice notes', description: 'Short notes from the studio.', color: '#2f6f5e' },
  { title: 'Case studies', description: 'Completed work, with context.', color: '#8a4b2d' },
  { title: 'Materials', description: 'Material research and sourcing.', color: '#4a5a8a' },
  {
    title: 'Operations',
    description: 'How the studio runs: process, tooling, handovers.',
    color: '#6b4a8a',
  },
] as const

export const ARTICLES = [
  { title: 'Designing for daylight', category: 'Practice notes', published: true, minutes: 6 },
  { title: 'Why we draw by hand first', category: 'Practice notes', published: true, minutes: 4 },
  { title: 'Reusing a 1960s timber frame', category: 'Case studies', published: true, minutes: 9 },
  { title: 'Lime plaster: a field report', category: 'Materials', published: false, minutes: 7 },
  {
    title: 'Draft: acoustic panels from offcuts',
    category: 'Materials',
    published: false,
    minutes: 5,
  },
  {
    title: 'A design system that does not freeze the roadmap',
    category: 'Operations',
    published: true,
    minutes: 8,
  },
  {
    title: 'Handovers that survive staff changes',
    category: 'Operations',
    published: true,
    minutes: 5,
  },
  {
    title: 'Draft: quarterly editorial calendar',
    category: 'Operations',
    published: false,
    minutes: 3,
  },
] as const

export const PROJECTS = [
  {
    title: 'Riverside library',
    sector: 'cultural',
    location: 'Kraków',
    area: 2400,
    year: 2023,
    published: true,
  },
  {
    title: 'Courtyard housing',
    sector: 'residential',
    location: 'Wrocław',
    area: 3100,
    year: 2022,
    published: true,
  },
  {
    title: 'Studio annex',
    sector: 'commercial',
    location: 'Gdańsk',
    area: 420,
    year: 2024,
    published: false,
  },
  {
    title: 'Harbour market hall',
    sector: 'commercial',
    location: 'Gdynia',
    area: 5200,
    year: 2025,
    published: true,
  },
] as const
