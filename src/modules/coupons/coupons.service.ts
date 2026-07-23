import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Coupon, DiscountType } from './entities/coupon.entity';
import { CreateCouponDto } from './dto/create-coupon.dto';
import { UpdateCouponDto } from './dto/update-coupon.dto';

@Injectable()
export class CouponsService {
  constructor(@InjectRepository(Coupon) private couponsRepo: Repository<Coupon>) {}

  findAll(): Promise<Coupon[]> {
    return this.couponsRepo.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: number): Promise<Coupon> {
    const coupon = await this.couponsRepo.findOne({ where: { id } });
    if (!coupon) throw new NotFoundException('Cupón no encontrado');
    return coupon;
  }

  async create(dto: CreateCouponDto): Promise<Coupon> {
    const existing = await this.couponsRepo.findOne({ where: { code: dto.code.toUpperCase() } });
    if (existing) throw new BadRequestException('Ya existe un cupón con ese código');

    const coupon = this.couponsRepo.create({
      code: dto.code.toUpperCase(),
      discountType: dto.discountType,
      discountValue: dto.discountValue,
      minPurchase: dto.minPurchase ?? 0,
      usageLimit: dto.usageLimit ?? null,
      expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      isActive: dto.isActive ?? true,
    });

    return this.couponsRepo.save(coupon);
  }

  async update(id: number, dto: UpdateCouponDto): Promise<Coupon> {
    const coupon = await this.findOne(id);

    if (dto.code) coupon.code = dto.code.toUpperCase();
    if (dto.discountType) coupon.discountType = dto.discountType;
    if (dto.discountValue !== undefined) coupon.discountValue = dto.discountValue;
    if (dto.minPurchase !== undefined) coupon.minPurchase = dto.minPurchase;
    if (dto.usageLimit !== undefined) coupon.usageLimit = dto.usageLimit;
    if (dto.expiresAt !== undefined) {
      coupon.expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    }
    if (dto.isActive !== undefined) coupon.isActive = dto.isActive;

    return this.couponsRepo.save(coupon);
  }

  async remove(id: number): Promise<void> {
    const coupon = await this.findOne(id);
    await this.couponsRepo.remove(coupon);
  }

  /**
   * Valida que un cupón sea aplicable a un subtotal dado.
   * No incrementa used_count acá: eso se hace recién cuando se confirma
   * el pedido (módulo Orders), para no "gastar" usos de cupones en carritos
   * que nunca se convierten en compra.
   */
  async validateForAmount(code: string, subtotal: number): Promise<Coupon> {
    const coupon = await this.couponsRepo.findOne({ where: { code: code.toUpperCase() } });

    if (!coupon || !coupon.isActive) {
      throw new BadRequestException('Cupón inválido');
    }

    if (coupon.expiresAt && coupon.expiresAt < new Date()) {
      throw new BadRequestException('El cupón expiró');
    }

    if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
      throw new BadRequestException('El cupón alcanzó su límite de usos');
    }

    if (subtotal < Number(coupon.minPurchase)) {
      throw new BadRequestException(
        `El cupón requiere una compra mínima de $${coupon.minPurchase}`,
      );
    }

    return coupon;
  }

  calculateDiscount(coupon: Coupon, subtotal: number): number {
    if (coupon.discountType === DiscountType.PERCENTAGE) {
      return Math.round(subtotal * (Number(coupon.discountValue) / 100) * 100) / 100;
    }
    return Math.min(Number(coupon.discountValue), subtotal);
  }

  async incrementUsage(id: number): Promise<void> {
    await this.couponsRepo.increment({ id }, 'usedCount', 1);
  }
}
