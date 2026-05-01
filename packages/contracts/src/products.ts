import { z } from 'zod';

export const ProductCreateSchema = z.object({
  name: z.string().min(3).max(200),
  description: z.string().min(1),
  priceCents: z.number().int().positive(),
});
export type ProductCreate = z.infer<typeof ProductCreateSchema>;

export const ProductSchema = ProductCreateSchema.extend({
  id: z.number().int().positive(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Product = z.infer<typeof ProductSchema>;

export const ProductListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ProductListQuery = z.infer<typeof ProductListQuerySchema>;

export const ProductListResponseSchema = z.object({
  items: z.array(ProductSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  limit: z.number().int().min(1),
});
export type ProductListResponse = z.infer<typeof ProductListResponseSchema>;
