import MailComposer from "nodemailer/lib/mail-composer";

export async function compileRfc822(input: {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  messageId: string;
  date: Date;
  headers?: Record<string, string>;
  replyTo?: string;
}): Promise<Buffer> {
  const composer = new MailComposer({
    from: input.from,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
    messageId: input.messageId,
    date: input.date,
    headers: input.headers,
    replyTo: input.replyTo,
  });
  const built = composer.compile().build();
  const message = built instanceof Promise ? await built : built;
  if (Buffer.isBuffer(message)) return message;
  throw new Error("mime_compile_failed");
}
