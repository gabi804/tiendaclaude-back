import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Banner } from './entities/banner.entity';
import { CreateBannerDto } from './dto/create-banner.dto';
import { UpdateBannerDto } from './dto/update-banner.dto';

@Injectable()
export class BannersService {
  constructor(@InjectRepository(Banner) private bannersRepo: Repository<Banner>) {}

  findActive(): Promise<Banner[]> {
    return this.bannersRepo.find({
      where: { isActive: true },
      order: { sortOrder: 'ASC' },
    });
  }

  findAll(): Promise<Banner[]> {
    return this.bannersRepo.find({ order: { sortOrder: 'ASC' } });
  }

  async create(dto: CreateBannerDto): Promise<Banner> {
    const banner = this.bannersRepo.create({
      title: dto.title ?? null,
      imageUrl: dto.imageUrl,
      linkUrl: dto.linkUrl ?? null,
      sortOrder: dto.sortOrder ?? 0,
      isActive: dto.isActive ?? true,
    });
    return this.bannersRepo.save(banner);
  }

  async update(id: number, dto: UpdateBannerDto): Promise<Banner> {
    const banner = await this.bannersRepo.findOne({ where: { id } });
    if (!banner) throw new NotFoundException('Banner no encontrado');

    if (dto.title !== undefined) banner.title = dto.title;
    if (dto.imageUrl !== undefined) banner.imageUrl = dto.imageUrl;
    if (dto.linkUrl !== undefined) banner.linkUrl = dto.linkUrl;
    if (dto.sortOrder !== undefined) banner.sortOrder = dto.sortOrder;
    if (dto.isActive !== undefined) banner.isActive = dto.isActive;

    return this.bannersRepo.save(banner);
  }

  async remove(id: number): Promise<void> {
    const banner = await this.bannersRepo.findOne({ where: { id } });
    if (!banner) throw new NotFoundException('Banner no encontrado');
    await this.bannersRepo.remove(banner);
  }
}
