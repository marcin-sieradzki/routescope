// Turns a saved `/build` answer in fixtures/ (a Capture, or a hand-made stand-in) back into a
// Response, for tests and, later, the demo's Recorded quotes.
export interface SavedAnswer {
  capturedAt: string
  request: { url: string }
  response: { status: number; headers: Record<string, string>; body: unknown }
}

export function replay({ response }: SavedAnswer): Response {
  const body =
    typeof response.body === 'string' ? response.body : JSON.stringify(response.body, null, 0)
  return new Response(body, { status: response.status, headers: response.headers })
}
