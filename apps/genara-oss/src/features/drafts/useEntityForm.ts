"use client";

import { useState } from "react";
import { useModalDraft } from "@/components/ui";
import type { ErrorCode } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage, apiFieldErrors } from "@/utils/apiError";

type Config = {
  // Memory key of the form's own draft; nothing of it is persisted.
  draftKey: string;
  onClose: () => void;
  failureCode: ErrorCode;
};

/** The life of an entity form: its draft, saving and closing. */
export function useEntityForm({ draftKey, onClose, failureCode }: Config) {
  const draft = useModalDraft(draftKey);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const close = () => {
    draft.discard();
    onClose();
  };

  const clearFieldError = (key: string) => setFieldErrors(({ [key]: _cleared, ...rest }) => rest);

  // `save` writes the entity and may return the text of a success toast.
  const submit = async (save: () => Promise<string | void>) => {
    setFieldErrors({});
    setIsSubmitting(true);
    try {
      const message = await save();
      if (message) toast.success(message);
      close();
    } catch (error) {
      const errors = apiFieldErrors(error);
      if (Object.keys(errors).length > 0) setFieldErrors(errors);
      else toast.error(apiErrorMessage(error, failureCode));
    } finally {
      setIsSubmitting(false);
    }
  };

  return { draft, fieldErrors, setFieldErrors, clearFieldError, isSubmitting, submit, close };
}
