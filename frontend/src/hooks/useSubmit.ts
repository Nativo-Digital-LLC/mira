import { useState } from 'react';
import { getErrorMessage } from '../lib/api';

/** Wraps an async action with its pending and error state. */
export function useSubmit<T>(action: (values: T) => Promise<unknown>) {
  const [isPending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (values: T) => {
    setPending(true);
    setError(null);
    try {
      await action(values);
    } catch (reason) {
      setError(getErrorMessage(reason));
    } finally {
      setPending(false);
    }
  };
  return { submit, isPending, error };
}
