import { describe, it, expect } from 'vitest'
import { getRemoteContextWindow } from '@/lib/remoteContextWindows'

describe('getRemoteContextWindow', () => {
  it('matches by provider name and picks the longest matching prefix', () => {
    expect(
      getRemoteContextWindow({ provider: 'openai' }, 'gpt-4o-mini')
    ).toBe(128_000)
    expect(
      getRemoteContextWindow({ provider: 'openai' }, 'gpt-4.1-nano')
    ).toBe(1_047_576)
    expect(
      getRemoteContextWindow({ provider: 'anthropic' }, 'claude-3-5-sonnet-20241022')
    ).toBe(200_000)
  })

  it('prefers api_type over the provider name for custom-named gateways', () => {
    // A self-hosted gateway named "my-anthropic-proxy" with api_type set
    // should resolve against the anthropic table, not fail to match on name.
    expect(
      getRemoteContextWindow(
        { provider: 'my-anthropic-proxy', api_type: 'anthropic' },
        'claude-3-haiku-20240307'
      )
    ).toBe(200_000)
  })

  it('returns undefined for unknown providers or unmatched model ids', () => {
    expect(getRemoteContextWindow(undefined, 'gpt-4o')).toBeUndefined()
    expect(
      getRemoteContextWindow({ provider: 'unknown-provider' }, 'some-model')
    ).toBeUndefined()
    expect(
      getRemoteContextWindow({ provider: 'openai' }, 'some-future-model-xyz')
    ).toBeUndefined()
    expect(
      getRemoteContextWindow({ provider: 'openai' }, undefined)
    ).toBeUndefined()
  })
})
