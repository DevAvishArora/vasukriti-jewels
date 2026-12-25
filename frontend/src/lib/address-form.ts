import { z } from 'zod';
import { phoneValueProblem, phoneValueToE164 } from '@/lib/phone';

/** A six-digit Indian PIN code; the first digit is never 0 (the backend's rule too). */
export const PINCODE = /^[1-9]\d{5}$/;

/**
 * The delivery address fields, checked as the backend checks them (address and order routes):
 * shared by the account's address book and the checkout's new address.
 */
export const addressFieldsSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters'),
  phone: z.string().superRefine((value, ctx) => {
    const problem = phoneValueProblem(value, true);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  }),
  addressLine1: z.string().trim().min(5, 'Address must be at least 5 characters'),
  addressLine2: z.string().optional(),
  city: z.string().trim().min(2, 'City is required'),
  state: z.string().trim().min(2, 'State is required'),
  pincode: z.string().trim().regex(PINCODE, 'Please provide a valid 6-digit pincode'),
});

export type AddressFieldsValues = z.infer<typeof addressFieldsSchema>;

export const EMPTY_ADDRESS: AddressFieldsValues = {
  fullName: '',
  phone: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  pincode: '',
};

/** The fields as the API takes them: trimmed, the phone in E.164. */
export function addressForApi<T extends AddressFieldsValues>(values: T): T {
  return {
    ...values,
    fullName: values.fullName.trim(),
    phone: phoneValueToE164(values.phone) ?? values.phone.trim(),
    addressLine1: values.addressLine1.trim(),
    addressLine2: (values.addressLine2 ?? '').trim(),
    city: values.city.trim(),
    state: values.state.trim(),
    pincode: values.pincode.trim(),
  };
}

/** India's states and union territories, offered as suggestions in the State field. */
export const INDIAN_STATES = [
  'Andaman and Nicobar Islands',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
] as const;
