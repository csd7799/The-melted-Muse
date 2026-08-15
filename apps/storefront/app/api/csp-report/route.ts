import { NextResponse } from 'next/server';

/**
 * Where `report-uri` sends Content Security Policy violations.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A CSP WITHOUT A REPORT SINK IS A CSP NOBODY CAN TIGHTEN
 *
 * The policy in `lib/security/csp.ts` is enforced from the commit that
 * introduced it, while most of the site is unbuilt. That is the right order, and
 * its cost is that a directive can be wrong in a way only production traffic
 * reveals — a browser blocks something real, the customer sees a broken page,
 * and nothing anywhere records why.
 *
 * This is that record. It is also what makes the staging report-only soak in
 * §32.1 mean anything: the soak is only evidence if someone can read what it
 * produced.
 *
 * WHAT THIS ENDPOINT REFUSES TO DO
 *
 * It is unauthenticated and world-writable by design — that is what `report-uri`
 * is — so it is written as a hostile-input surface:
 *
 *   - Nothing is echoed back. The response is 204 with no body, always, so it
 *     cannot be turned into a reflector.
 *   - Oversized bodies are dropped before parsing.
 *   - Only the fields needed to act on a violation are logged, never the whole
 *     report. `script-sample` in particular is deliberately excluded: it
 *     contains a fragment of the blocked script, and on a checkout page a
 *     blocked inline handler can carry what the customer typed. §30.1's rule
 *     that "logs never contain card data, passwords or full addresses" is not
 *     suspended because the log line arrived from a browser.
 *   - A malformed body is a 204 as well. A parser error here is a browser
 *     quirk, not a client error worth an error rate.
 *
 * The real flood protection is Cloudflare at the edge (§16's rate-limiting
 * row). Nothing in this file can be that: serverless instances do not share
 * counters, so an in-process limiter would report a comfortable number per
 * instance while the log bill grows.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see ../../../lib/security/csp.ts
 * @see TECHNICAL_ARCHITECTURE.md §16
 */

/**
 * 8 KB. A genuine violation report is a few hundred bytes; the blocked-URI field
 * is the only one that can be long, and a data: URI truncated at 8 KB is still
 * unmistakable in a log line.
 */
const MAX_BODY_BYTES = 8 * 1024;

/**
 * Both wire formats, because browsers disagree.
 *
 * The original `report-uri` directive posts `application/csp-report` with a
 * `csp-report` envelope; the Reporting API posts `application/reports+json` with
 * an array. `report-uri` is the directive in use because it is the one every
 * target browser supports, but Chrome will send the newer shape when a
 * Reporting endpoint is also configured, and a handler that understands one
 * format silently drops half the reports the day that changes.
 */
interface CspReportBody {
  'csp-report'?: Record<string, unknown>;
}

function fieldOf(report: Record<string, unknown>, ...names: string[]): string {
  for (const name of names) {
    const value = report[name];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return '(absent)';
}

export async function POST(request: Request): Promise<NextResponse> {
  const declared = request.headers.get('content-length');
  if (declared !== null && Number(declared) > MAX_BODY_BYTES) {
    return new NextResponse(null, { status: 204 });
  }

  let parsed: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return new NextResponse(null, { status: 204 });
    parsed = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 204 });
  }

  const envelope = parsed as CspReportBody & { body?: Record<string, unknown> };
  const report = envelope['csp-report'] ?? envelope.body ?? (parsed as Record<string, unknown>);

  if (typeof report !== 'object' || report === null) {
    return new NextResponse(null, { status: 204 });
  }

  /*
   * A fixed shape rather than the raw report, so these lines are greppable and
   * so the exclusion of `script-sample` is a property of the code rather than a
   * habit. `blocked-uri` and `violated-directive` are between them enough to
   * decide whether a violation is an attack, a vendor script nobody declared in
   * the registry, or a directive that is simply too strict.
   */
  console.warn(
    JSON.stringify({
      event: 'csp.violation',
      documentUri: fieldOf(report, 'document-uri', 'documentURL'),
      violatedDirective: fieldOf(report, 'violated-directive', 'effectiveDirective'),
      blockedUri: fieldOf(report, 'blocked-uri', 'blockedURL'),
      disposition: fieldOf(report, 'disposition'),
    }),
  );

  /*
   * 204 rather than 200. There is no body to return, and a browser posting a
   * violation report is not waiting to be told anything.
   */
  return new NextResponse(null, { status: 204 });
}
