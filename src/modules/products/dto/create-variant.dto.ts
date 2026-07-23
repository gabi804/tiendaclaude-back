import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class CreateVariantDto {
  @ApiProperty({ example: 'Negro' })
  @IsString()
  color!: string;

  @ApiProperty({ example: 'M' })
  @IsString()
  size!: string;

  @ApiProperty({ example: 'REM-NEG-M' })
  @IsString()
  sku!: string;

  @ApiProperty({ example: 20 })
  @IsInt()
  @Min(0)
  stock!: number;

  @ApiProperty({ required: false, description: 'Si no se especifica, usa el precio del producto' })
  @IsOptional()
  @IsNumber()
  priceOverride?: number;
}
