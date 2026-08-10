import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LessThan, Repository } from 'typeorm';
import { Order, OrderStatus, ShippingMethod } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { Address } from '../users/entities/address.entity';
import { ProductVariant } from '../products/entities/product-variant.entity';
import { CartService } from '../cart/cart.service';
import { CouponsService } from '../coupons/coupons.service';
import { UsersService } from '../users/users.service';
import { EmailsService } from '../emails/emails.service';
import { NotificationsService } from '../notifications/notifications.service';
import { TelegramService } from '../notifications/telegram.service';
import { AuthService, AuthTokens } from '../auth/auth.service';
import { User } from '../users/entities/user.entity';
import { NotificationType } from '../notifications/entities/notification.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { CreateGuestOrderDto } from './dto/create-guest-order.dto';
import { QueryOrdersDto } from './dto/query-orders.dto';
import { PaginatedResult } from '../../common/interfaces/paginated-result.interface';

// Tarifas planas de envío. En una siguiente iteración esto puede resolverse
// dinámicamente contra un módulo de Shipping / API de un correo (ej. Andreani, Correo Argentino).
const SHIPPING_RATES: Record<ShippingMethod, number> = {
  [ShippingMethod.STANDARD]: 2500,
  [ShippingMethod.EXPRESS]: 5500,
};

// Minutos que un pedido puede quedar "pending" antes de considerarse abandonado.
const ORDER_EXPIRATION_MINUTES = 60;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order) private ordersRepo: Repository<Order>,
    @InjectRepository(OrderItem) private orderItemsRepo: Repository<OrderItem>,
    @InjectRepository(Address) private addressesRepo: Repository<Address>,
    @InjectRepository(ProductVariant) private variantsRepo: Repository<ProductVariant>,
    private cartService: CartService,
    private couponsService: CouponsService,
    private usersService: UsersService,
    private emailsService: EmailsService,
    private notificationsService: NotificationsService,
    private telegramService: TelegramService,
    private authService: AuthService,
  ) {}

  async createFromCart(userId: string, dto: CreateOrderDto): Promise<Order> {
    const address = await this.addressesRepo.findOne({
      where: { id: dto.addressId, user: { id: userId } },
    });
    if (!address) throw new NotFoundException('Dirección no encontrada');

    const cart = await this.cartService.getOrCreateCart(userId);
    const { totals } = await this.cartService.getTotalsFor(cart.id);

    if (!cart.items || cart.items.length === 0) {
      throw new BadRequestException('El carrito está vacío');
    }

    // Re-validamos stock al momento del checkout: pudo haber cambiado desde
    // que se agregó al carrito.
    for (const item of cart.items) {
      const variant = await this.variantsRepo.findOne({ where: { id: item.variant.id } });
      if (!variant || variant.stock < item.quantity) {
        throw new BadRequestException(
          `"${item.variant.product?.name ?? 'Producto'}" ya no tiene stock suficiente`,
        );
      }
    }

    const shippingCost = SHIPPING_RATES[dto.shippingMethod];
    const total = Math.max(totals.subtotal - totals.discountTotal + shippingCost, 0);

    const order = this.ordersRepo.create({
      user: { id: userId } as any,
      address,
      coupon: cart.appliedCoupon,
      orderNumber: await this.generateOrderNumber(),
      status: OrderStatus.PENDING,
      subtotal: totals.subtotal,
      shippingCost,
      discountTotal: totals.discountTotal,
      total,
      shippingMethod: dto.shippingMethod,
      items: cart.items.map((item) =>
        this.orderItemsRepo.create({
          variant: item.variant,
          productName: item.variant.product?.name ?? '',
          variantDesc: `${item.variant.color} / ${item.variant.size}`,
          unitPrice: Number(item.variant.priceOverride ?? item.variant.product?.price ?? 0),
          quantity: item.quantity,
        }),
      ),
    });

    const savedOrder = await this.ordersRepo.save(order);

    // Reservamos stock inmediatamente al crear el pedido (no al confirmarse el pago),
    // para no vender de más mientras el pago está pendiente. Si el pago se rechaza
    // o el pedido se cancela, el stock se devuelve (ver OrdersService.updateStatus).
    for (const item of cart.items) {
      await this.variantsRepo.decrement({ id: item.variant.id }, 'stock', item.quantity);
    }

    if (cart.appliedCoupon) {
      await this.couponsService.incrementUsage(cart.appliedCoupon.id);
    }

    await this.cartService.clear(userId);

    const user = await this.usersService.findById(userId);
    if (user) {
      // No usamos "await" acá a propósito: si el email o Telegram tardan (ej. SMTP
      // mal configurado, timeout de red), NO queremos que el comprador espere esos
      // segundos/minutos para ver la confirmación de su pedido. Corren en paralelo,
      // sin bloquear la respuesta.
      this.emailsService
        .sendOrderConfirmation(savedOrder, user.email)
        .catch((err) => console.error('Error enviando email de confirmación:', err));

      this.telegramService
        .sendNewOrderNotification({
          order: savedOrder,
          buyerName: user.name,
          buyerPhone: user.phone,
          buyerEmail: user.email,
        })
        .catch((err) => console.error('Error enviando notificación de Telegram:', err));
    }

    return savedOrder;
  }

  /**
   * Checkout sin registro previo: crea (o reutiliza) una cuenta liviana con
   * los datos del comprador, le agrega la dirección dada, fusiona el carrito
   * de invitado a esa cuenta, y reutiliza createFromCart para el resto del
   * flujo (validación de stock, snapshot, descuento de stock, emails, etc).
   * Devuelve el pedido + tokens para loguear automáticamente al comprador.
   */
  async createGuestOrder(
    sessionToken: string,
    dto: CreateGuestOrderDto,
  ): Promise<{ order: Order; user: User; tokens: AuthTokens }> {
    if (!sessionToken) {
      throw new BadRequestException('Falta identificar el carrito de invitado');
    }

    const user = await this.usersService.findOrCreateGuest({
      name: dto.name,
      email: dto.email,
      phone: dto.phone,
    });

    const address = await this.usersService.addAddress(user.id, {
      street: dto.street,
      number: dto.number,
      floorApt: dto.floorApt,
      city: dto.city,
      province: dto.province,
      postalCode: dto.postalCode,
      isDefault: true,
    });

    await this.cartService.mergeGuestCartIntoUser(user.id, sessionToken);

    const order = await this.createFromCart(user.id, {
      addressId: address.id,
      shippingMethod: dto.shippingMethod,
    });

    const tokens = await this.authService.issueTokensForUser(user);

    return { order, user, tokens };
  }

  async findMine(userId: string, query: QueryOrdersDto): Promise<PaginatedResult<Order>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const [data, total] = await this.ordersRepo.findAndCount({
      where: { user: { id: userId } },
      relations: { items: true, address: true, payments: true },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async findOneForUser(userId: string, orderId: string): Promise<Order> {
    const order = await this.ordersRepo.findOne({
      where: { id: orderId, user: { id: userId } },
      relations: { items: { variant: { product: true } }, address: true, payments: true },
    });
    if (!order) throw new NotFoundException('Pedido no encontrado');
    return order;
  }

  async findAllForAdmin(query: QueryOrdersDto): Promise<PaginatedResult<Order>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const qb = this.ordersRepo
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.items', 'items')
      .leftJoinAndSelect('order.user', 'user')
      .leftJoinAndSelect('order.payments', 'payments')
      .orderBy('order.createdAt', 'DESC');

    if (query.status) {
      qb.andWhere('order.status = :status', { status: query.status });
    }

    if (query.search) {
      qb.andWhere(
        '(order.orderNumber LIKE :search OR user.name LIKE :search OR user.email LIKE :search)',
        { search: `%${query.search}%` },
      );
    }

    if (query.dateFrom) {
      qb.andWhere('order.createdAt >= :dateFrom', { dateFrom: new Date(query.dateFrom) });
    }

    if (query.dateTo) {
      // Incluimos el día completo de "hasta" (23:59:59), no solo la medianoche.
      const endOfDay = new Date(query.dateTo);
      endOfDay.setHours(23, 59, 59, 999);
      qb.andWhere('order.createdAt <= :dateTo', { dateTo: endOfDay });
    }

    qb.skip((page - 1) * limit).take(limit);

    const [data, total] = await qb.getManyAndCount();

    return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async findOneForAdmin(orderId: string): Promise<Order> {
    const order = await this.ordersRepo.findOne({
      where: { id: orderId },
      relations: { items: { variant: { product: true } }, address: true, payments: true, user: true },
    });
    if (!order) throw new NotFoundException('Pedido no encontrado');
    return order;
  }

  async updateStatus(
    orderId: string,
    status: OrderStatus,
    trackingNumber?: string,
  ): Promise<Order> {
    const order = await this.ordersRepo.findOne({
      where: { id: orderId },
      relations: { items: { variant: true }, user: true },
    });
    if (!order) throw new NotFoundException('Pedido no encontrado');

    const previousStatus = order.status;

    const isRestockingStatus =
      (status === OrderStatus.CANCELLED || status === OrderStatus.REJECTED) &&
      order.status !== OrderStatus.CANCELLED &&
      order.status !== OrderStatus.REJECTED;

    if (isRestockingStatus) {
      for (const item of order.items) {
        await this.variantsRepo.increment({ id: item.variant.id }, 'stock', item.quantity);
      }
    }

    order.status = status;
    if (trackingNumber !== undefined) order.trackingNumber = trackingNumber;

    const savedOrder = await this.ordersRepo.save(order);

    if (previousStatus !== status) {
      await this.notificationsService.create(
        order.user.id,
        NotificationType.ORDER_STATUS,
        `Pedido ${order.orderNumber} actualizado`,
        `Tu pedido ahora está: ${status}`,
      );
      // Igual que arriba: no bloqueamos el cambio de estado esperando el email.
      this.emailsService
        .sendOrderStatusChange(savedOrder, order.user.email)
        .catch((err) => console.error('Error enviando email de cambio de estado:', err));

      // El aviso de Telegram de "pago aprobado" lo manda payments.service.ts
      // directamente en el webhook (con más detalle: método de pago, etc).
      // Si lo mandáramos también acá, llegarían dos mensajes por cada venta.
    }

    return savedOrder;
  }

  /** Usado internamente por PaymentsService al procesar el webhook de Mercado Pago. */
  async findByIdRaw(orderId: string): Promise<Order | null> {
    return this.ordersRepo.findOne({
      where: { id: orderId },
      relations: { items: { variant: true }, address: true, user: true },
    });
  }

  /**
   * Corre sola cada 10 minutos: cualquier pedido que quedó "pending" (nunca se
   * pagó, ni se rechazó, ni se canceló) por más de ORDER_EXPIRATION_MINUTES,
   * se marca como rechazado y se le devuelve el stock — para no dejar
   * mercadería "reservada" para siempre por un pago que nunca se completó.
   *
   * OJO — caso borde conocido: si alguien paga justo después de que su pedido
   * ya expiró acá, el webhook de Mercado Pago lo va a marcar "paid" igual,
   * pero el stock ya se devolvió antes y no se vuelve a descontar. Con una
   * ventana de 60 minutos esto debería ser rarísimo, pero si en algún momento
   * ves un pedido pagado con stock "de más", es por este motivo.
   */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async expireAbandonedOrders(): Promise<void> {
    const cutoff = new Date(Date.now() - ORDER_EXPIRATION_MINUTES * 60 * 1000);

    const abandoned = await this.ordersRepo.find({
      where: { status: OrderStatus.PENDING, createdAt: LessThan(cutoff) },
    });

    for (const order of abandoned) {
      await this.updateStatus(order.id, OrderStatus.REJECTED);
    }

    if (abandoned.length > 0) {
      this.logger.log(`Se marcaron ${abandoned.length} pedido(s) abandonado(s) como rechazados.`);
    }
  }

  /**
   * Genera un número de pedido correlativo por año (ej. ORD-2026-00001).
   * NOTA: bajo alta concurrencia esto puede generar colisiones (race condition
   * entre el COUNT y el INSERT). Para producción con tráfico alto, reemplazar
   * por una secuencia atómica en base de datos o un UUID corto + timestamp.
   */
  private async generateOrderNumber(): Promise<string> {
    const year = new Date().getFullYear();
    const startOfYear = new Date(year, 0, 1);

    const countThisYear = await this.ordersRepo
      .createQueryBuilder('order')
      .where('order.createdAt >= :startOfYear', { startOfYear })
      .getCount();

    const sequence = String(countThisYear + 1).padStart(5, '0');
    return `ORD-${year}-${sequence}`;
  }
}
