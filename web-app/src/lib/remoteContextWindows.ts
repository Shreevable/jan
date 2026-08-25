/**
 * Static per-model context-window sizes for remote providers. Unlike
 * llama.cpp/MLX's live `/props` endpoint, cloud chat-completion APIs (OpenAI,
 * Anthropic, ...) never report a context window in their responses, so there
 * is no live value to read — this hand-curated table is the only source of
 * truth for sizing the usage ring against.
 *
 * ponytail: static and will lag new model releases. Add a `[prefix, size]`
 * row when a provider ships a model this table doesn't match; unmatched
 * models fall back to the plain token-count badge (no ring), same as today.
 */
const REMOTE_CONTEXT_WINDOWS: Record<string, [prefix: string, contextWindow: number][]> = {
  openai: [
    ['gpt-4.1', 1_047_576],
    ['gpt-5', 400_000],
    ['o1', 200_000],
    ['o3', 200_000],
    ['o4', 200_000],
    ['gpt-4.5', 128_000],
    ['gpt-4o', 128_000],
    ['chatgpt-4o', 128_000],
    ['gpt-4-turbo', 128_000],
    ['gpt-4-32k', 32_768],
    ['gpt-4', 8_192],
    ['gpt-3.5-turbo', 16_385],
  ],
  anthropic: [
    ['claude-sonnet-4-5', 200_000],
    ['claude-haiku-4-5', 200_000],
    ['claude-opus-4-1', 200_000],
    ['claude-sonnet-4', 200_000],
    ['claude-opus-4', 200_000],
    ['claude-3-7-sonnet', 200_000],
    ['claude-3-5-sonnet', 200_000],
    ['claude-3-5-haiku', 200_000],
    ['claude-3-opus', 200_000],
    ['claude-3-sonnet', 200_000],
    ['claude-3-haiku', 200_000],
    ['claude-2', 100_000],
    ['claude-instant', 100_000],
  ],
  gemini: [
    ['gemini-1.5-pro', 2_097_152],
    ['gemini-1.5-flash', 1_048_576],
    ['gemini-2.5', 1_048_576],
    ['gemini-2.0', 1_048_576],
    ['gemma-2', 8_192],
  ],
  mistral: [
    ['codestral', 256_000],
    ['mistral-large', 128_000],
    ['pixtral-large', 128_000],
    ['pixtral-12b', 128_000],
    ['mistral-small', 128_000],
    ['mistral-nemo', 128_000],
    ['magistral', 128_000],
  ],
  xai: [
    ['grok-4', 256_000],
    ['grok-3', 1_000_000],
    ['grok-2', 131_072],
    ['grok-beta', 131_072],
  ],
}

/// Resolve a remote model id to its context window via the longest matching
/// prefix under the provider's table. `api_type` (when set) is authoritative
/// over the provider's own name, so a custom-named gateway fronting
/// Anthropic's API still matches the `anthropic` table — same discriminant
/// `remoteModelCatalog.ts` uses for catalog fetching.
export function getRemoteContextWindow(
  provider: { provider?: string; api_type?: string } | undefined,
  modelId: string | undefined
): number | undefined {
  if (!modelId) return undefined
  const kind = provider?.api_type || provider?.provider
  const table = kind ? REMOTE_CONTEXT_WINDOWS[kind] : undefined
  if (!table) return undefined

  const id = modelId.toLowerCase()
  let best: number | undefined
  let bestPrefixLen = -1
  for (const [prefix, contextWindow] of table) {
    if (id.startsWith(prefix) && prefix.length > bestPrefixLen) {
      best = contextWindow
      bestPrefixLen = prefix.length
    }
  }
  return best
}
