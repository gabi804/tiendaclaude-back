import { Order } from '../../orders/entities/order.entity';

export function orderConfirmationTemplate(order: Order): string {
  const itemsRows = order.items
    .map(
      (item) => `
        <tr>
          <td style="padding:8px 0;">${item.productName} (${item.variantDesc})</td>
          <td style="padding:8px 0;text-align:center;">${item.quantity}</td>
          <td style="padding:8px 0;text-align:right;">$${Number(item.unitPrice).toFixed(2)}</td>
        </tr>`,
    )
    .join('');

  return `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #222;">
      <h2 style="font-weight:600;">¡Gracias por tu compra!</h2>
      <p>Confirmamos tu pedido <strong>${order.orderNumber}</strong>.</p>
      <table style="width:100%; border-collapse: collapse; margin: 16px 0;">
        <thead>
          <tr style="border-bottom: 1px solid #eee;">
            <th style="text-align:left; padding-bottom:8px;">Producto</th>
            <th style="text-align:center; padding-bottom:8px;">Cant.</th>
            <th style="text-align:right; padding-bottom:8px;">Precio</th>
          </tr>
        </thead>
        <tbody>${itemsRows}</tbody>
      </table>
      <table style="width:100%; border-collapse: collapse;">
        <tr><td>Subtotal</td><td style="text-align:right;">$${Number(order.subtotal).toFixed(2)}</td></tr>
        <tr><td>Envío</td><td style="text-align:right;">$${Number(order.shippingCost).toFixed(2)}</td></tr>
        <tr><td>Descuento</td><td style="text-align:right;">-$${Number(order.discountTotal).toFixed(2)}</td></tr>
        <tr style="font-weight:600;"><td>Total</td><td style="text-align:right;">$${Number(order.total).toFixed(2)}</td></tr>
      </table>
      <p style="margin-top:24px; color:#666; font-size:14px;">
        Te vamos a avisar por acá cuando el estado de tu pedido cambie.
      </p>
    </div>
  `;
}
