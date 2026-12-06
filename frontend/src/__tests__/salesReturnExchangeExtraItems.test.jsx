import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { mockOrderApi } = vi.hoisted(() => ({
  mockOrderApi: {
    getOrderDetails: vi.fn(),
    getAllProductsWithVariants: vi.fn(),
    createSalesReturnExchange: vi.fn(),
  },
}));

vi.mock('../api/orderApi', () => ({ orderApi: mockOrderApi }));
vi.mock('react-hot-toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import SalesReturnExchangeModal from '../components/sales/SalesReturnExchangeModal';

const PRODUCTS = [
  {
    id: 7,
    name: 'حقيبة يد',
    code: 'BAG7',
    price: 85,
    colors: [{ color_name: 'بيج', variants: [{ id: 701, size_name: 'واحد', quantity_available: 3 }] }],
  },
];

const ORDER = {
  id: 1042,
  items: [
    { id: 11, product_name: 'فستان سهرة', price_at_order: 120, quantity: 1, remaining_returnable: 1, item_direction: 'outbound', color_name: 'أسود', size: 'M' },
  ],
};

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const clickText = async (container, text) => {
  const nodes = [...container.querySelectorAll('button'), ...container.querySelectorAll('div, span')];
  const el = nodes.find((n) => n.textContent.trim() === text);
  if (!el) throw new Error(`not found: ${text}`);
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  return el;
};

describe('SalesReturnExchangeModal — extra new items', () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    mockOrderApi.getOrderDetails.mockResolvedValue(ORDER);
    mockOrderApi.getAllProductsWithVariants.mockResolvedValue(PRODUCTS);
    mockOrderApi.createSalesReturnExchange.mockResolvedValue({ message: 'ok', order_id: 2000 });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it('adds a new product in return mode and sends it as is_addition', async () => {
    await act(async () => {
      root.render(<SalesReturnExchangeModal isOpen initialOrder={{ id: 1042 }} onClose={() => {}} />);
    });
    await flush();

    await clickText(container, 'رواجع فقط');
    // تحديد الفستان كراجع
    const row = [...container.querySelectorAll('div.cursor-pointer')].find((n) => n.textContent.includes('فستان سهرة'));
    await act(async () => row.dispatchEvent(new MouseEvent('click', { bubbles: true })));

    await clickText(container, 'إضافة منتج جديد للطلبية');
    await flush();
    expect(container.textContent).toContain('يُحجز من المخزون عند التأكيد');
    // البحث بكود المنتج يفتح النتيجة مباشرة بمقاساتها
    const search = container.querySelector('[data-testid="picker-search"]');
    expect(search).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(search, 'bag7');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const sizeBtn = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('واحد'));
    await act(async () => sizeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true })));

    const section = container.querySelector('[data-testid="extra-items-section"]');
    expect(section.textContent).toContain('حقيبة يد');
    expect(section.textContent).toContain('جديد');
    // 85 إضافي - 120 راجع = -35
    expect(container.textContent).toContain('-35 د.ل');

    const plus = section.querySelector('button[aria-label="زيادة"]');
    await act(async () => plus.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    // 170 - 120 = +50
    expect(container.textContent).toContain('+50 د.ل');

    const submit = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('تأكيد وإنشاء'));
    await act(async () => submit.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await flush();

    expect(mockOrderApi.createSalesReturnExchange).toHaveBeenCalledTimes(1);
    const [orderId, payload] = mockOrderApi.createSalesReturnExchange.mock.calls[0];
    expect(orderId).toBe(1042);
    expect(payload.request_mode).toBe('mixed');
    expect(payload.return_items).toEqual([{ order_item_id: 11, quantity: 1 }]);
    expect(payload.exchange_items).toEqual([
      { variant_id: 701, quantity: 2, allow_inspection: false, allow_try_on: false, is_addition: true },
    ]);
  });
});
