import { customApiCall } from './customApiCall.js';
import { createCustomer, getCustomer, searchCustomers, updateCustomer } from './customers.js';
import { createInvoice, getInvoice } from './invoices.js';
import {
  createPaymentIntent,
  createPaymentLink,
  createRefund,
  deactivatePaymentLink,
  getPaymentIntent,
  getPayout,
} from './payments.js';
import { createPrice, createProduct } from './products.js';
import { cancelSubscription, createSubscription, searchSubscriptions } from './subscriptions.js';

export const stripeActionDefinitions = [
  createCustomer,
  createInvoice,
  searchCustomers,
  searchSubscriptions,
  getCustomer,
  updateCustomer,
  createPaymentIntent,
  createProduct,
  createPrice,
  createSubscription,
  cancelSubscription,
  getInvoice,
  getPayout,
  createRefund,
  createPaymentLink,
  deactivatePaymentLink,
  getPaymentIntent,
  customApiCall,
] as const;
