import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID } from 'class-validator';

export class UploadImageDto {
  @ApiProperty({ description: 'ID del producto al que pertenece la imagen' })
  @IsUUID()
  productId!: string;

  @ApiProperty({ required: false, description: 'ID de variante, si la imagen es específica de un color' })
  @IsOptional()
  @IsUUID()
  variantId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  altText?: string;
}
