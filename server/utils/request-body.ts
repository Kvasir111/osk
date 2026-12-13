import { IncomingMessage } from 'node:http'
import { createError, getHeader, getRequestWebStream, setHeader, type H3Event } from 'h3'
import { AVATAR_MAX_BYTES } from '../../shared/profile'

export const JSON_BODY_LIMIT = 64 * 1024
export const AVATAR_BODY_LIMIT = AVATAR_MAX_BYTES + 64 * 1024
function closeRequest(event: H3Event) {
  if (event.node.req instanceof IncomingMessage) {
    event.node.req.pause(); setHeader(event, 'Connection', 'close')
    event.node.res.once('finish', () => event.node.req.destroy())
  }
}
const tooLarge = () => createError({ statusCode: 413, statusMessage: 'This request is too large.' })

export function checkBodyHeaders(event: H3Event, limit: number) {
  const declared = getHeader(event, 'content-length')
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > limit)) { closeRequest(event); throw tooLarge() }
  const encoding = getHeader(event, 'content-encoding')
  if (encoding && encoding.toLowerCase() !== 'identity') throw createError({ statusCode: 415, statusMessage: 'Compressed request bodies are not supported.' })
}

export async function boundedBody(event: H3Event, limit: number): Promise<Buffer> {
  checkBodyHeaders(event, limit)
  const req = event.node.req
  // Real Node requests must remain writable long enough to send a 413. Throwing
  // out of an async iterator would destroy the socket before the response flushes.
  if (req instanceof IncomingMessage) return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let size = 0
    function cleanup() { req.off('data', data); req.off('end', end); req.off('error', error); req.off('aborted', aborted) }
    function error() { cleanup(); reject(createError({ statusCode: 400, statusMessage: 'The request body could not be read.' })) }
    function aborted() { error() }
    function end() { cleanup(); resolve(Buffer.concat(chunks, size)) }
    function data(chunk: Buffer) {
      size += chunk.length
      if (size > limit) {
        cleanup(); closeRequest(event)
        reject(tooLarge()); return
      }
      chunks.push(chunk)
    }
    req.on('data', data); req.once('end', end); req.once('error', error); req.once('aborted', aborted)
  })
  // Web/serverless adapters may already hold a platform-buffered body. Bound it
  // before JSON or multipart parsing; never trust the declared length alone.
  const reader = getRequestWebStream(event)?.getReader()
  if (!reader) return Buffer.alloc(0)
  const chunks: Uint8Array[] = []; let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw tooLarge()
      chunks.push(value)
    }
    return Buffer.concat(chunks, size)
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
}

export async function readJsonBody(event: H3Event): Promise<any> {
  if (!/^application\/json(?:\s*;|$)/i.test(getHeader(event, 'content-type') || ''))
    throw createError({ statusCode: 415, statusMessage: 'Send this request as JSON.' })
  const input = await boundedBody(event, JSON_BODY_LIMIT)
  try { return JSON.parse(input.toString('utf8')) }
  catch { throw createError({ statusCode: 400, statusMessage: 'The request contains invalid JSON.' }) }
}

export async function readAvatarBody(event: H3Event): Promise<Buffer> {
  const contentType = getHeader(event, 'content-type') || ''
  if (!/^multipart\/form-data\s*;/i.test(contentType)) throw createError({ statusCode: 415, statusMessage: 'Send the picture as a file upload.' })
  const bytes = await boundedBody(event, AVATAR_BODY_LIMIT)
  let form: FormData
  try { form = await new Response(new Uint8Array(bytes), { headers: { 'Content-Type': contentType } }).formData() }
  catch { throw createError({ statusCode: 400, statusMessage: 'The picture upload could not be read.' }) }
  const files = form.getAll('avatar')
  if ([...form.keys()].length !== 1 || files.length !== 1 || typeof files[0] === 'string' || !files[0]?.name)
    throw createError({ statusCode: 400, statusMessage: 'Choose one profile picture.' })
  if (files[0].size > AVATAR_MAX_BYTES) throw tooLarge()
  return Buffer.from(await files[0].arrayBuffer())
}
