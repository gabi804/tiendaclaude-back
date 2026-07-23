import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import slugify from 'slugify';
import { Category } from './entities/category.entity';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category) private categoriesRepo: Repository<Category>,
  ) {}

  findAll(): Promise<Category[]> {
    return this.categoriesRepo.find({
      relations: { parent: true, children: true },
      order: { name: 'ASC' },
    });
  }

  async findOne(id: number): Promise<Category> {
    const category = await this.categoriesRepo.findOne({
      where: { id },
      relations: { parent: true, children: true },
    });
    if (!category) throw new NotFoundException('Categoría no encontrada');
    return category;
  }

  async create(dto: CreateCategoryDto): Promise<Category> {
    const parent = await this.resolveParent(dto.parentId);
    const slug = await this.generateUniqueSlug(dto.name);

    const category = this.categoriesRepo.create({
      name: dto.name,
      description: dto.description ?? null,
      parent,
      slug,
    });

    return this.categoriesRepo.save(category);
  }

  async update(id: number, dto: UpdateCategoryDto): Promise<Category> {
    const category = await this.findOne(id);

    if (dto.parentId !== undefined) {
      if (dto.parentId === id) {
        throw new BadRequestException('Una categoría no puede ser padre de sí misma');
      }
      category.parent = await this.resolveParent(dto.parentId);
    }

    if (dto.name && dto.name !== category.name) {
      category.name = dto.name;
      category.slug = await this.generateUniqueSlug(dto.name, id);
    }

    if (dto.description !== undefined) {
      category.description = dto.description;
    }

    return this.categoriesRepo.save(category);
  }

  async remove(id: number): Promise<void> {
    const category = await this.findOne(id);
    await this.categoriesRepo.remove(category);
  }

  private async resolveParent(parentId?: number): Promise<Category | null> {
    if (!parentId) return null;
    const parent = await this.categoriesRepo.findOne({ where: { id: parentId } });
    if (!parent) throw new NotFoundException('Categoría padre no encontrada');
    return parent;
  }

  private async generateUniqueSlug(name: string, excludeId?: number): Promise<string> {
    const baseSlug = slugify(name, { lower: true, strict: true });
    let slug = baseSlug;
    let counter = 1;

    while (
      await this.categoriesRepo
        .findOne({ where: { slug } })
        .then((found) => !!found && found.id !== excludeId)
    ) {
      slug = `${baseSlug}-${counter++}`;
    }

    return slug;
  }
}
