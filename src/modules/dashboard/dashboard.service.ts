import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order, OrderStatus } from '../orders/entities/order.entity';
import { User } from '../users/entities/user.entity';
import { RoleName } from '../users/entities/role.entity';
import { Product, ProductStatus } from '../products/entities/product.entity';
import { ProductVariant } from '../products/entities/product-variant.entity';

// "Venta real" para efectos de reportes: pedidos que efectivamente se pagaron,
// sin importar en qué etapa logística estén después.
const REVENUE_STATUSES = [
  OrderStatus.PAID,
  OrderStatus.PROCESSING,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];

export type SalesRange = 'week' | 'month' | 'year';

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(Order) private ordersRepo: Repository<Order>,
    @InjectRepository(User) private usersRepo: Repository<User>,
    @InjectRepository(Product) private productsRepo: Repository<Product>,
    @InjectRepository(ProductVariant) private variantsRepo: Repository<ProductVariant>,
  ) {}

  async getSummary() {
    const [totalRevenue, totalOrders, totalCustomers, totalProducts] = await Promise.all([
      this.ordersRepo
        .createQueryBuilder('order')
        .where('order.status IN (:...statuses)', { statuses: REVENUE_STATUSES })
        .select('COALESCE(SUM(order.total), 0)', 'sum')
        .getRawOne<{ sum: string }>()
        .then((r) => Number(r?.sum ?? 0)),
      this.ordersRepo.count(),
      this.usersRepo.count({ where: { role: { name: RoleName.CUSTOMER } } }),
      this.productsRepo.count({ where: { status: ProductStatus.ACTIVE } }),
    ]);

    return { totalRevenue, totalOrders, totalCustomers, totalProducts };
  }

  async getSalesOverTime(range: SalesRange = 'month') {
    const qb = this.ordersRepo
      .createQueryBuilder('order')
      .where('order.status IN (:...statuses)', { statuses: REVENUE_STATUSES });

    if (range === 'year') {
      qb.andWhere('order.createdAt >= :from', {
        from: new Date(new Date().setMonth(new Date().getMonth() - 12)),
      })
        .select("DATE_FORMAT(order.createdAt, '%Y-%m')", 'period')
        .addSelect('SUM(order.total)', 'total')
        .addSelect('COUNT(order.id)', 'orders')
        .groupBy('period')
        .orderBy('period', 'ASC');
    } else {
      const days = range === 'week' ? 7 : 30;
      qb.andWhere('order.createdAt >= :from', {
        from: new Date(new Date().setDate(new Date().getDate() - days)),
      })
        .select('DATE(order.createdAt)', 'period')
        .addSelect('SUM(order.total)', 'total')
        .addSelect('COUNT(order.id)', 'orders')
        .groupBy('period')
        .orderBy('period', 'ASC');
    }

    const rows = await qb.getRawMany<{ period: string; total: string; orders: string }>();
    return rows.map((row) => ({
      period: row.period,
      total: Number(row.total),
      orders: Number(row.orders),
    }));
  }

  async getTopProducts(limit = 5) {
    const rows = await this.ordersRepo.manager
      .createQueryBuilder()
      .select('product.id', 'productId')
      .addSelect('product.name', 'productName')
      .addSelect('SUM(item.quantity)', 'unitsSold')
      .addSelect('SUM(item.unitPrice * item.quantity)', 'revenue')
      .from('order_items', 'item')
      .innerJoin('orders', 'order', 'order.id = item.order_id')
      .innerJoin('product_variants', 'variant', 'variant.id = item.variant_id')
      .innerJoin('products', 'product', 'product.id = variant.product_id')
      .where('order.status IN (:...statuses)', { statuses: REVENUE_STATUSES })
      .groupBy('product.id')
      .addGroupBy('product.name')
      .orderBy('unitsSold', 'DESC')
      .limit(limit)
      .getRawMany<{ productId: string; productName: string; unitsSold: string; revenue: string }>();

    return rows.map((row) => ({
      productId: row.productId,
      productName: row.productName,
      unitsSold: Number(row.unitsSold),
      revenue: Number(row.revenue),
    }));
  }

  async getOrdersByStatus() {
    const rows = await this.ordersRepo
      .createQueryBuilder('order')
      .select('order.status', 'status')
      .addSelect('COUNT(order.id)', 'count')
      .groupBy('order.status')
      .getRawMany<{ status: OrderStatus; count: string }>();

    return rows.map((row) => ({ status: row.status, count: Number(row.count) }));
  }

  async getLowStock(threshold = 5) {
    return this.variantsRepo
      .createQueryBuilder('variant')
      .innerJoinAndSelect('variant.product', 'product')
      .where('variant.stock <= :threshold', { threshold })
      .orderBy('variant.stock', 'ASC')
      .limit(50)
      .getMany();
  }
}
