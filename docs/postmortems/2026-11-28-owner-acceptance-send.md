# Postmortem: Owner acceptance send creation failure (2026-11-28)

| | |
|---|---|
| **Severity** | SEV3 / moderate local workflow impact |
| **Duration** | Start time unknown → resolved 2026-11-28 |
| **User impact** | The Business Owner could not proceed from the ordinary Compose workflow and saw a misleading JSON parser error. No external SMTP submission was authorized or replayed. |
| **Status** | Resolved |

## Summary

During owner acceptance, the Compose workflow returned a plain-text HTTP 500 when it tried to create a send with an internal name already present in the local database. The backend raised `sqlite3.IntegrityError` for the unique campaign name constraint, while the route left the exception as an unstructured server error. The frontend then called `response.json()` on `Internal Server Error`, replacing the actionable cause with `Unexpected token 'I'...`. Runtime evidence showed zero delivery attempts for the affected campaigns, so no recipient submission was established. The correction generates a unique internal send identity, maps any residual name race to a JSON 409, safely handles non-JSON responses across frontend API helpers, and exposes confirmed versus uncertain delivery states in Compose.

## Timeline

_All times America/New_York unless otherwise noted._

- **2026-11-28**: The Business Owner reported `Unexpected token 'I', "Internal S"...` during ordinary sending.
- **2026-11-28**: Runtime logs identified HTTP 500 responses from `POST /api/v1/campaigns` and `sqlite3.IntegrityError: UNIQUE constraint failed: campaigns.name`.
- **2026-11-28**: Aggregate runtime inspection found zero delivery attempts and zero accepted or ambiguous recipients for the affected campaign records. The failed create occurred before a campaign delivery run existed.
- **2026-11-28**: The corrected source passed focused API/browser checks, full Python regression, source browser/accessibility checks, and packaged loopback SMTP qualification.

## Root cause

The simplified sender derived every campaign name as `Send · <subject>`, but campaign names are globally unique in SQLite. Repeating a subject or retrying after earlier send preparation therefore caused campaign creation to fail. The API route caught domain validation errors but not the resulting database integrity error, so the ASGI server emitted a plain-text 500. The shared frontend client assumed every response was JSON and surfaced the parser exception instead of the server failure.

## Contributing factors

- The Compose flow had no user-visible internal-name input, so the operator could not resolve a name collision from the screen.
- The frontend did not distinguish a failed draft creation from a potentially uncertain transport submission.
- Existing durable attempt state was available, but the review UI did not project ambiguous, confirmed-failure, or pre-submission failure states clearly.

## What went well

- Campaign delivery attempts are created and recorded at the durable dispatch boundary, which made the no-submission conclusion checkable without replaying the operation.
- SMTP ambiguity handling already stops and preserves evidence rather than implicitly retrying after an uncertain transport outcome.
- The local capture-only TLS fixture provided a safe packaged qualification path with no external SMTP traffic.

## Action items

| Action | Type | Owner | Priority |
|---|---|---|---|
| Generate a bounded unique internal campaign name for each Compose review. | Prevent | Mailforge maintainers | P1 |
| Translate residual campaign-name uniqueness races into a structured HTTP 409 response. | Prevent | Mailforge maintainers | P1 |
| Parse response bodies defensively and preserve operation context for non-JSON failures across all frontend API helpers. | Mitigate | Mailforge maintainers | P1 |
| Show confirmed failures, uncertain submissions, and pre-submission failure separately in the send review. | Mitigate | Mailforge maintainers | P1 |
| Keep the packaged HTML, attachment, controlled test-send, restart, and no-duplicate journey in acceptance coverage. | Detect | Mailforge maintainers | P1 |

## Lessons

Database integrity errors at an application boundary must be translated into the same structured contract as ordinary validation errors. A frontend parser must treat content type and response status as untrusted, especially on an operation whose external effect may already have occurred. Durable attempt evidence remains the authority for deciding whether a retry is safe; the UI should make that evidence and its uncertainty visible before offering continuation.
