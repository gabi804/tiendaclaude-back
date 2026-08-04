import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Cart } from './entities/cart.entity';
import { CartItem } from './entities/cart-item.entity';
import { ProductVariant } from '../products/entities/product-variant.entity';
import { CouponsService } from '../coupons/coupons.service';
import { AddCartItemDto } from './dto/add-cart-item.dto';

export interface CartTotals {
  subtotal: number;
  discountTotal: number;
  shippingCost: number;
  total: number;
}

export interface CartWithTotals {
  cart: Cart;
  totals: CartTotals;
}

@Injectable()
export class CartService {
  constructor(
    @InjectRepository(Cart) private cartsRepo: Repository<Cart>,
    @InjectRepository(CartItem) private itemsRepo: Repository<CartItem>,
    @InjectRepository(ProductVariant) private variantsRepo: Repository<ProductVariant>,
    private couponsService: CouponsService,
  ) { }

  /**
   * Genera un session token nuevo para un invitado que todavía no tiene carrito.
   * El frontend debe guardarlo (localStorage) y reenviarlo en el header
   * `x-session-token` en cada request siguiente.
   */
  generateGuestToken(): string {
    return randomUUID();
  }

  async getOrCreateCart(userId?: string | null, sessionToken?: string): Promise<Cart> {
    if (userId) {
      let cart = await this.cartsRepo.findOne({
        where: { user: { id: userId } },
        relations: this.cartRelations(),
      });
      if (!cart) {
        cart = await this.cartsRepo.save(this.cartsRepo.create({ user: { id: userId } as any }));
        cart = await this.cartsRepo.findOne({ where: { id: cart.id }, relations: this.cartRelations() });
      }
      return cart!;
    }

    if (!sessionToken) {
      throw new BadRequestException(
        'Falta el header x-session-token para identificar el carrito de invitado',
      );
    }

    let cart = await this.cartsRepo.findOne({
      where: { sessionToken },
      relations: this.cartRelations(),
    });
    if (!cart) {
      cart = await this.cartsRepo.save(this.cartsRepo.create({ sessionToken }));
      cart = await this.cartsRepo.findOne({ where: { id: cart.id }, relations: this.cartRelations() });
    }
    return cart!;
  }

  async addItem(
    userId: string | null,
    sessionToken: string | undefined,
    dto: AddCartItemDto,
  ): Promise<CartWithTotals> {
    const cart = await this.getOrCreateCart(userId, sessionToken);

    const variant = await this.variantsRepo.findOne({
      where: { id: dto.variantId },
      relations: { product: true },
    });
    if (!variant) throw new NotFoundException('Variante no encontrada');

    let item = cart.items?.find((i) => i.variant.id === variant.id);
    const desiredQuantity = (item?.quantity ?? 0) + dto.quantity;

    if (desiredQuantity > variant.stock) {
      throw new BadRequestException(
        `Solo hay ${variant.stock} unidades disponibles de esta variante`,
      );
    }

    if (item) {
      item.quantity = desiredQuantity;
      await this.itemsRepo.save(item);
    } else {
      item = this.itemsRepo.create({ cart, variant, quantity: dto.quantity });
      await this.itemsRepo.save(item);
    }

    return this.getTotalsFor(cart.id);
  }

  async updateItemQuantity(
    userId: string | null,
    sessionToken: string | undefined,
    itemId: string,
    quantity: number,
  ): Promise<CartWithTotals> {
    const cart = await this.getOrCreateCart(userId, sessionToken);
    const item = await this.itemsRepo.findOne({
      where: { id: itemId, cart: { id: cart.id } },
      relations: { variant: true },
    });
    if (!item) throw new NotFoundException('Ítem no encontrado en el carrito');

    if (quantity > item.variant.stock) {
      throw new BadRequestException(
        `Solo hay ${item.variant.stock} unidades disponibles de esta variante`,
      );
    }

    item.quantity = quantity;
    await this.itemsRepo.save(item);

    return this.getTotalsFor(cart.id);
  }

  async removeItem(
    userId: string | null,
    sessionToken: string | undefined,
    itemId: string,
  ): Promise<CartWithTotals> {
    const cart = await this.getOrCreateCart(userId, sessionToken);
    const item = await this.itemsRepo.findOne({ where: { id: itemId, cart: { id: cart.id } } });
    if (!item) throw new NotFoundException('Ítem no encontrado en el carrito');

    await this.itemsRepo.remove(item);
    return this.getTotalsFor(cart.id);
  }

  async clear(userId: string | null, sessionToken?: string): Promise<CartWithTotals> {
    const cart = await this.getOrCreateCart(userId, sessionToken);
    await this.itemsRepo.delete({ cart: { id: cart.id } });
    cart.appliedCoupon = null;
    await this.cartsRepo.save(cart);
    return this.getTotalsFor(cart.id);
  }

  async applyCoupon(
    userId: string | null,
    sessionToken: string | undefined,
    code: string,
  ): Promise<CartWithTotals> {
    const cart = await this.getOrCreateCart(userId, sessionToken);
    const subtotal = this.computeSubtotal(cart);

    const coupon = await this.couponsService.validateForAmount(code, subtotal);
    cart.appliedCoupon = coupon;
    await this.cartsRepo.save(cart);

    return this.getTotalsFor(cart.id);
  }

  async removeCoupon(userId: string | null, sessionToken?: string): Promise<CartWithTotals> {
    const cart = await this.getOrCreateCart(userId, sessionToken);
    cart.appliedCoupon = null;
    await this.cartsRepo.save(cart);
    return this.getTotalsFor(cart.id);
  }

  /**
   * Se llama al hacer login: transfiere los ítems del carrito de invitado
   * (identificado por sessionToken) al carrito del usuario recién autenticado.
   */
  async mergeGuestCartIntoUser(userId: string, sessionToken: string): Promise<CartWithTotals> {
    const guestCart = await this.cartsRepo.findOne({
      where: { sessionToken },
      relations: this.cartRelations(),
    });

    const userCart = await this.getOrCreateCart(userId);

    if (guestCart) {
      for (const guestItem of guestCart.items) {
        const existing = userCart.items?.find((i) => i.variant.id === guestItem.variant.id);
        const combinedQty = Math.min(
          (existing?.quantity ?? 0) + guestItem.quantity,
          guestItem.variant.stock,
        );
        if (existing) {
          existing.quantity = combinedQty;
          await this.itemsRepo.save(existing);
        } else {
          await this.itemsRepo.save(
            this.itemsRepo.create({ cart: userCart, variant: guestItem.variant, quantity: combinedQty }),
          );
        }
      }
      await this.cartsRepo.remove(guestCart);
    }

    return this.getTotalsFor(userCart.id);
  }

  async getTotalsFor(cartId: string): Promise<CartWithTotals> {
    const cart = await this.cartsRepo.findOne({
      where: { id: cartId },
      relations: this.cartRelations(),
    });
    if (!cart) throw new NotFoundException('Carrito no encontrado');

    const subtotal = this.computeSubtotal(cart);
    let discountTotal = 0;

    if (cart.appliedCoupon) {
      try {
        const coupon = await this.couponsService.validateForAmount(cart.appliedCoupon.code, subtotal);
        discountTotal = this.couponsService.calculateDiscount(coupon, subtotal);
      } catch {
        // El cupón dejó de ser válido (expiró, se agotó, etc.) entre que se aplicó y ahora.
        cart.appliedCoupon = null;
        await this.cartsRepo.save(cart);
      }
    }

    // El costo de envío se calcula en el módulo Checkout/Orders según método elegido.
    const shippingCost = 0;
    const total = Math.max(subtotal - discountTotal + shippingCost, 0);

    return { cart, totals: { subtotal, discountTotal, shippingCost, total } };
  }

  private computeSubtotal(cart: Cart): number {
    return (cart.items ?? []).reduce((sum, item) => {
      const unitPrice = Number(item.variant.priceOverride ?? item.variant.product?.price ?? 0);
      return sum + unitPrice * item.quantity;
    }, 0);
  }

  /*private cartRelations() {
    return {
      items: { variant: { product: true } },
      appliedCoupon: true,
    } as const;
  }*/
  private cartRelations() {
    return {
      items: {
        variant: {
          product: {
            images: true,
          },
        },
      },
      appliedCoupon: true,
    } as const;
  }
}
