import { uploadAttachment } from './attachments.js';
import { createOrUpdateContact, findContact, findOrCreateContact } from './contacts.js';
import { allocateCreditNote, createCreditNote } from './creditNotes.js';
import { customApiCall } from './customApiCall.js';
import {
  addInvoiceItems,
  createBill,
  createOrUpdateInvoice,
  createRepeatingInvoice,
  findInvoice,
  getInvoiceHistory,
  sendInvoiceEmail,
  updateInvoice,
} from './invoices.js';
import { createItem, findItem } from './items.js';
import { createBankTransaction, createBankTransfer, createPayment } from './payments.js';
import { createProject } from './projects.js';
import { createPurchaseOrder, findPurchaseOrder, updatePurchaseOrder } from './purchaseOrders.js';
import { createQuote } from './quotes.js';

export const xeroActions = [
  createOrUpdateContact,
  createOrUpdateInvoice,
  allocateCreditNote,
  createBankTransfer,
  createQuote,
  sendInvoiceEmail,
  createBill,
  createPayment,
  createPurchaseOrder,
  updatePurchaseOrder,
  uploadAttachment,
  addInvoiceItems,
  createCreditNote,
  createItem,
  createProject,
  updateInvoice,
  createRepeatingInvoice,
  findContact,
  findInvoice,
  findItem,
  findPurchaseOrder,
  getInvoiceHistory,
  createBankTransaction,
  findOrCreateContact,
  customApiCall,
];
