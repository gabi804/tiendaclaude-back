import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { ProductImage } from '../products/entities/product-image.entity';
import { Product } from '../products/entities/product.entity';
import { ProductVariant } from '../products/entities/product-variant.entity';
import { ReorderImagesDto } from './reorder-images.dto';

const UPLOAD_DIR = path.join(process.cwd(), 'uploads', 'products');
const MAX_WIDTH = 1200;
const WEBP_QUALITY = 82;

@Injectable()
export class ImagesService {
  constructor(
    @InjectRepository(ProductImage) private imagesRepo: Repository<ProductImage>,
    @InjectRepository(Product) private productsRepo: Repository<Product>,
    @InjectRepository(ProductVariant) private variantsRepo: Repository<ProductVariant>,
  ) {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
  }

  async upload(
    fileBuffer: Buffer,
    data: { productId: string; variantId?: string; altText?: string },
  ): Promise<ProductImage> {
    const product = await this.productsRepo.findOne({ where: { id: data.productId } });
    if (!product) throw new NotFoundException('Producto no encontrado');

    let variant: ProductVariant | null = null;
    if (data.variantId) {
      variant = await this.variantsRepo.findOne({ where: { id: data.variantId } });
      if (!variant) throw new NotFoundException('Variante no encontrada');
    }

    const filename = `${randomUUID()}.webp`;
    const fullPath = path.join(UPLOAD_DIR, filename);

    // Optimización: redimensiona (sin agrandar imágenes chicas) y convierte a WebP
    await sharp(fileBuffer)
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toFile(fullPath);

    const maxSortOrder = await this.imagesRepo
      .createQueryBuilder('image')
      .where('image.product_id = :productId', { productId: product.id })
      .select('MAX(image.sortOrder)', 'max')
      .getRawOne<{ max: number | null }>();

    const image = this.imagesRepo.create({
      product,
      variant,
      url: `/uploads/products/${filename}`,
      altText: data.altText ?? null,
      sortOrder: (maxSortOrder?.max ?? -1) + 1,
    });

    return this.imagesRepo.save(image);
  }

  async reorder(dto: ReorderImagesDto): Promise<void> {
    await Promise.all(
      dto.items.map((item) =>
        this.imagesRepo.update({ id: item.id }, { sortOrder: item.sortOrder }),
      ),
    );
  }

  async remove(id: string): Promise<void> {
    const image = await this.imagesRepo.findOne({ where: { id } });
    if (!image) throw new NotFoundException('Imagen no encontrada');

    const fullPath = path.join(process.cwd(), image.url.replace(/^\//, ''));
    fs.unlink(fullPath, () => {
      // si el archivo ya no existe en disco, no bloqueamos el borrado del registro
    });

    await this.imagesRepo.remove(image);
  }
}
