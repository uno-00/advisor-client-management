// Calendly: the advisor saves their scheduling link in Settings → Profile and can put it into any email, so the client
// picks a time on Calendly. (Bookings stay in Calendly; AdvisorDesk does not read them.)

/** A Calendly scheduling link, e.g. https://calendly.com/your-name/30min (same check as the server). */
export const CALENDLY_RE = /^https:\/\/(www\.)?calendly\.com\/\S+$/i;

/** The lines added to an email. */
export const calendlyLines = (url: string) => `You can pick a schedule that works for you here: ${url}`;

/** Adds the Calendly lines to a message: before the sign-off when there is one, otherwise at the end. */
export function withCalendly(body: string, url: string): string {
  if (body.includes(url)) return body;
  const line = calendlyLines(url);
  const trimmed = body.replace(/\s+$/, '');
  if (!trimmed) return `${line}\n`;
  const signOff = trimmed.search(/\n\n(?:warm regards|best regards|kind regards|regards|best|thank you|thanks|sincerely|god bless)[,!.]?\s*\n/i);
  if (signOff >= 0) return `${trimmed.slice(0, signOff)}\n\n${line}${trimmed.slice(signOff)}\n`;
  return `${trimmed}\n\n${line}\n`;
}
