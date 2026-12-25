import axiosInstance from '@/lib/axios-instance';
import { deliveryCheckBody, type DeliveryCheck, type DeliveryLine } from '@/lib/shipping';

/** Asks whether the shop delivers to `pincode` for these pieces (backend utils/deliveryCheck.js). */
export async function checkDelivery(pincode: string, items: DeliveryLine[] = []): Promise<DeliveryCheck> {
  const response = await axiosInstance.post('/shipping/serviceability', deliveryCheckBody(pincode, items));
  return response.data.data as DeliveryCheck;
}
