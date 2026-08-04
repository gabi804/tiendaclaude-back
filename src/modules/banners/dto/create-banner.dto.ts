import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';

export class CreateBannerDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  title?: string;

  @ApiProperty({ description: 'URL externa o ruta devuelta por /banners/upload (ej. /uploads/banners/xxx.webp)' })
  @IsString()
  @MaxLength(500)
  imageUrl!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsUrl()
  linkUrl?: string;

  @ApiProperty({ required: false, default: 0 })
  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
