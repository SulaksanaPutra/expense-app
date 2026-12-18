"use client";

import * as React from "react";

export function useExpenseReceiptState(
  initialReceiptUrl: string | null,
  onClearServerError: () => void,
) {
  const [existingReceiptUrl, setExistingReceiptUrl] = React.useState<
    string | null
  >(initialReceiptUrl);
  const [attachedFile, setAttachedFile] = React.useState<File | null>(null);
  const [receiptError, setReceiptError] = React.useState<string | null>(null);
  const uploadedReceiptRef = React.useRef<{
    file: File;
    receiptUrl: string;
  } | null>(null);

  const handleSelectReceiptFile = (file: File | null) => {
    if (!file) return;
    setReceiptError(null);
    onClearServerError();
    uploadedReceiptRef.current = null;
    setAttachedFile(file);
  };

  const handleRemoveAttachedFile = () => {
    uploadedReceiptRef.current = null;
    setAttachedFile(null);
  };

  const handleRemoveAllReceipts = () => {
    uploadedReceiptRef.current = null;
    setAttachedFile(null);
    setExistingReceiptUrl(null);
  };

  const getCachedUpload = () => uploadedReceiptRef.current;

  const setCachedUpload = (
    uploaded: { file: File; receiptUrl: string } | null,
  ) => {
    uploadedReceiptRef.current = uploaded;
  };

  const failReceiptUpload = (error: string) => {
    uploadedReceiptRef.current = null;
    setAttachedFile(null);
    setReceiptError(error);
  };

  return {
    existingReceiptUrl,
    setExistingReceiptUrl,
    attachedFile,
    receiptError,
    setReceiptError,
    hasReceipt: Boolean(attachedFile || existingReceiptUrl),
    handleSelectReceiptFile,
    handleRemoveAttachedFile,
    handleRemoveAllReceipts,
    getCachedUpload,
    setCachedUpload,
    failReceiptUpload,
  };
}
