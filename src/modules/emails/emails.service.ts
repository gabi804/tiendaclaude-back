import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Order } from '../orders/entities/order.entity';
import { orderConfirmationTemplate } from './templates/order-confirmation.template';
import { orderStatusChangeTemplate } from './templates/order-status-change.template';
import { passwordResetTemplate } from './templates/password-reset.template';

// Si Gmail (u otro SMTP) no responde, que falle rápido en vez de colgar el
// proceso que lo llamó durante varios minutos esperando un timeout por defecto.
const SMTP_TIMEOUT_MS = 8000;

@Injectable()
export class EmailsService {
  private readonly logger = new Logger(EmailsService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor(private configService: ConfigService) {
    const host = this.configService.get<string>('smtp.host');

    if (host) {
      this.transporter = nodemailer.createTransport({
        host,
        port: this.configService.get<number>('smtp.port', 587),
        secure: false,
        auth: {
          user: this.configService.get<string>('smtp.user'),
          pass: this.configService.get<string>('smtp.pass'),
        },
        connectionTimeout: SMTP_TIMEOUT_MS,
        greetingTimeout: SMTP_TIMEOUT_MS,
        socketTimeout: SMTP_TIMEOUT_MS,
      });
    } else {
      this.logger.warn(
        'SMTP no configurado (falta SMTP_HOST): los emails se van a loguear en consola en vez de enviarse. Configurá SMTP_* en .env para enviarlos de verdad.',
      );
    }
  }

  async sendOrderConfirmation(order: Order, toEmail: string): Promise<void> {
    await this.send({
      to: toEmail,
      subject: `Confirmamos tu pedido ${order.orderNumber}`,
      html: orderConfirmationTemplate(order),
    });
  }

  async sendOrderStatusChange(order: Order, toEmail: string): Promise<void> {
    await this.send({
      to: toEmail,
      subject: `Tu pedido ${order.orderNumber} cambió de estado`,
      html: orderStatusChangeTemplate(order),
    });
  }

  async sendPasswordReset(toEmail: string, resetUrl: string, expirationMinutes: number): Promise<void> {
    await this.send({
      to: toEmail,
      subject: 'Recuperar tu contraseña',
      html: passwordResetTemplate(resetUrl, expirationMinutes),
    });
  }

  private async send(options: { to: string; subject: string; html: string }): Promise<void> {
    if (!this.transporter) {
      this.logger.log(`[EMAIL SIMULADO] Para: ${options.to} | Asunto: ${options.subject}`);
      return;
    }

    try {
      await this.transporter.sendMail({
        from: this.configService.get<string>('smtp.fromAddress'),
        to: options.to,
        subject: options.subject,
        html: options.html,
      });
    } catch (error) {
      // No queremos que una falla de email tumbe el flujo de checkout/pedidos.
      this.logger.error(`Error enviando email a ${options.to}: ${(error as Error).message}`);
    }
  }
}
