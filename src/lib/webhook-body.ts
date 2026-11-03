/** Public webhook limits apply to wire bytes, before decoding or parsing JSON. */
export class WebhookBodyError extends Error {
  constructor(public readonly status: 400 | 413) {
    super(status === 413 ? "Payload too large" : "Invalid request body");
  }
}

/**
 * Content-Length is only an early rejection hint: streamed bytes are counted
 * independently, including for chunked requests and misleading length headers.
 * Decode once, just like Request.text(), so HMAC input is never reserialized.
 */
export async function readWebhookBody(request: Request, maxBytes: number): Promise<string> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxBytes) {
    // Do not wait for a sender to finish streaming an already rejected body.
    void request.body?.cancel().catch(() => {});
    throw new WebhookBodyError(413);
  }
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new WebhookBodyError(413);
      chunks.push(value);
    }
    const body = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(body);
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error instanceof WebhookBodyError ? error : new WebhookBodyError(400);
  } finally {
    reader.releaseLock();
  }
}
