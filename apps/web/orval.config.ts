import { defineConfig } from 'orval';

export default defineConfig({
  products: {
    input: '../../packages/contracts/openapi.yaml',
    output: {
      target: './src/api/generated/products.ts',
      schemas: './src/api/generated/model',
      client: 'react-query',
      httpClient: 'axios',
      mode: 'split',
      override: {
        mutator: {
          path: './src/api/axios-instance.ts',
          name: 'axiosInstance',
        },
      },
    },
  },
});
