import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
} from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { enqueueSnackbar } from 'notistack';
import { useCallback } from 'react';
import {
  getProductsControllerListQueryKey,
  useProductsControllerDelete,
} from '../api/generated/products';

interface DeleteProductDialogProps {
  product: { id: number; name: string } | null;
  onClose: () => void;
}

export function DeleteProductDialog({ product, onClose }: DeleteProductDialogProps) {
  const queryClient = useQueryClient();

  const mutation = useProductsControllerDelete<Error>({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getProductsControllerListQueryKey() });
        enqueueSnackbar('Product deleted', { variant: 'success' });
        onClose();
      },
      onError: (err) => {
        enqueueSnackbar(err.message || 'Failed to delete product', { variant: 'error' });
      },
    },
  });

  const handleConfirm = useCallback(() => {
    if (product) {
      mutation.mutate({ id: product.id });
    }
  }, [product, mutation]);

  return (
    <Dialog open={!!product} onClose={onClose}>
      <DialogTitle>Delete product?</DialogTitle>
      <DialogContent>
        <DialogContentText>
          Are you sure you want to delete <strong>{product?.name}</strong>? This action cannot be
          undone.
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={mutation.isPending}>
          Cancel
        </Button>
        <Button
          color="error"
          variant="contained"
          onClick={handleConfirm}
          disabled={mutation.isPending}
        >
          {mutation.isPending ? 'Deleting…' : 'Delete'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
