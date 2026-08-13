import "server-only";
import { report } from "@/lib/observe";
import { siteOrigin } from "@/lib/origin";

/**
 * Sending mail, and not sending it.
 *
 * Syla had no way to reach a student outside the product, which meant its worst
 * failure was also its quietest: the extension stops running, material stops
 * arriving, and the assistant keeps answering from a stale copy of the class.
 * Nobody involved can see it. This file is the other half of noticing.
 *
 * Three properties, and the first one is load-bearing:
 *
 * **It does nothing without a key.** No provider configured means `send`
 * returns `skipped` rather than throwing, so evals, CI, local development and a
 * half-configured deployment all behave identically and none of them mail a
 * real person. The alternative — a library that throws on a missing key — turns
 * every cron run in every unconfigured environment into a page.
 *
 * **It never sends to somebody who did not ask.** Preference and admission are
 * checked by the caller, but the address itself is checked here, because the
 * one thing worse than an unsent alert is a real message to a seeded test
 * account at `example.invalid`.
 *
 * **Every send is unsubscribable by machine.** `List-Unsubscribe` and
 * `List-Unsubscribe-Post` are what let Gmail and Apple Mail show a native
 * unsubscribe control, and mailbox providers increasingly treat their absence
 * as a spam signal for bulk senders. A student should never have to reply to a
 * robot to make it stop.
 */

export type SendResult =
  | { status: "sent"; id: string | null }
  | { status: "skipped"; reason: "no_provider" | "undeliverable_address" }
  | { status: "failed"; requestId: string };

export interface Message {
  to: string;
  subject: string;
  /** Both, always. A text/plain part is what makes a message readable in a client that refuses HTML, and its absence is itself a spam signal. */
  html: string;
  text: string;
  /** Absolute URL that turns off this class of message for this student. */
  unsubscribeUrl: string;
}

/**
 * Who mail comes from.
 *
 * A real mailbox on the sending domain, not `no-reply@`. These messages tell a
 * student something of theirs is broken, and the honest response to that is
 * often a question. A from-address that discards replies answers it with
 * silence.
 */
const FROM = "Syla <alerts@usesyla.app>";
const REPLY_TO = "founder@usesyla.app";

/** Configured, or deliberately inert. */
export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

/*
 * Addresses that must never receive real mail.
 *
 * `.invalid` is reserved by RFC 2606 precisely so tests can use it, and every
 * seeded account in this repository does. Enforced at the last possible moment,
 * because a guard the caller has to remember is a guard that eventually is not
 * remembered.
 */
const UNDELIVERABLE = /(@example\.(com|net|org|invalid)|@test\.|\.invalid)$/i;

export function deliverable(address: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) && !UNDELIVERABLE.test(address);
}

/**
 * Send one message.
 *
 * Never throws. A failure here is reported and returned, because the caller is
 * a loop over students and one bad address must not stop the rest from being
 * told their coursework has gone stale.
 */
export async function send(message: Message): Promise<SendResult> {
  if (!deliverable(message.to)) {
    return { status: "skipped", reason: "undeliverable_address" };
  }

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    return { status: "skipped", reason: "no_provider" };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: FROM,
        to: [message.to],
        reply_to: REPLY_TO,
        subject: message.subject,
        html: message.html,
        text: message.text,
        headers: {
          /*
           * The pair, not just the first. `List-Unsubscribe` alone gives some
           * clients only a mailto-style control; adding the One-Click header is
           * what makes Gmail render a real button and POST to the URL, which is
           * why the route accepts POST as well as GET.
           */
          "List-Unsubscribe": `<${message.unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      const requestId = report(
        new Error(`resend responded ${response.status}: ${body.slice(0, 300)}`),
        { code: "email_send_failed", extra: { status: response.status } }
      );
      return { status: "failed", requestId };
    }

    const body = (await response.json().catch(() => null)) as { id?: string } | null;
    return { status: "sent", id: body?.id ?? null };
  } catch (cause) {
    const requestId = report(cause, { code: "email_send_failed" });
    return { status: "failed", requestId };
  }
}

/**
 * The link that makes it stop.
 *
 * Built from the canonical origin rather than a request's, because this URL is
 * read months later from an archived email. A preview deployment's hostname
 * would be dead by then, and an unsubscribe link that 404s is worse than none:
 * it reads as deliberate.
 *
 * One URL for both audiences. Gmail POSTs here for its native unsubscribe
 * button; a human in any other client GETs the same address and is redirected
 * somewhere that says what happened. Two URLs would mean two behaviours to keep
 * in agreement, and the one nobody tests is the one in the header.
 */
export function unsubscribeUrl(token: string): string | null {
  const origin = siteOrigin();
  if (!origin) return null;
  return `${origin}/api/unsubscribe?token=${encodeURIComponent(token)}`;
}
