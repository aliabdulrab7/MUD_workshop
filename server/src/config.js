import 'dotenv/config';

function req(name, fallback) {
  const v = process.env[name] ?? fallback;
  if (v === undefined) throw new Error(`Missing env: ${name}`);
  return v;
}

// Rotated 2026-04-20 after the integration audit. Any server that had been
// running on the previous default signed tokens with it, so we refuse to
// accept the old value — booting with it (or with no value in production)
// is a hard error. Changing JWT_SECRET invalidates every outstanding token,
// which is the intended force-logout.
const COMPROMISED_SECRETS = new Set([
  'dev-only-insecure-secret',
  'replace-me-in-production-with-a-long-random-string',
]);
const isProd = process.env.NODE_ENV === 'production';
const rawSecret = process.env.JWT_SECRET;
if (!rawSecret && isProd) {
  throw new Error('JWT_SECRET must be set in production');
}
if (rawSecret && COMPROMISED_SECRETS.has(rawSecret)) {
  throw new Error('JWT_SECRET is set to a known-compromised value — rotate it');
}
const jwtSecret = rawSecret ?? 'dev-local-' + Math.random().toString(36).slice(2);

export const config = {
  port: Number(process.env.PORT || 4000),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  corsOrigin: (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map(s => s.trim()),
  uploadDir: process.env.UPLOAD_DIR || './uploads',
  uploadMaxMb: Number(process.env.UPLOAD_MAX_MB || 10),

  // Public base URL used in customer tracking links (the `/track/:orderNumber`
  // page is served by the SPA — we only point customers at it from WhatsApp).
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || 'http://localhost:5173').replace(/\/$/, ''),

  // WhatsApp provider. Leave WHATSAPP_PROVIDER unset (or "console") to skip
  // real sends in dev — messages are still logged to DB and console.
  whatsapp: {
    provider:   process.env.WHATSAPP_PROVIDER || 'console', // 'console' | 'twilio' | 'meta'
    enabled:    process.env.WHATSAPP_ENABLED !== 'false',
    defaultCountryCode: process.env.WHATSAPP_DEFAULT_CC || '973', // Bahrain (matches docs example)
    twilio: {
      accountSid: process.env.TWILIO_ACCOUNT_SID || '',
      authToken:  process.env.TWILIO_AUTH_TOKEN  || '',
      from:       process.env.TWILIO_WHATSAPP_FROM || '', // e.g. "whatsapp:+14155238886"
    },
    meta: {
      phoneNumberId: process.env.META_WA_PHONE_ID || '',
      accessToken:   process.env.META_WA_TOKEN || '',
    },
  },
};
