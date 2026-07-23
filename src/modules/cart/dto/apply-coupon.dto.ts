import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class ApplyCouponDto {
  @ApiProperty({ example: 'VERANO20' })
  @IsString()
  code!: string;
}
