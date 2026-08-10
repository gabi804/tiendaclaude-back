import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createHmac } from 'crypto';
import { MercadoPagoConfig, Preference, Payment as MPPayment } from 'mercadopago';
import { Payment, PaymentStatus } from './entities/payment.entity';
import { Order, OrderStatus } from '../orders/entities/order.entity';
import { OrdersService } from '../orders/orders.service';

// Mapea los estados de pago de Mercado Pago a nuestros estados de pedido.
// Referencia: https://www.mercadopago.com.ar/developers/es/docs/checkout-api/response-handling/collection-status
const MP_STATUS_TO_ORDER_STATUS: Record<string, OrderStatus | null> = {
  approved: OrderStatus.PAID,
  rejected: OrderStatus.REJECTED,
  cancelled: OrderStatus.CANCELLED,
  refunded: OrderStatus.REFUNDED,
  pending: null, // sin cambios, sigue pendiente
  in_process: null,
  in_mediation: null,
  charged_back: OrderStatus.REFUNDED,
};

const MP_STATUS_TO_PAYMENT_STATUS: Record<string, PaymentStatus> = {
  approved: PaymentStatus.APPROVED,
  rejected: PaymentStatus.REJECTED,
  cancelled: PaymentStatus.CANCELLED,
  refunded: PaymentStatus.REFUNDED,
  charged_back: PaymentStatus.REFUNDED,
  pending: PaymentStatus.PENDING,
  in_process: PaymentStatus.PENDING,
  in_mediation: PaymentStatus.PENDING,
};

@Injectable()
export class PaymentsService {
  private mpClient: MercadoPagoConfig;
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment) private paymentsRepo: Repository<Payment>,
    @InjectRepository(Order) private ordersRepo: Repository<Order>,
    private ordersService: OrdersService,
    private configService: ConfigService,
  ) {
    this.mpClient = new MercadoPagoConfig({
      accessToken: this.configService.getOrThrow<string>('mercadoPago.accessToken'),
    });
  }

  async createPreference(userId: string, orderId: string): Promise<{ initPoint: string }> {
    const order = await this.ordersRepo.findOne({
      where: { id: orderId, user: { id: userId } },
      relations: { items: true },
    });
    if (!order) throw new NotFoundException('Pedido no encontrado');

    if (order.status !== OrderStatus.PENDING) {
      throw new BadRequestException('Este pedido ya no está pendiente de pago');
    }

    const preferenceClient = new Preference(this.mpClient);
    const frontendUrl = this.configService.get<string>('frontendUrl');

    try {
      const preference = await preferenceClient.create({
        body: {
          items: order.items.map((item) => ({
            id: item.id,
            title: `${item.productName} (${item.variantDesc})`,
            quantity: item.quantity,
            unit_price: Number(item.unitPrice),
            currency_id: 'ARS',
          })),
          external_reference: order.id,
          back_urls: {
            success: `${frontendUrl}/pedidos/${order.id}?payment=success`,
            failure: `${frontendUrl}/pedidos/${order.id}?payment=failure`,
            pending: `${frontendUrl}/pedidos/${order.id}?payment=pending`,
          },
          // auto_return requiere que las back_urls sean HTTPS públicas; en localhost
          // Mercado Pago rechaza la preferencia si lo mandamos. En local, el usuario
          // vuelve manualmente con el botón que ya muestra el Checkout Pro de MP.
          ...(frontendUrl?.startsWith('https://') ? { auto_return: 'approved' as const } : {}),
          notification_url: `${this.configService.get<string>('backendUrl')}/payments/webhook`,
          statement_descriptor: 'ECOMMERCE',
        },
      });

      if (!preference.init_point) {
        throw new Error('Mercado Pago no devolvió init_point en la respuesta');
      }

      return { initPoint: preference.init_point };
    } catch (error: any) {
      // El SDK de Mercado Pago tira el detalle real en error.cause o error.message.
      // Lo logueamos completo en el server y devolvemos un mensaje útil al frontend,
      // en vez de un 500 genérico sin contexto.
      const mpDetail =
        error?.cause?.[0]?.description ?? error?.cause?.description ?? error?.message ?? 'Error desconocido';
      this.logger.error(`Error creando preferencia de Mercado Pago: ${JSON.stringify(error?.cause ?? error)}`);
      throw new BadRequestException(`No pudimos generar el pago: ${mpDetail}`);
    }
  }

  /**
   * Verifica la firma del webhook según la especificación de Mercado Pago
   * (header x-signature: "ts=...,v1=..." + x-request-id + el id de data en query).
   * IMPORTANTE: MP puede ajustar este esquema — verificar contra la documentación
   * vigente antes de ir a producción: https://www.mercadopago.com.ar/developers/es/docs/checkout-api/additional-content/your-integrations/notifications/webhooks
   */
  verifyWebhookSignature(
    xSignature: string | undefined,
    xRequestId: string | undefined,
    dataId: string | undefined,
  ): void {
    if (!xSignature || !xRequestId || !dataId) {
      throw new ForbiddenException('Firma de webhook faltante');
    }

    const parts = Object.fromEntries(
      xSignature.split(',').map((part) => {
        const [key, value] = part.split('=');
        return [key.trim(), value?.trim()];
      }),
    );

    const manifest = `id:${dataId.toLowerCase()};request-id:${xRequestId};ts:${parts.ts};`;
    const secret = this.configService.getOrThrow<string>('mercadoPago.webhookSecret');
    const expectedSignature = createHmac('sha256', secret).update(manifest).digest('hex');

    if (expectedSignature !== parts.v1) {
      throw new ForbiddenException('Firma de webhook inválida');
    }
  }

  async handleWebhook(dataId: string, type: string): Promise<void> {
    if (type !== 'payment') return; // ignoramos otros eventos (merchant_order, etc.)

    const paymentClient = new MPPayment(this.mpClient);
    const mpPayment = await paymentClient.get({ id: dataId });

    const orderId = mpPayment.external_reference;
    const mpStatus = mpPayment.status ?? 'pending';

    if (!orderId) return;

    const order = await this.ordersService.findByIdRaw(orderId);
    if (!order) return;

    let payment = await this.paymentsRepo.findOne({ where: { externalId: String(mpPayment.id) } });
    if (!payment) {
      payment = this.paymentsRepo.create({
        order,
        provider: 'mercado_pago',
        externalId: String(mpPayment.id),
      });
    }

    const previousPaymentStatus = payment.status;

    payment.status = MP_STATUS_TO_PAYMENT_STATUS[mpStatus] ?? PaymentStatus.PENDING;
    payment.amount = mpPayment.transaction_amount ?? order.total;
    payment.rawPayload = mpPayment as unknown as Record<string, unknown>;
    await this.paymentsRepo.save(payment);

    const newOrderStatus = MP_STATUS_TO_ORDER_STATUS[mpStatus];
    if (newOrderStatus && newOrderStatus !== order.status) {
      await this.ordersService.updateStatus(order.id, newOrderStatus);
    }

    // 🚀 NOTIFICACIÓN COMPLETA POR TELEGRAM AL APROBAR EL PAGO
    if (mpStatus === 'approved' && previousPaymentStatus !== PaymentStatus.APPROVED) {

      // 1. Armamos el listado detallado de productos
      const itemsList = order.items && order.items.length > 0
        ? order.items.map((item, index) => {
          const variantDesc = item.variantDesc ? ` (${item.variantDesc})` : '';
          const sku = item.variant?.sku ?? 'Sin SKU';
          return (
            `  <b>${index + 1}. ${item.productName}</b>${variantDesc}\n` +
            `     • SKU: <code>${sku}</code>\n` +
            `     • Cantidad: ${item.quantity} u. | Precio unit: $${item.unitPrice}`
          );
        }).join('\n\n')
        : '  • <i>Sin detalle de productos</i>';

      // 2. Formateamos la dirección completa
      const address = order.address;
      const fullAddress = address
        ? `${address.street} ${address.number}${address.floorApt ? ' ' + address.floorApt : ''}, ${address.city} (${address.province})`
        : 'No especificada';

      // 3. Formateamos la fecha en hora de Argentina
      const formattedDate = new Date().toLocaleString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      // 4. Armamos la plantilla HTML completa
      const message =
        `🎉 <b>¡NUEVA VENTA APROBADA!</b>\n\n` +
        `📅 <b>Fecha:</b> ${formattedDate}\n` +
        `📦 <b>Pedido #:</b> <code>${order.orderNumber ?? order.id}</code>\n` +
        `💳 <b>Método:</b> ${mpPayment.payment_method_id?.toUpperCase() ?? 'Mercado Pago'}\n` +
        `💰 <b>TOTAL:</b> $${payment.amount}\n\n` +

        `👤 <b>DATOS DEL CLIENTE:</b>\n` +
        `• <b>Nombre:</b> ${order.user?.name ?? 'Cliente'}\n` +
        `• <b>Email:</b> ${order.user?.email ?? 'Sin Email'}\n` +
        `• <b>Teléfono:</b> ${order.user?.phone ?? 'Sin Teléfono'}\n` +
        `• <b>Dirección:</b> ${fullAddress}\n\n` +

        `🛒 <b>PRODUCTOS COMPRADOS:</b>\n\n` +
        `${itemsList}`;

      await this.sendTelegramNotification(message);
    }
  }

  // 📩 Método privado para llamar a la API de Telegram Bot
  private async sendTelegramNotification(message: string): Promise<void> {
    const token = this.configService.get<string>('TELEGRAM_BOT_TOKEN');
    const chatId = this.configService.get<string>('TELEGRAM_CHAT_ID');

    if (!token || !chatId) {
      this.logger.warn('⚠️ No se enviaron alertas de Telegram: Faltan TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID en la configuración.');
      return;
    }

    try {
      const url = `https://api.telegram.org/bot${token}/sendMessage`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: message,
          parse_mode: 'HTML',
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        this.logger.error(`❌ Falló respuesta de Telegram API: ${errText}`);
      } else {
        this.logger.log('✅ Mensaje enviado a Telegram con éxito');
      }
    } catch (error: any) {
      this.logger.error(`❌ Error enviando mensaje a Telegram: ${error.message}`);
    }
  }
}
