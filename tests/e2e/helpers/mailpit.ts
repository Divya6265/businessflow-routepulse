const MAILPIT_BASE_URL = (process.env.MAILPIT_URL || 'http://localhost:8025').replace(/\/+$/, '');

interface MailpitAddress {
  Address: string;
  Name?: string;
}

interface MailpitSummaryMessage {
  ID: string;
  Subject: string;
  To: MailpitAddress[];
  Created: string;
}

interface MailpitMessagesResponse {
  messages?: MailpitSummaryMessage[];
}

export interface MailpitMessageDetail {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
  Created: string;
}

export async function waitForMailpitMessage(options: {
  to: string;
  subjectIncludes?: string;
  afterTimestamp?: number;
  timeoutMs?: number;
}): Promise<MailpitMessageDetail> {
  const { to, subjectIncludes, afterTimestamp = 0, timeoutMs = 25_000 } = options;
  const targetEmail = to.trim().toLowerCase();
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const response = await fetch(`${MAILPIT_BASE_URL}/api/v1/messages?limit=50`);
    if (response.ok) {
      const payload = (await response.json()) as MailpitMessagesResponse;
      const match = (payload.messages ?? []).find((msg) => {
        const recipients = (msg.To ?? []).map((entry) => entry.Address.trim().toLowerCase());
        const recipientMatch = recipients.includes(targetEmail);
        const subjectMatch = !subjectIncludes || msg.Subject.includes(subjectIncludes);
        const createdMs = Date.parse(msg.Created);
        const timeMatch = Number.isNaN(createdMs) || createdMs >= afterTimestamp;
        return recipientMatch && subjectMatch && timeMatch;
      });

      if (match) {
        const detailRes = await fetch(`${MAILPIT_BASE_URL}/api/v1/message/${match.ID}`);
        if (detailRes.ok) {
          return (await detailRes.json()) as MailpitMessageDetail;
        }
      }
    }

    await new Promise((resolvePromise) => setTimeout(resolvePromise, 300));
  }

  throw new Error(
    `Timed out waiting for Mailpit message to "${targetEmail}"${subjectIncludes ? ` with subject containing "${subjectIncludes}"` : ''}.`,
  );
}

export function extractTokenFromEmail(
  message: MailpitMessageDetail,
  pathSegment: string,
  paramName = 'token',
): string {
  const haystack = `${message.Text}\n${message.HTML}`;
  const escapedSegment = pathSegment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const urlRegex = new RegExp(`https?:\\/\\/[^\\s"'<>]+${escapedSegment}[^\\s"'<>]*`, 'i');
  const match = haystack.match(urlRegex);
  if (!match) {
    throw new Error(`Could not find link containing "${pathSegment}" in email "${message.Subject}".`);
  }

  const normalizedUrl = match[0].replace(/&amp;/g, '&');
  const parsed = new URL(normalizedUrl);
  const token = parsed.searchParams.get(paramName);
  if (!token) {
    throw new Error(`Missing "${paramName}" query parameter in URL "${normalizedUrl}".`);
  }

  return token;
}
