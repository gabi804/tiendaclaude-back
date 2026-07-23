export function passwordResetTemplate(resetUrl: string, expirationMinutes: number): string {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #222;">
      <h2 style="font-weight:600;">Recuperar contraseña</h2>
      <p>Recibimos una solicitud para restablecer tu contraseña. Si fuiste vos, tocá el siguiente botón:</p>
      <p style="text-align:center; margin: 32px 0;">
        <a href="${resetUrl}"
           style="background:#111111; color:#ffffff; text-decoration:none; padding:12px 28px; border-radius:4px; font-weight:600; display:inline-block;">
          Restablecer contraseña
        </a>
      </p>
      <p style="color:#666; font-size:14px;">
        Este link expira en ${expirationMinutes} minutos. Si vos no pediste este cambio, podés ignorar este email
        con tranquilidad — tu contraseña actual sigue funcionando.
      </p>
    </div>
  `;
}
