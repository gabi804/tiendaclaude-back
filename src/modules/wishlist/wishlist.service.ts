import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Wishlist } from './entities/wishlist.entity';
import { Product } from '../products/entities/product.entity';

@Injectable()
export class WishlistService {
  constructor(
    @InjectRepository(Wishlist) private wishlistRepo: Repository<Wishlist>,
    @InjectRepository(Product) private productsRepo: Repository<Product>,
  ) { }

  findMine(userId: string): Promise<Wishlist[]> {
    return this.wishlistRepo.find({
      where: { user: { id: userId } },
      relations: {
        product: {
          images: true,   // 👈 Carga las imágenes (para que se vea la foto)
          variants: true, // 👈 Carga las variantes (para el botón "Agregar" y stock)
          brand: true,    // 👈 Carga la marca (si la mostrás en la tarjeta)
          category: true, // 👈 Carga la categoría
        },
      },
      order: { createdAt: 'DESC' },
    });
  }

  async add(userId: string, productId: string): Promise<Wishlist> {
    const product = await this.productsRepo.findOne({ where: { id: productId } });
    if (!product) throw new NotFoundException('Producto no encontrado');

    const existing = await this.wishlistRepo.findOne({
      where: { user: { id: userId }, product: { id: productId } },
    });
    if (existing) throw new BadRequestException('El producto ya está en tus favoritos');

    const entry = this.wishlistRepo.create({ user: { id: userId } as any, product });
    return this.wishlistRepo.save(entry);
  }

  async remove(userId: string, productId: string): Promise<void> {
    const entry = await this.wishlistRepo.findOne({
      where: { user: { id: userId }, product: { id: productId } },
    });
    if (!entry) throw new NotFoundException('El producto no está en tus favoritos');
    await this.wishlistRepo.remove(entry);
  }
}
