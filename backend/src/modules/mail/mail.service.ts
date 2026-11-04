import { Inject, Injectable, Logger } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * Sends transactional email over SMTP. With `MAIL_TRANSPORT=log` (development)
 * messages are written to the log instead; the recipient and subject are
 * logged but bodies are not, because they can contain one-time codes.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport: Transporter | null;
  /** Last messages sent, kept in memory in tests only. */
  readonly outbox: MailMessage[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {
    this.transport =
      env.MAIL_TRANSPORT === 'smtp'
        ? nodemailer.createTransport({
            host: env.SMTP_HOST,
            port: env.SMTP_PORT,
            secure: env.SMTP_SECURE,
            auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
          })
        : null;
  }

  get delivers(): boolean {
    return !!this.transport;
  }

  /** Never throws: a mail outage must not fail the request that triggered it. */
  async send(msg: MailMessage): Promise<boolean> {
    if (this.env.NODE_ENV === 'test') {
      this.outbox.push(msg);
      if (this.outbox.length > 200) this.outbox.shift();
    }
    if (!this.transport) {
      this.logger.log({ to: msg.to, subject: msg.subject }, 'Email (log transport, not delivered)');
      return false;
    }
    try {
      await this.transport.sendMail({ from: this.env.MAIL_FROM, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html });
      return true;
    } catch (err) {
      this.logger.error({ err, to: msg.to, subject: msg.subject }, 'Email delivery failed');
      return false;
    }
  }

  link(path: string): string {
    return new URL(path, this.env.APP_PUBLIC_URL).toString();
  }
}
