import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import slugify from 'slugify';
import { Product } from './entities/product.entity';
import { ProductVariant } from './entities/product-variant.entity';
import { Category } from '../categories/entities/category.entity';
import { Brand } from '../brands/entities/brand.entity';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { CreateVariantDto } from './dto/create-variant.dto';
import { ProductSortBy, QueryProductsDto } from './dto/query-products.dto';
import { PaginatedResult } from '../../common/interfaces/paginated-result.interface';

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product) private productsRepo: Repository<Product>,
    @InjectRepository(ProductVariant) private variantsRepo: Repository<ProductVariant>,
    @InjectRepository(Category) private categoriesRepo: Repository<Category>,
    @InjectRepository(Brand) private brandsRepo: Repository<Brand>,
  ) {}

  async create(dto: CreateProductDto): Promise<Product> {
    const category = await this.categoriesRepo.findOne({ where: { id: dto.categoryId } });
    if (!category) throw new NotFoundException('Categoría no encontrada');

    let brand: Brand | null = null;
    if (dto.brandId) {
      brand = await this.brandsRepo.findOne({ where: { id: dto.brandId } });
      if (!brand) throw new NotFoundException('Marca no encontrada');
    }

    const slug = await this.generateUniqueSlug(dto.name);

    const product = this.productsRepo.create({
      name: dto.name,
      slug,
      description: dto.description ?? null,
      price: dto.price,
      previousPrice: dto.previousPrice ?? null,
      discountPct: this.computeDiscountPct(dto.price, dto.previousPrice),
      category,
      brand,
      sku: dto.sku,
      barcode: dto.barcode ?? null,
      status: dto.status,
      gender: dto.gender,
      isFeatured: dto.isFeatured ?? false,
      variants: dto.variants.map((v) => this.variantsRepo.create(this.mapVariantDto(v))),
    });

    return this.productsRepo.save(product);
  }

  /** Catálogo público: solo productos activos. */
  async findAll(query: QueryProductsDto): Promise<PaginatedResult<Product>> {
    const qb = this.buildBaseQuery(query).andWhere('product.status = :status', { status: 'active' });
    return this.paginate(qb, query);
  }

  /**
   * Listado para el admin: incluye productos en cualquier estado (borrador,
   * activo, archivado), y la búsqueda por texto también matchea el SKU
   * (en el catálogo público esto no aplica, ahí solo se busca por nombre/descripción).
   */
  async findAllForAdmin(query: QueryProductsDto): Promise<PaginatedResult<Product>> {
    const qb = this.buildBaseQuery(query, { includeSkuInSearch: true });
    return this.paginate(qb, query);
  }

  async findBySlug(slug: string): Promise<Product> {
    const product = await this.productsRepo.findOne({
      where: { slug },
      relations: { category: true, brand: true, variants: { images: true }, images: true },
    });
    if (!product) throw new NotFoundException('Producto no encontrado');
    return product;
  }

  async findOne(id: string): Promise<Product> {
    const product = await this.productsRepo.findOne({
      where: { id },
      relations: { category: true, brand: true, variants: true, images: true },
    });
    if (!product) throw new NotFoundException('Producto no encontrado');
    return product;
  }

  async update(id: string, dto: UpdateProductDto): Promise<Product> {
    const product = await this.findOne(id);

    if (dto.categoryId) {
      const category = await this.categoriesRepo.findOne({ where: { id: dto.categoryId } });
      if (!category) throw new NotFoundException('Categoría no encontrada');
      product.category = category;
    }

    if (dto.brandId !== undefined) {
      if (dto.brandId === null) {
        product.brand = null;
      } else {
        const brand = await this.brandsRepo.findOne({ where: { id: dto.brandId } });
        if (!brand) throw new NotFoundException('Marca no encontrada');
        product.brand = brand;
      }
    }

    if (dto.name && dto.name !== product.name) {
      product.name = dto.name;
      product.slug = await this.generateUniqueSlug(dto.name, id);
    }

    if (dto.description !== undefined) product.description = dto.description;
    if (dto.sku) product.sku = dto.sku;
    if (dto.barcode !== undefined) product.barcode = dto.barcode;
    if (dto.status) product.status = dto.status;
    if (dto.gender) product.gender = dto.gender;
    if (dto.isFeatured !== undefined) product.isFeatured = dto.isFeatured;

    if (dto.price !== undefined || dto.previousPrice !== undefined) {
      const newPrice = dto.price ?? product.price;
      const newPreviousPrice = dto.previousPrice ?? product.previousPrice ?? undefined;
      product.price = newPrice;
      product.previousPrice = dto.previousPrice ?? product.previousPrice;
      product.discountPct = this.computeDiscountPct(newPrice, newPreviousPrice);
    }

    return this.productsRepo.save(product);
  }

  async remove(id: string): Promise<void> {
    const product = await this.findOne(id);
    await this.productsRepo.remove(product);
  }

  // ---------- Variantes ----------

  async addVariant(productId: string, dto: CreateVariantDto): Promise<ProductVariant> {
    const product = await this.findOne(productId);
    const variant = this.variantsRepo.create({ ...this.mapVariantDto(dto), product });
    return this.variantsRepo.save(variant);
  }

  async updateVariant(
    productId: string,
    variantId: string,
    dto: Partial<CreateVariantDto>,
  ): Promise<ProductVariant> {
    const variant = await this.variantsRepo.findOne({
      where: { id: variantId, product: { id: productId } },
      relations: { product: true },
    });
    if (!variant) throw new NotFoundException('Variante no encontrada');

    if (dto.color !== undefined) variant.color = dto.color;
    if (dto.size !== undefined) variant.size = dto.size;
    if (dto.sku !== undefined) variant.sku = dto.sku;
    if (dto.stock !== undefined) variant.stock = dto.stock;
    if (dto.priceOverride !== undefined) variant.priceOverride = dto.priceOverride;

    return this.variantsRepo.save(variant);
  }

  async removeVariant(productId: string, variantId: string): Promise<void> {
    const variant = await this.variantsRepo.findOne({
      where: { id: variantId, product: { id: productId } },
    });
    if (!variant) throw new NotFoundException('Variante no encontrada');

    const remainingCount = await this.variantsRepo.count({
      where: { product: { id: productId } },
    });
    if (remainingCount <= 1) {
      throw new BadRequestException('El producto necesita al menos una variante');
    }

    await this.variantsRepo.remove(variant);
  }

  // ---------- Helpers ----------

  /** Arma el query builder compartido por findAll (público) y findAllForAdmin. */
  private buildBaseQuery(
    query: QueryProductsDto,
    opts: { includeSkuInSearch?: boolean } = {},
  ): SelectQueryBuilder<Product> {
    const qb = this.productsRepo
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('product.variants', 'variant')
      .leftJoinAndSelect('product.images', 'image');

    if (query.search) {
      const searchClause = opts.includeSkuInSearch
        ? '(product.name LIKE :search OR product.description LIKE :search OR product.sku LIKE :search)'
        : '(product.name LIKE :search OR product.description LIKE :search)';
      qb.andWhere(searchClause, { search: `%${query.search}%` });
    }

    if (query.categoryId) {
      qb.andWhere('category.id = :categoryId', { categoryId: query.categoryId });
    }

    if (query.brandId) {
      qb.andWhere('brand.id = :brandId', { brandId: query.brandId });
    }

    if (query.gender) {
      qb.andWhere('product.gender = :gender', { gender: query.gender });
    }

    if (query.minPrice !== undefined) {
      qb.andWhere('product.price >= :minPrice', { minPrice: query.minPrice });
    }

    if (query.maxPrice !== undefined) {
      qb.andWhere('product.price <= :maxPrice', { maxPrice: query.maxPrice });
    }

    if (query.color) {
      qb.andWhere('variant.color = :color', { color: query.color });
    }

    if (query.size) {
      qb.andWhere('variant.size = :size', { size: query.size });
    }

    if (query.inStock) {
      qb.andWhere('variant.stock > 0');
    }

    switch (query.sortBy) {
      case ProductSortBy.PRICE_ASC:
        qb.orderBy('product.price', 'ASC');
        break;
      case ProductSortBy.PRICE_DESC:
        qb.orderBy('product.price', 'DESC');
        break;
      case ProductSortBy.BIGGEST_DISCOUNT:
        qb.orderBy('product.discountPct', 'DESC');
        break;
      case ProductSortBy.BEST_SELLING:
        // TODO: una vez con datos reales de ventas, ordenar por cantidad vendida
        // (join contra order_items). Por ahora cae a "newest".
        qb.orderBy('product.createdAt', 'DESC');
        break;
      case ProductSortBy.NEWEST:
      default:
        qb.orderBy('product.createdAt', 'DESC');
    }

    return qb;
  }

  private async paginate(
    qb: SelectQueryBuilder<Product>,
    query: QueryProductsDto,
  ): Promise<PaginatedResult<Product>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    // distinct porque los joins con variantes pueden duplicar filas del producto
    qb.distinct(true).skip((page - 1) * limit).take(limit);

    const [data, total] = await qb.getManyAndCount();

    return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  private mapVariantDto(dto: CreateVariantDto) {
    return {
      color: dto.color,
      size: dto.size,
      sku: dto.sku,
      stock: dto.stock,
      priceOverride: dto.priceOverride ?? null,
    };
  }

  private computeDiscountPct(price: number, previousPrice?: number | null): number {
    if (!previousPrice || previousPrice <= price) return 0;
    return Math.round(((previousPrice - price) / previousPrice) * 100 * 100) / 100;
  }

  private async generateUniqueSlug(name: string, excludeId?: string): Promise<string> {
    const baseSlug = slugify(name, { lower: true, strict: true });
    let slug = baseSlug;
    let counter = 1;

    while (
      await this.productsRepo
        .findOne({ where: { slug } })
        .then((found) => !!found && found.id !== excludeId)
    ) {
      slug = `${baseSlug}-${counter++}`;
    }

    return slug;
  }
}
