import { ProductCreateSchema, type ProductCreate } from '@app/contracts/products';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormHelperText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { enqueueSnackbar } from 'notistack';
import { Controller, useForm } from 'react-hook-form';
import {
  getProductsControllerListQueryKey,
  useProductsControllerCreate,
} from '../api/generated/products';
import { RichTextEditor } from './RichTextEditor';

interface CreateProductDialogProps {
  open: boolean;
  onClose: () => void;
}

export function CreateProductDialog({ open, onClose }: CreateProductDialogProps) {
  const queryClient = useQueryClient();
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProductCreate>({
    resolver: zodResolver(ProductCreateSchema),
    defaultValues: { name: '', description: '', priceCents: 0 },
    mode: 'onBlur',
  });

  const mutation = useProductsControllerCreate<Error>({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getProductsControllerListQueryKey() });
        enqueueSnackbar('Product created', { variant: 'success' });
        reset();
        onClose();
      },
      onError: (err) => {
        enqueueSnackbar(err.message || 'Failed to create product', { variant: 'error' });
      },
    },
  });

  const onSubmit = handleSubmit((data) => mutation.mutate({ data }));

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={onSubmit}>
        <DialogTitle>Create Product</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ mt: 1 }}>
            <Controller
              control={control}
              name="name"
              render={({ field }) => (
                <TextField
                  {...field}
                  label="Name"
                  fullWidth
                  error={!!errors.name}
                  helperText={errors.name?.message}
                />
              )}
            />

            <Controller
              control={control}
              name="description"
              render={({ field, fieldState }) => (
                <Stack spacing={0.5}>
                  <Typography variant="body2" color="text.secondary">
                    Description
                  </Typography>
                  <RichTextEditor
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={!!fieldState.error}
                  />
                  {fieldState.error && (
                    <FormHelperText error>{fieldState.error.message}</FormHelperText>
                  )}
                </Stack>
              )}
            />

            <Controller
              control={control}
              name="priceCents"
              render={({ field }) => (
                <TextField
                  type="number"
                  label="Price ($)"
                  fullWidth
                  value={field.value === 0 ? '' : (field.value / 100)}
                  onChange={(e) => {
                    const val = e.target.value;
                    field.onChange(val === '' ? 0 : Math.round(Number(val) * 100));
                  }}
                  onBlur={field.onBlur}
                  error={!!errors.priceCents}
                  helperText={errors.priceCents?.message}
                />
              )}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={isSubmitting}>
            {isSubmitting ? 'Creating…' : 'Create'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
