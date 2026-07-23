import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import slugify from 'slugify';
import { Brand } from './entities/brand.entity';
import { CreateBrandDto } from './dto/create-brand.dto';
import { UpdateBrandDto } from './dto/update-brand.dto';

@Injectable()
export class BrandsService {
  constructor(@InjectRepository(Brand) private brandsRepo: Repository<Brand>) {}

  findAll(): Promise<Brand[]> {
    return this.brandsRepo.find({ order: { name: 'ASC' } });
  }

  async findOne(id: number): Promise<Brand> {
    const brand = await this.brandsRepo.findOne({ where: { id } });
    if (!brand) throw new NotFoundException('Marca no encontrada');
    return brand;
  }

  async create(dto: CreateBrandDto): Promise<Brand> {
    const slug = await this.generateUniqueSlug(dto.name);
    const brand = this.brandsRepo.create({
      name: dto.name,
      logoUrl: dto.logoUrl ?? null,
      slug,
    });
    return this.brandsRepo.save(brand);
  }

  async update(id: number, dto: UpdateBrandDto): Promise<Brand> {
    const brand = await this.findOne(id);

    if (dto.name && dto.name !== brand.name) {
      brand.name = dto.name;
      brand.slug = await this.generateUniqueSlug(dto.name, id);
    }
    if (dto.logoUrl !== undefined) {
      brand.logoUrl = dto.logoUrl;
    }

    return this.brandsRepo.save(brand);
  }

  async remove(id: number): Promise<void> {
    const brand = await this.findOne(id);
    await this.brandsRepo.remove(brand);
  }

  private async generateUniqueSlug(name: string, excludeId?: number): Promise<string> {
    const baseSlug = slugify(name, { lower: true, strict: true });
    let slug = baseSlug;
    let counter = 1;

    while (
      await this.brandsRepo
        .findOne({ where: { slug } })
        .then((found) => !!found && found.id !== excludeId)
    ) {
      slug = `${baseSlug}-${counter++}`;
    }

    return slug;
  }
}
