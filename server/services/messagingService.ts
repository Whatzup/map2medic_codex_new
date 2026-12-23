import nodemailer from 'nodemailer';
import type {Transporter} from 'nodemailer';
let mailTransporterCache: Transporter | null = null;

export function isSmtpConfigured(): boolean {
  return Boolean(
    (process.env.SMTP_USER || '').trim() &&
      (process.env.SMTP_PASS || '').trim()
  );
}

export function getMailTransporter(): Transporter {
  if (!isSmtpConfigured()) {
    throw new Error(
      'Email OTP delivery is not configured on the server (missing SMTP_USER / SMTP_PASS).'
    );
  }
  if (!mailTransporterCache) {
    const port = Number.parseInt(String(process.env.SMTP_PORT || '465'), 10) || 465;
    const secureRaw = (process.env.SMTP_SECURE || '').trim().toLowerCase();
    const secure = secureRaw
      ? secureRaw === 'true' || secureRaw === '1' || secureRaw === 'yes'
      : port === 465;
    mailTransporterCache = nodemailer.createTransport({
      host: (process.env.SMTP_HOST || 'smtp.hostinger.com').trim(),
      port,
      secure,
      auth: {
        user: (process.env.SMTP_USER || '').trim(),
        pass: (process.env.SMTP_PASS || '').trim(),
      },
    });
  }
  return mailTransporterCache;
}

export function resolveSmtpFrom(): { name: string; address: string } {
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const rawFrom = (process.env.SMTP_FROM || '')
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .trim();
  if (!rawFrom) {
    return { name: 'Map2Medic Security', address: smtpUser };
  }

  const angleMatch = rawFrom.match(/^(.*?)<\s*([^<>\s@]+@[^<>\s@]+)\s*>\s*$/);
  if (angleMatch) {
    const name =
      angleMatch[1].trim().replace(/^["']+|["']+$/g, '').trim() || 'Map2Medic Security';
    const addr = angleMatch[2].trim();
    return { name, address: addr || smtpUser };
  }

  const emailMatch = rawFrom.match(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/);
  if (emailMatch && emailMatch[1]) {
    const addr = emailMatch[1].trim();
    const name =
      rawFrom
        .replace(emailMatch[0], '')
        .trim()
        .replace(/^["'<]+|["'>]+$/g, '')
        .trim() || 'Map2Medic Security';
    return { name, address: addr || smtpUser };
  }

  return { name: rawFrom, address: smtpUser };
}

