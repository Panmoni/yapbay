import { useState } from 'react';
import { deleteOffer, Offer } from '@/api';
import { toApiError } from '@/api/errors';
import { toast } from 'sonner';

interface UseOfferDeletionOptions {
  setOffersState?: React.Dispatch<React.SetStateAction<Offer[]>>;
  onSuccess?: (message: string) => void;
  onError?: (message: string) => void;
}

export function useOfferDeletion({ setOffersState, onSuccess, onError }: UseOfferDeletionOptions) {
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteOffer = async (offerId: number) => {
    setIsDeleting(true);
    try {
      await deleteOffer(offerId);
      if (setOffersState) {
        setOffersState(prevOffers => prevOffers.filter(offer => offer.id !== offerId));
      }
      if (onSuccess) {
        onSuccess('Offer deleted successfully');
      }
    } catch (err) {
      const apiErr = toApiError(err);

      // The API refuses to delete an offer that still has active trades.
      // That is an expected outcome, not a failure: show the API's message
      // in a long toast and skip the generic error path.
      if (apiErr.code === 'offer_has_active_trades') {
        toast.error(apiErr.message, { duration: 10000 });
        return;
      }

      console.error('[useOfferDeletion] Delete failed:', err);
      if (onError) {
        onError(`Failed to delete offer: ${apiErr.message}`);
      }
    } finally {
      setIsDeleting(false);
    }
  };

  return { handleDeleteOffer, isDeleting };
}
