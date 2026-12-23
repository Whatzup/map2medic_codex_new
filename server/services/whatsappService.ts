import { executeStmt, withConnection } from '../db.ts';
import { ensureAuthSchema } from './authSchema.ts';

function getWhatsAppConfig() {
  return {
    version: (process.env.WHATSAPP_API_VERSION || 'v21.0').trim(),
    phoneId: (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
    accessToken: (process.env.WHATSAPP_ACCESS_TOKEN || '').trim(),
    otpTemplateName: (process.env.WHATSAPP_OTP_TEMPLATE_NAME || 'map2medic_auth_otp').trim(),
  };
}

export function isWhatsAppConfigured(): boolean {
  const cfg = getWhatsAppConfig();
  return Boolean(cfg.phoneId && cfg.accessToken);
}

/**
 * Sends a 6-digit OTP via an approved Meta WhatsApp AUTHENTICATION template.
 * Meta requires authentication templates to pass the OTP both in the body parameter
 * and in the URL/Copy-Code button parameter.
 */
export async function sendWhatsAppOtp(e164Phone: string, otpCode: string): Promise<string | null> {
  await ensureAuthSchema();
  const cfg = getWhatsAppConfig();
  if (!cfg.phoneId || !cfg.accessToken) {
    throw new Error('WhatsApp Cloud API credentials are not configured on the server.');
  }

  const recipient = e164Phone.replace(/^\+/, '');
  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: recipient,
    type: 'template',
    template: {
      name: cfg.otpTemplateName,
      language: { code: 'en' },
      components: [
        {
          type: 'body',
          parameters: [{ type: 'text', text: otpCode }],
        },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: otpCode }],
        },
      ],
    },
  };

  const response = await fetch(
    `https://graph.facebook.com/${cfg.version}/${cfg.phoneId}/messages`,
    {
      signal: AbortSignal.timeout(8000),
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );

  const data: any = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errMsg = data?.error?.message || `WhatsApp API delivery failure (HTTP ${response.status})`;
    await withConnection((conn) =>
      executeStmt(
        conn,
        `INSERT INTO whatsapp_message_logs (recipient_phone, template_name, category, status, error_message)
         VALUES (?, ?, 'AUTHENTICATION', 'failed', ?);`,
        [e164Phone, cfg.otpTemplateName, String(errMsg).slice(0, 1000)]
      )
    );
    throw new Error(`Failed to send WhatsApp OTP: ${errMsg}`);
  }

  const wamid: string | null = data?.messages?.[0]?.id ? String(data.messages[0].id) : null;
  await withConnection((conn) =>
    executeStmt(
      conn,
      `INSERT INTO whatsapp_message_logs (recipient_phone, template_name, category, wamid, status)
       VALUES (?, ?, 'AUTHENTICATION', ?, 'sent');`,
      [e164Phone, cfg.otpTemplateName, wamid]
    )
  );

  return wamid;
}

/**
 * Reusable helper for transactional WhatsApp UTILITY messages
 * (e.g., Booking Confirmation, Nurse Dispatched, Prescription Receipt).
 */
export async function sendWhatsAppUtilityMessage(
  e164Phone: string,
  templateName: string,
  bodyVariables: string[]
): Promise<string | null> {
  if (!isWhatsAppConfigured()) return null;
  await ensureAuthSchema();
  const cfg = getWhatsAppConfig();
  const recipient = e164Phone.replace(/^\+/, '');

  const payload = {
    messaging_product: 'whatsapp',
    to: recipient,
    type: 'template',
    template: {
      name: templateName,
      language: { code: 'en' },
      components: [
        {
          type: 'body',
          parameters: bodyVariables.map((val) => ({ type: 'text', text: val })),
        },
      ],
    },
  };

  const response = await fetch(
    `https://graph.facebook.com/${cfg.version}/${cfg.phoneId}/messages`,
    {
      signal: AbortSignal.timeout(8000),
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );

  const data: any = await response.json().catch(() => ({}));
  const wamid: string | null = data?.messages?.[0]?.id ? String(data.messages[0].id) : null;

  await withConnection((conn) =>
    executeStmt(
      conn,
      `INSERT INTO whatsapp_message_logs (recipient_phone, template_name, category, wamid, status, error_message)
       VALUES (?, ?, 'UTILITY', ?, ?, ?);`,
      [
        e164Phone,
        templateName,
        wamid,
        response.ok ? 'sent' : 'failed',
        response.ok ? null : JSON.stringify(data?.error || { status: response.status }).slice(0, 1000),
      ]
    )
  );

  return wamid;
}

export async function recordWhatsAppWebhookStatuses(statuses: any[]): Promise<void> {
  if (!Array.isArray(statuses) || statuses.length === 0) return;
  await ensureAuthSchema();
  await withConnection(async (conn) => {
    for (const item of statuses) {
      if (item?.id && ['delivered', 'read', 'failed'].includes(String(item.status))) {
        await executeStmt(
          conn,
          'UPDATE whatsapp_message_logs SET status = ?, error_message = ? WHERE wamid = ?;',
          [
            String(item.status),
            item.errors ? JSON.stringify(item.errors).slice(0, 1000) : null,
            String(item.id),
          ]
        );
      }
    }
  });
}
