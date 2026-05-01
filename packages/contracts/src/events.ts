import { z } from 'zod';
import { ProductSchema } from './products';

const EventBase = z.object({
  occurredAt: z.string().datetime(),
  correlationId: z.string().min(1),
});

export const ProductCreatedEventSchema = EventBase.extend({
  type: z.literal('product.created'),
  productId: z.number().int().positive(),
  data: ProductSchema,
});
export type ProductCreatedEvent = z.infer<typeof ProductCreatedEventSchema>;

export const ProductDeletedEventSchema = EventBase.extend({
  type: z.literal('product.deleted'),
  productId: z.number().int().positive(),
});
export type ProductDeletedEvent = z.infer<typeof ProductDeletedEventSchema>;

export const ProductEventSchema = z.discriminatedUnion('type', [
  ProductCreatedEventSchema,
  ProductDeletedEventSchema,
]);
export type ProductEvent = z.infer<typeof ProductEventSchema>;
