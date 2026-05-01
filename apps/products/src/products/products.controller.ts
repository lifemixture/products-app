import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { Product, ProductListResponse } from '@app/contracts/products';
import {
  CreateProductDto,
  ListProductsQueryDto,
  ProductDto,
  ProductListResponseDto,
} from './products.dto';
import { ProductsService } from './products.service';
import { SanitizeHtmlPipe } from './pipes/sanitize-html.pipe';

type RequestWithId = { id?: string };

@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly service: ProductsService) {}

  @Post()
  @ApiResponse({ status: 201, type: ProductDto })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 409, description: 'Product with this name already exists' })
  create(
    @Body(SanitizeHtmlPipe) input: CreateProductDto,
    @Req() req: RequestWithId,
  ): Promise<Product> {
    return this.service.create(input, req.id ?? randomUUID());
  }

  @Get()
  @ApiResponse({ status: 200, type: ProductListResponseDto })
  list(@Query() query: ListProductsQueryDto): Promise<ProductListResponse> {
    return this.service.list(query.page, query.limit);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  delete(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: RequestWithId,
  ): Promise<void> {
    return this.service.delete(id, req.id ?? randomUUID());
  }
}
