import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Review } from './entities/review.entity';
import { Product } from '../products/entities/product.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { OrderStatus } from '../orders/entities/order.entity';
import { CreateReviewDto } from './dto/create-review.dto';
import { PaginatedResult } from '../../common/interfaces/paginated-result.interface';

const VERIFIED_PURCHASE_STATUSES = [
  OrderStatus.PAID,
  OrderStatus.PROCESSING,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];

@Injectable()
export class ReviewsService {
  constructor(
    @InjectRepository(Review) private reviewsRepo: Repository<Review>,
    @InjectRepository(Product) private productsRepo: Repository<Product>,
    @InjectRepository(OrderItem) private orderItemsRepo: Repository<OrderItem>,
  ) {}

  async create(userId: string, productId: string, dto: CreateReviewDto): Promise<Review> {
    const product = await this.productsRepo.findOne({ where: { id: productId } });
    if (!product) throw new NotFoundException('Producto no encontrado');

    const existing = await this.reviewsRepo.findOne({
      where: { product: { id: productId }, user: { id: userId } },
    });
    if (existing) {
      throw new BadRequestException('Ya dejaste una reseña para este producto');
    }

    const purchaseCount = await this.orderItemsRepo
      .createQueryBuilder('item')
      .innerJoin('item.order', 'order')
      .innerJoin('item.variant', 'variant')
      .where('variant.product_id = :productId', { productId })
      .andWhere('order.user_id = :userId', { userId })
      .andWhere('order.status IN (:...statuses)', { statuses: VERIFIED_PURCHASE_STATUSES })
      .getCount();

    if (purchaseCount === 0) {
      throw new ForbiddenException('Solo podés dejar una reseña de productos que compraste');
    }

    const review = this.reviewsRepo.create({
      product,
      user: { id: userId } as any,
      rating: dto.rating,
      comment: dto.comment ?? null,
    });

    return this.reviewsRepo.save(review);
  }

  async findByProduct(
    productId: string,
    page = 1,
    limit = 10,
  ): Promise<PaginatedResult<Review>> {
    const [data, total] = await this.reviewsRepo.findAndCount({
      where: { product: { id: productId }, isApproved: true },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async getAverageRating(productId: string): Promise<{ average: number; count: number }> {
    const result = await this.reviewsRepo
      .createQueryBuilder('review')
      .where('review.product_id = :productId', { productId })
      .andWhere('review.isApproved = true')
      .select('AVG(review.rating)', 'average')
      .addSelect('COUNT(review.id)', 'count')
      .getRawOne<{ average: string | null; count: string }>();

    return {
      average: result?.average ? Math.round(Number(result.average) * 10) / 10 : 0,
      count: Number(result?.count ?? 0),
    };
  }

  async removeOwn(userId: string, reviewId: string): Promise<void> {
    const review = await this.reviewsRepo.findOne({
      where: { id: reviewId, user: { id: userId } },
    });
    if (!review) throw new NotFoundException('Reseña no encontrada');
    await this.reviewsRepo.remove(review);
  }

  // ---------- Admin ----------

  findPending(): Promise<Review[]> {
    return this.reviewsRepo.find({
      where: { isApproved: false },
      relations: { product: true },
      order: { createdAt: 'ASC' },
    });
  }

  async setApproval(reviewId: string, isApproved: boolean): Promise<Review> {
    const review = await this.reviewsRepo.findOne({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Reseña no encontrada');
    review.isApproved = isApproved;
    return this.reviewsRepo.save(review);
  }

  async removeAsAdmin(reviewId: string): Promise<void> {
    const review = await this.reviewsRepo.findOne({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Reseña no encontrada');
    await this.reviewsRepo.remove(review);
  }
}
