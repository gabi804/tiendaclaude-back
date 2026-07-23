import { Order, OrderStatus } from '../../orders/entities/order.entity';

const STATUS_LABELS: Record<OrderStatus, string> = {
  [OrderStatus.PENDING]: 'Pendiente de pago',
  [OrderStatus.PAID]: 'Pago aprobado',
  [OrderStatus.PROCESSING]: 'En preparación',
  [OrderStatus.SHIPPED]: 'Enviado',
  [OrderStatus.DELIVERED]: 'Entregado',
  [OrderStatus.CANCELLED]: 'Cancelado',
  [OrderStatus.REJECTED]: 'Pago rechazado',
  [OrderStatus.REFUNDED]: 'Reembolsado',
};

export function orderStatusChangeTemplate(order: Order): string {
  const statusLabel = STATUS_LABELS[order.status] ?? order.status;
  const trackingInfo = order.trackingNumber
    ? `<p>Número de seguimiento: <strong>${order.trackingNumber}</strong></p>`
    : '';

  return `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #222;">
      <h2 style="font-weight:600;">Actualización de tu pedido</h2>
      <p>Tu pedido <strong>${order.orderNumber}</strong> ahora está: <strong>${statusLabel}</strong></p>
      ${trackingInfo}
      <p style="margin-top:24px; color:#666; font-size:14px;">
        Podés ver el detalle completo desde tu cuenta, en la sección "Mis pedidos".
      </p>
    </div>
  `;
}
