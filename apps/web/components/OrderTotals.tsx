import type { OrderDetailDto } from '@commerce-hub/contracts';
import { Money } from './ui';

export function OrderTotals({ order }: { order: OrderDetailDto }) {
  return (
    <table className="summary-table">
      <tbody>
        <tr>
          <td>Subtotal</td>
          <td className="num">
            <Money minor={order.subtotalMinor} />
          </td>
        </tr>
        {order.discountMinor > 0 && (
          <tr>
            <td>Discounts{order.promotionCodes.length > 0 && ` (${order.promotionCodes.join(', ')})`}</td>
            <td className="num">
              −<Money minor={order.discountMinor} />
            </td>
          </tr>
        )}
        <tr>
          <td>Shipping</td>
          <td className="num">
            <Money minor={order.shippingMinor} />
          </td>
        </tr>
        <tr>
          <td>Tax</td>
          <td className="num">
            <Money minor={order.taxMinor} />
          </td>
        </tr>
        <tr className="total">
          <td>Total</td>
          <td className="num">
            <Money minor={order.totalMinor} />
          </td>
        </tr>
        {order.refundedMinor > 0 && (
          <tr>
            <td>Refunded</td>
            <td className="num">
              −<Money minor={order.refundedMinor} />
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
