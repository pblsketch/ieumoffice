/**
 * One turn on the free AI: the OpenAI-compatible protocol, sent through the
 * process's free AI client (install token, answer codes, quota). Node-only:
 * the client is the main process's.
 *
 * - Nothing is sent while the free AI is off in the main process, whatever
 *   the request's settings say.
 * - No image goes on this path: the model refuses them. An image dropped from
 *   the conversation is reported (`onInputTruncated`), never dropped silently.
 * - The service's fixed "documents only" sentence is not shown as an answer:
 *   the turn fails with `off_topic` and the screens word it in their language.
 */
import type { AgentMessage, AgentToolDef } from '@genoffice/agent-core'
import {
  FREE_PARTNER_MODEL_ID,
  isFreePartnerOffTopicAnswer,
  mayBeFreePartnerOffTopicAnswer,
} from '../free-partner'
import { chatOpenAiCompatible, streamOpenAiCompatible } from '../protocols/openai-compatible'
import type { StreamCallbacks } from '../protocols/shared'
import { AiRunError } from '../run-error'
import type { AiChatResponse, AiProviderConfig } from '../types'
import type { StreamWatchdog } from '../watchdog'
import { freePartnerClient, freePartnerStop, type FreePartnerClient } from './client'

/** the service caps every answer at this many tokens */
export const FREE_PARTNER_MAX_OUTPUT_TOKENS = 4096

function enabledClient(): FreePartnerClient {
  const client = freePartnerClient()
  if (!client || !client.isEnabled()) {
    throw new AiRunError('not-connected', 'The free AI is turned off.')
  }
  return client
}

/** the conversation without images; `dropped` when any was taken out */
export function withoutImages(messages: AgentMessage[]): {
  messages: AgentMessage[]
  dropped: boolean
} {
  let dropped = false
  const out = messages.map((m) => {
    if (m.role !== 'user' || !m.images?.length) return m
    dropped = true
    const { images: _images, ...rest } = m
    return rest
  })
  return { messages: dropped ? out : messages, dropped }
}

function requestOf(client: FreePartnerClient, config: AiProviderConfig) {
  return {
    baseUrl: `${client.baseUrl}/v1`,
    // the key stays empty: the client puts the token in
    config: { ...config, apiKey: '', model: FREE_PARTNER_MODEL_ID },
    chatFetch: (wd: StreamWatchdog, _url: string, init: RequestInit) =>
      client.chat(init, () => wd.touch()),
  }
}

export async function streamFreePartner(
  config: AiProviderConfig,
  system: string,
  messages: AgentMessage[],
  tools: AgentToolDef[],
  maxTokens: number,
  cb: StreamCallbacks,
): Promise<void> {
  const client = enabledClient()
  const stripped = withoutImages(messages)
  if (stripped.dropped) cb.onInputTruncated?.()
  const request = requestOf(client, config)
  // hold text back while it could still be the fixed sentence
  let held = ''
  let passing = false
  const onDelta = (text: string) => {
    if (passing) return cb.onDelta(text)
    held += text
    if (mayBeFreePartnerOffTopicAnswer(held)) return
    passing = true
    const out = held
    held = ''
    cb.onDelta(out)
  }
  await streamOpenAiCompatible(
    request.baseUrl,
    request.config,
    system,
    stripped.messages,
    tools,
    Math.min(maxTokens, FREE_PARTNER_MAX_OUTPUT_TOKENS),
    { ...cb, onDelta },
    { chatFetch: request.chatFetch },
  )
  if (passing || held === '') return
  if (isFreePartnerOffTopicAnswer(held)) throw freePartnerStop('off_topic')
  cb.onDelta(held)
}

export async function chatFreePartner(
  wd: StreamWatchdog,
  config: AiProviderConfig,
  system: string,
  user: string,
): Promise<AiChatResponse> {
  const client = enabledClient()
  const request = requestOf(client, config)
  const result = await chatOpenAiCompatible(wd, request.baseUrl, request.config, system, user, {
    chatFetch: request.chatFetch,
    maxTokens: FREE_PARTNER_MAX_OUTPUT_TOKENS,
  })
  if (result.ok && isFreePartnerOffTopicAnswer(result.content ?? ''))
    throw freePartnerStop('off_topic')
  return result
}
