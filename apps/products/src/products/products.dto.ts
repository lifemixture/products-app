import { createZodDto } from 'nestjs-zod';
import {
  ProductCreateSchema,
  ProductListQuerySchema,
  ProductListResponseSchema,
  ProductSchema,
} from '@app/contracts/products';

export class CreateProductDto extends createZodDto(ProductCreateSchema) {}
export class ListProductsQueryDto extends createZodDto(ProductListQuerySchema) {}
export class ProductDto extends createZodDto(ProductSchema) {}
export class ProductListResponseDto extends createZodDto(ProductListResponseSchema) {}
