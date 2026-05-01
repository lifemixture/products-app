import {
  Box,
  Button,
  Container,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography,
} from '@mui/material';
import { useState } from 'react';
import { useProductsControllerList } from '../api/generated/products';
import { CreateProductDialog } from '../components/CreateProductDialog';
import { DeleteProductDialog } from '../components/DeleteProductDialog';
import { SafeHtml } from '../components/SafeHtml';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const formatPrice = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export function ProductsPage() {
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [createOpen, setCreateOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: number; name: string } | null>(null);

  const { data, isLoading, isError, error } = useProductsControllerList({
    page: page + 1,
    limit: pageSize,
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;

  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
        <Typography variant="h4">Products</Typography>
        <Button variant="contained" onClick={() => setCreateOpen(true)}>
          Create Product
        </Button>
      </Stack>

      {isError && (
        <Typography color="error" sx={{ mb: 2 }}>
          Failed to load products: {String(error)}
        </Typography>
      )}

      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell>
              <TableCell>Description</TableCell>
              <TableCell align="right" width={120}>
                Price
              </TableCell>
              <TableCell width={200}>Created</TableCell>
              <TableCell width={80} />
            </TableRow>
          </TableHead>
          <TableBody>
            {isLoading && items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} align="center">
                  Loading…
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} align="center">
                  No products yet
                </TableCell>
              </TableRow>
            ) : (
              items.map((p) => (
                <TableRow key={p.id} hover>
                  <TableCell>{p.name}</TableCell>
                  <TableCell>
                    <Box
                      sx={{
                        maxWidth: 300,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <SafeHtml html={p.description} />
                    </Box>
                  </TableCell>
                  <TableCell align="right">{formatPrice(p.priceCents)}</TableCell>
                  <TableCell>{new Date(p.createdAt).toLocaleString()}</TableCell>
                  <TableCell align="right">
                    <IconButton
                      size="small"
                      color="error"
                      onClick={() => setPendingDelete({ id: p.id, name: p.name })}
                    >
                      🗑
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <TablePagination
          component="div"
          count={total}
          page={page}
          onPageChange={(_, newPage) => setPage(newPage)}
          rowsPerPage={pageSize}
          onRowsPerPageChange={(e) => {
            setPageSize(parseInt(e.target.value, 10));
            setPage(0);
          }}
          rowsPerPageOptions={PAGE_SIZE_OPTIONS}
        />
      </TableContainer>

      <CreateProductDialog open={createOpen} onClose={() => setCreateOpen(false)} />
      <DeleteProductDialog product={pendingDelete} onClose={() => setPendingDelete(null)} />
    </Container>
  );
}
