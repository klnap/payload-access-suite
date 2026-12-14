import { describe, expect, it } from 'bun:test'
import {
  collectActiveComponentReferences,
  validateHostImportMap,
} from '../../scripts/host-import-map-validation'

const clientExports = {
  HeaderAccountHide: () => null,
  FixtureAvatar: () => null,
  FixtureLogo: () => null,
  SessionEnded: () => null,
}
const rscExports = { ForgotPassword: () => null }

const validate = (config: unknown, map: string) =>
  validateHostImportMap({
    activeReferences: collectActiveComponentReferences(config),
    importMapSource: map,
    clientExports,
    rscExports,
  })

describe('host import-map validation', () => {
  it('accepts effective host overrides instead of requiring replaced package defaults', () => {
    const config = {
      admin: {
        avatar: { Component: './components/FixtureAvatar#FixtureAvatar' },
        components: {
          graphics: { Logo: './components/FixtureLogo#FixtureLogo' },
        },
      },
    }
    const map = `{
      './components/FixtureAvatar#FixtureAvatar': () => import('./FixtureAvatar.js'),
      './components/FixtureLogo#FixtureLogo': () => import('./FixtureLogo.js')
    }`

    expect(validate(config, map)).toEqual([])
  })

  it('fails when an active default component is absent from the host map', () => {
    const config = {
      admin: {
        components: { beforeLogin: ['@klnap/payload-access-suite/client#HeaderAccountHide'] },
      },
    }
    expect(validate(config, '{}')).toEqual([
      'Missing host import-map entry: @klnap/payload-access-suite/client#HeaderAccountHide',
    ])
  })

  it('fails when an active custom package component is absent from the host map', () => {
    const config = {
      fields: [
        { admin: { components: { Field: '@klnap/payload-access-suite/client#FixtureLogo' } } },
      ],
    }
    expect(validate(config, '{}')).toEqual([
      'Missing host import-map entry: @klnap/payload-access-suite/client#FixtureLogo',
    ])
  })

  it('fails for invalid package component references even when listed in the map', () => {
    const config = {
      admin: { components: { beforeLogin: ['@klnap/payload-access-suite/client#MissingExport'] } },
    }
    const map = `{'@klnap/payload-access-suite/client#MissingExport': () => import('./missing.js')}`
    expect(validate(config, map)).toEqual([
      'Missing package export: @klnap/payload-access-suite/client#MissingExport',
    ])
  })

  it('continues to detect unrelated missing required components', () => {
    const config = {
      admin: {
        components: {
          afterDashboard: ['@klnap/payload-access-suite/client#SessionEnded'],
          views: { forgot: { Component: '@klnap/payload-access-suite/rsc#ForgotPassword' } },
        },
      },
    }
    const map = `{'@klnap/payload-access-suite/rsc#ForgotPassword': () => import('./forgot.js')}`
    expect(validate(config, map)).toEqual([
      'Missing host import-map entry: @klnap/payload-access-suite/client#SessionEnded',
    ])
  })
})
