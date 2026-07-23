import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Product } from './product.entity';
import { ProductImage } from './product-image.entity';

@Entity('product_variants')
@Unique(['product', 'color', 'size'])
export class ProductVariant {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => Product, (product) => product.variants, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product!: Product;

  @Column({ type: 'varchar', length: 50 })
  color!: string;

  @Column({ type: 'varchar', length: 20 })
  size!: string;

  @Column({ type: 'varchar', length: 60, unique: true })
  sku!: string;

  @Column({ type: 'int', default: 0 })
  stock!: number;

  @Column({ name: 'price_override', type: 'decimal', precision: 12, scale: 2, nullable: true })
  priceOverride!: number | null;

  @OneToMany(() => ProductImage, (image) => image.variant)
  images!: ProductImage[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
