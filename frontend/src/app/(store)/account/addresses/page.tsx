'use client';

import { useState, useEffect } from 'react';
import { m, AnimatePresence } from 'framer-motion';
import { MapPin, Plus, Edit2, Trash2, Check } from 'lucide-react';
import { AccountLayout } from '@/components/client/account/account-layout';
import { useRequireAuth } from '@/hooks/use-require-auth';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import axiosInstance from '@/lib/axios-instance';
import { toast } from 'sonner';
import type { UseFormReturn } from 'react-hook-form';
import { AddressFields } from '@/components/client/forms/address-fields';
import { addressFieldsSchema, addressForApi, EMPTY_ADDRESS, type AddressFieldsValues } from '@/lib/address-form';
import { formatPhone } from '@/lib/phone';

// The same address rules as the checkout and the server (lib/address-form.ts), plus a label
const addressSchema = addressFieldsSchema.extend({
  label: z.enum(['home', 'work', 'other']),
  isDefault: z.boolean().optional(),
});

type AddressFormData = z.infer<typeof addressSchema>;

interface Address extends AddressFormData {
  _id: string;
}

export default function AddressesPage() {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const addressForm = useForm<AddressFormData>({
    resolver: zodResolver(addressSchema),
    // Checked when the shopper leaves a field, then as they correct it
    mode: 'onTouched',
    defaultValues: { ...EMPTY_ADDRESS, label: 'home', isDefault: false },
  });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = addressForm;

  const { ready } = useRequireAuth();
  useEffect(() => {
    // Only once logged in: a guest is sent to the login page instead
    if (ready) loadAddresses();
  }, [ready]);

  const loadAddresses = async () => {
    try {
      setLoading(true);
      const response = await axiosInstance.get('/addresses');
      const data = response.data.data;
      setAddresses(data?.addresses || []);
    } catch (error) {
      console.error('Failed to load addresses:', error);
      toast.error('Failed to load addresses');
    } finally {
      setLoading(false);
    }
  };

  const handleAddNew = () => {
    reset({
      label: 'home',
      fullName: '',
      phone: '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      state: '',
      pincode: '',
      isDefault: addresses.length === 0,
    });
    setEditingId(null);
    setShowForm(true);
  };

  const handleEdit = (address: Address) => {
    reset({
      label: address.label,
      fullName: address.fullName,
      phone: address.phone,
      addressLine1: address.addressLine1,
      addressLine2: address.addressLine2 || '',
      city: address.city,
      state: address.state,
      pincode: address.pincode,
      isDefault: address.isDefault,
    });
    setEditingId(address._id);
    setShowForm(true);
  };

  const handleCancel = () => {
    setShowForm(false);
    setEditingId(null);
    reset();
  };

  const onSubmit = async (form: AddressFormData) => {
    const data = addressForApi(form);
    try {
      if (editingId) {
        // Update existing address
        await axiosInstance.put(`/addresses/${editingId}`, data);
        toast.success('Address updated successfully');
      } else {
        // Add new address
        await axiosInstance.post('/addresses', data);
        toast.success('Address added successfully');
      }
      
      await loadAddresses();
      handleCancel();
    } catch (error: unknown) {
      console.error('Failed to save address:', error);
      const errorMessage = (error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Failed to save address';
      toast.error(errorMessage);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this address?')) {
      return;
    }

    try {
      await axiosInstance.delete(`/addresses/${id}`);
      toast.success('Address deleted successfully');
      await loadAddresses();
    } catch (error: unknown) {
      console.error('Failed to delete address:', error);
      const errorMessage = (error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Failed to delete address';
      toast.error(errorMessage);
    }
  };

  const handleSetDefault = async (id: string) => {
    try {
      await axiosInstance.patch(`/addresses/${id}/set-default`);
      toast.success('Default address updated');
      await loadAddresses();
    } catch (error: unknown) {
      console.error('Failed to set default address:', error);
      const errorMessage = (error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Failed to set default address';
      toast.error(errorMessage);
    }
  };

  const getLabelColor = (label: string) => {
    const colors = {
      home: 'bg-jade-200/30 text-jade-700 border border-jade-300',
      work: 'bg-jade-200/30 text-jade-700 border border-jade-300',
      other: 'bg-ivory text-ink border border-rule',
    };
    return colors[label as keyof typeof colors] || colors.other;
  };

  if (loading) {
    return (
      <AccountLayout>
        <div className="space-y-6">
          <div className="bg-paper border border-rule p-6">
            <div className="h-8 bg-ivory-deep animate-pulse w-1/3 mb-4" />
            <div className="h-4 bg-ivory-deep animate-pulse w-2/3" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {[1, 2].map((i) => (
              <div key={i} className="bg-paper border border-rule p-6">
                <div className="h-6 bg-ivory-deep animate-pulse w-1/2 mb-4" />
                <div className="space-y-2">
                  <div className="h-4 bg-ivory-deep animate-pulse" />
                  <div className="h-4 bg-ivory-deep animate-pulse w-3/4" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </AccountLayout>
    );
  }

  return (
    <AccountLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="bg-paper border border-rule p-4 sm:p-6">
          {/* The button drops under the heading on a narrow phone instead of leaving the card */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-normal text-jade-800 text-2xl flex items-center gap-2">
                <MapPin className="h-7 w-7 text-jade-800" strokeWidth={1} />
                Saved Addresses
              </h2>
              <p className="text-ink-muted mt-1">
                {addresses.length} {addresses.length === 1 ? 'address' : 'addresses'} saved
              </p>
            </div>
            {!showForm && (
              <button
                onClick={handleAddNew}
                className="sf-btn sf-btn-jade sf-btn-sm"
              >
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                Add New Address
              </button>
            )}
          </div>
        </div>

        {/* Add/Edit Form */}
        <AnimatePresence>
          {showForm && (
            <m.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="bg-paper border border-rule p-4 sm:p-6 overflow-hidden"
            >
              <h3 className="font-display font-normal text-jade-800 text-lg mb-6">
                {editingId ? 'Edit Address' : 'Add New Address'}
              </h3>

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                {/* Address Label */}
                <div>
                  <span className="sf-label" id="address-label-heading">
                    Save as
                  </span>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="address-label-heading">
                    {['home', 'work', 'other'].map((type) => (
                      <label
                        key={type}
                        className="flex min-h-11 cursor-pointer items-center gap-2 border border-rule bg-paper px-4 text-sm capitalize has-[:checked]:border-jade-800 has-[:checked]:bg-ivory has-[:checked]:text-jade-800"
                      >
                        <input type="radio" {...register('label')} value={type} className="h-4 w-4 accent-jade-800" />
                        {type}
                      </label>
                    ))}
                  </div>
                  {errors.label && (
                    <p className="text-sm text-ruby mt-1">{errors.label.message}</p>
                  )}
                </div>

                <AddressFields form={addressForm as unknown as UseFormReturn<AddressFieldsValues>} />

                {/* Set as Default */}
                <label htmlFor="isDefault" className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink">
                  <input type="checkbox" id="isDefault" {...register('isDefault')} className="h-5 w-5 accent-jade-800" />
                  Set as default address
                </label>

                {/* Form Actions */}
                <div className="grid grid-cols-2 gap-3 pt-2 sm:flex">
                  <button type="submit" disabled={isSubmitting} className="sf-btn sf-btn-jade">
                    {(() => {
                      if (isSubmitting) return 'Saving...';
                      if (editingId) return 'Update Address';
                      return 'Add Address';
                    })()}
                  </button>
                  <button type="button" onClick={handleCancel} disabled={isSubmitting} className="sf-btn sf-btn-line">
                    Cancel
                  </button>
                </div>
              </form>
            </m.div>
          )}
        </AnimatePresence>

        {/* Address List */}
        {addresses.length === 0 && !showForm ? (
          <m.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-paper border border-rule p-12 text-center"
          >
            <MapPin className="h-16 w-16 text-jade-300 mx-auto mb-4" strokeWidth={1} />
            <h3 className="font-display font-normal text-jade-800 text-xl mb-2">
              No addresses saved
            </h3>
            <p className="text-ink-muted mb-6">
              Add your delivery addresses for a faster checkout experience
            </p>
            <button
              onClick={handleAddNew}
              className="sf-btn sf-btn-jade"
            >
              <Plus className="h-4 w-4" strokeWidth={1.5} />
              Add Your First Address
            </button>
          </m.div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {addresses.map((address, index) => (
              <m.div
                key={address._id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                className="bg-paper border border-rule p-4 sm:p-6 hover:border-jade-800 transition-colors"
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <span className={`px-3 py-1 font-label text-xs uppercase tracking-[0.16em] ${getLabelColor(address.label)}`}>
                      {address.label}
                    </span>
                    {address.isDefault && (
                      <span className="flex items-center gap-1 bg-jade-800 px-3 py-1 font-label text-xs uppercase tracking-[0.16em] text-gilt-300">
                        <Check className="h-3 w-3" strokeWidth={2} />
                        Default
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleEdit(address)}
                      className="flex h-11 w-11 items-center justify-center hover:bg-ivory transition-colors"
                      aria-label="Edit address"
                    >
                      <Edit2 className="h-4 w-4 text-ink-muted" strokeWidth={1.5} />
                    </button>
                    <button
                      onClick={() => handleDelete(address._id)}
                      className="flex h-11 w-11 items-center justify-center hover:bg-ruby/5 transition-colors"
                      aria-label="Delete address"
                    >
                      <Trash2 className="h-4 w-4 text-ruby" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>

                <div className="space-y-2 text-ink">
                  <p className="font-normal text-ink">{address.fullName}</p>
                  <p>{address.addressLine1}</p>
                  {address.addressLine2 && <p>{address.addressLine2}</p>}
                  <p>
                    {address.city}, {address.state} - {address.pincode}
                  </p>
                  <p className="text-sm">Phone: {formatPhone(address.phone)}</p>
                </div>

                {!address.isDefault && (
                  <button
                    onClick={() => handleSetDefault(address._id)}
                    className="sf-btn sf-btn-line sf-btn-sm mt-4 w-full"
                  >
                    Set as Default
                  </button>
                )}
              </m.div>
            ))}
          </div>
        )}
      </div>
    </AccountLayout>
  );
}
