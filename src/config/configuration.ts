export default () => ({
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  // URL pública del backend. En desarrollo, Mercado Pago necesita poder alcanzarla
  // para mandar el webhook: usá un túnel (ngrok, cloudflared) y seteá esta variable
  // con esa URL pública, no con localhost.
  backendUrl: process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 3000}`,

  database: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    username: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_DATABASE || 'ecommerce_db',
  },

  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    // Expresado en segundos (number) para evitar el tipado estricto "StringValue" de jsonwebtoken
    accessExpirationSeconds: parseInt(process.env.JWT_ACCESS_EXPIRATION_SECONDS || '900', 10), // 15m
    refreshSecret: process.env.JWT_REFRESH_SECRET,
    refreshExpirationSeconds: parseInt(
      process.env.JWT_REFRESH_EXPIRATION_SECONDS || '604800', // 7d
      10,
    ),
  },

  mercadoPago: {
    accessToken: process.env.MP_ACCESS_TOKEN,
    webhookSecret: process.env.MP_WEBHOOK_SECRET,
  },

  // Secreto dedicado (distinto al de access/refresh) para los tokens de reset
  // de contraseña. Separado a propósito: así un token de reset no se puede
  // reutilizar como access token aunque comparta la librería de firma.
  passwordReset: {
    secret: process.env.JWT_RESET_SECRET,
    expirationSeconds: parseInt(process.env.JWT_RESET_EXPIRATION_SECONDS || '1800', 10), // 30m
  },

  smtp: {
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    fromAddress: process.env.SMTP_FROM || 'no-reply@ecommerce.local',
  },

  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN,
    chatId: process.env.TELEGRAM_CHAT_ID,
  },
});
