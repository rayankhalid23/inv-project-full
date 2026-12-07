import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { mockOrderApi, mockFetchEmployeesApi, mockUseAuth } = vi.hoisted(() => ({
  mockOrderApi: {
    getOrders: vi.fn(),
    getOrderSummaryCounts: vi.fn(),
    getInventoryStats: vi.fn(),
    getDarbServices: vi.fn(),
    getDarbCities: vi.fn(),
    getDeliveryDrivers: vi.fn(),
  },
  mockFetchEmployeesApi: vi.fn(),
  mockUseAuth: vi.fn(),
}));

vi.mock('../api/orderApi', () => ({
  orderApi: mockOrderApi,
  mapStatusToArabic: (s) => s,
}));
vi.mock('../api/userApi', () => ({
  fetchEmployeesApi: mockFetchEmployeesApi,
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));
vi.mock('../hooks/useQrScanner', () => ({
  default: () => ({
    start: vi.fn(),
    stop: vi.fn(),
    isScanning: false,
    error: null,
  }),
}));
vi.mock('react-hot-toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));

import SalesPage from '../pages/SalesPage';

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('SalesPage — employee & date filter permissions', () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    globalThis.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };

    mockOrderApi.getOrders.mockResolvedValue([]);
    mockOrderApi.getOrderSummaryCounts.mockResolvedValue({
      all: 0, pending: 0, in_preparation: 0, prepared: 0,
      shipped: 0, on_hold: 0, delivered: 0, cancelled: 0,
    });
    mockOrderApi.getInventoryStats.mockResolvedValue({});
    mockOrderApi.getDarbServices.mockResolvedValue({ services: [] });
    mockOrderApi.getDarbCities.mockResolvedValue({ cities: [] });
    mockOrderApi.getDeliveryDrivers.mockResolvedValue([]);
    mockFetchEmployeesApi.mockResolvedValue({
      users: [
        { id: 10, name: 'أحمد المبيعات', role_id: 3 },
        { id: 11, name: 'سالم التوصيل', role_id: 4 },
      ],
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it('shows employee and date filters for Manager (role_id=2) and filters orders by employee & date', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 2, name: 'المدير', role_id: 2 } });

    await act(async () => {
      root.render(<SalesPage />);
    });
    await flush();

    const employeeSelect = [...container.querySelectorAll('select')].find((s) =>
      s.textContent.includes('كل الموظفين')
    );
    const dateInput = container.querySelector('input[aria-label="تصفية حسب التاريخ"]');

    expect(employeeSelect).toBeTruthy();
    expect(dateInput).toBeTruthy();
    expect(employeeSelect.textContent).toContain('أحمد المبيعات');
    expect(employeeSelect.textContent).toContain('سالم التوصيل');

    mockOrderApi.getOrders.mockClear();
    mockOrderApi.getOrderSummaryCounts.mockClear();

    const nativeSelectSetter = Object.getOwnPropertyDescriptor(
      window.HTMLSelectElement.prototype,
      'value'
    ).set;
    await act(async () => {
      nativeSelectSetter.call(employeeSelect, '10');
      employeeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();

    const nativeInputSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value'
    ).set;
    await act(async () => {
      nativeInputSetter.call(dateInput, '2026-12-07');
      dateInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();

    expect(mockOrderApi.getOrders).toHaveBeenCalledWith(
      expect.objectContaining({
        employee_id: 10,
        date_filter: '2026-12-07',
      })
    );
    expect(mockOrderApi.getOrderSummaryCounts).toHaveBeenCalledWith(
      expect.objectContaining({
        employee_id: 10,
        date_filter: '2026-12-07',
      })
    );
  });

  it('shows employee and date filters for Admin (role_id=1)', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 1, name: 'المدير العام', role_id: 1 } });

    await act(async () => {
      root.render(<SalesPage />);
    });
    await flush();

    const employeeSelect = [...container.querySelectorAll('select')].find((s) =>
      s.textContent.includes('كل الموظفين')
    );
    const dateInput = container.querySelector('input[aria-label="تصفية حسب التاريخ"]');

    expect(employeeSelect).toBeTruthy();
    expect(dateInput).toBeTruthy();
  });

  it('hides employee and date filters for regular Staff (role_id=3)', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 3, name: 'موظف', role_id: 3 } });

    await act(async () => {
      root.render(<SalesPage />);
    });
    await flush();

    const employeeSelect = [...container.querySelectorAll('select')].find((s) =>
      s.textContent.includes('كل الموظفين')
    );
    const dateInput = container.querySelector('input[aria-label="تصفية حسب التاريخ"]');

    expect(employeeSelect).toBeFalsy();
    expect(dateInput).toBeFalsy();
  });
});
