import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Order } from '../orders/entities/order.entity';

interface OrderNotificationData {
  order: Order;
  buyerName: string;
  buyerPhone: string | null;
  buyerEmail: string;
}

@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);
  private botToken: string | undefined;
  private chatId: string | undefined;

  constructor(private configService: ConfigService) {
    this.botToken = this.configService.get<string>('telegram.botToken');
    this.chatId = this.configService.get<string>('telegram.chatId');

    if (!this.botToken || !this.chatId) {
      this.logger.warn(
        'Telegram no configurado (faltan TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID): las notificaciones de venta se van a loguear en consola en vez de enviarse.',
      );
    }
  }

  async sendNewOrderNotification(data: OrderNotificationData): Promise<void> {
    const { order, buyerName, buyerPhone, buyerEmail } = data;

    const itemsList = order.items
      .map((item) => `• ${item.productName} (${item.variantDesc}) x${item.quantity} — $${Number(item.unitPrice * item.quantity).toFixed(2)}`)
      .join('\n');

    const message = [
      '🛒 *Nuevo pedido* (pendiente de pago)',
      '',
      `*Pedido:* ${order.orderNumber}`,
      `*Total:* $${Number(order.total).toFixed(2)}`,
      '',
      '*Productos:*',
      itemsList,
      '',
      `*Comprador:* ${buyerName}`,
      `*Email:* ${buyerEmail}`,
      buyerPhone ? `*Teléfono:* ${buyerPhone}` : null,
      `*Envío a:* ${order.address.street} ${order.address.number ?? ''}, ${order.address.city}, ${order.address.province} (${order.address.postalCode})`,
    ]
      .filter(Boolean)
      .join('\n');

    await this.send(message);
  }

  /** Se dispara cuando el webhook de Mercado Pago confirma que el pago se aprobó (plata ya en la cuenta). */
  async sendPaymentApprovedNotification(order: Order): Promise<void> {
    const message = [
      '✅ *Pago aprobado*',
      '',
      `*Pedido:* ${order.orderNumber}`,
      `*Total:* $${Number(order.total).toFixed(2)}`,
    ].join('\n');

    await this.send(message);
  }

  private async send(text: string): Promise<void> {
    if (!this.botToken || !this.chatId) {
      this.logger.log(`[TELEGRAM SIMULADO]\n${text}`);
      return;
    }

    try {
      const response = await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: this.chatId,
          text,
          parse_mode: 'Markdown',
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`Telegram respondió ${response.status}: ${body}`);
      }
    } catch (error) {
      // Igual que con emails: un fallo acá no debe tumbar el flujo de pedidos.
      this.logger.error(`Error enviando notificación de Telegram: ${(error as Error).message}`);
    }
  }
}
