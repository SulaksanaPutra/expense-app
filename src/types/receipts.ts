export interface ReceiptObject {
  bucket: "receipts";
  storagePath: string;
  receiptUrl: string;
  ownerId: string;
  groupId: string;
  sizeBytes: number;
  contentType: string;
}
