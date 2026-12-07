import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { mockCatalogApi } = vi.hoisted(() => ({
  mockCatalogApi: {
    exportProductsPdfLink: vi.fn(),
    exportProductsPdf: vi.fn(),
  },
}));

vi.mock('../api/catalogApi', () => ({ catalogApi: mockCatalogApi }));

import CatalogExportSheet from '../pages/Products/components/CatalogExportSheet';

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('CatalogExportSheet (link & download only + reset on reopen)', () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it('shows only نسخ رابط PDF and تنزيل PDF (no image share) and clears previous link on reopen', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    mockCatalogApi.exportProductsPdfLink.mockResolvedValue({
      token: 'abc12345',
      url: '/p/abc12345.pdf',
      size_bytes: 512000,
    });

    await act(async () => {
      root.render(
        <CatalogExportSheet
          isOpen
          filters={{ catalog_ids: '1', size_names: 'M' }}
          onClose={() => {}}
          onSuccess={() => {}}
        />
      );
    });

    // لا يوجد زر مشاركة كصور
    expect(container.textContent).not.toContain('مشاركة كصور');
    expect(container.textContent).toContain('نسخ رابط PDF');
    expect(container.textContent).toContain('تنزيل PDF');

    // إنشاء رابط في الوضع الخفيف
    const lightBtn = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === 'خفيف');
    await act(async () => {
      lightBtn.click();
    });

    const copyBtn = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('نسخ رابط PDF'));
    await act(async () => {
      copyBtn.click();
    });
    await flush();

    expect(mockCatalogApi.exportProductsPdfLink).toHaveBeenCalledWith({
      catalog_ids: '1',
      size_names: 'M',
      compact: true,
    });
    expect(container.querySelector('input[readonly]')?.value).toContain('/p/abc12345.pdf');

    // إغلاق ثم إعادة فتح لـ PDF جديد — يجب اختفاء الرابط السابق تماماً
    await act(async () => {
      root.render(<CatalogExportSheet isOpen={false} filters={{}} onClose={() => {}} />);
    });
    await act(async () => {
      root.render(<CatalogExportSheet isOpen filters={{ catalog_ids: '2' }} onClose={() => {}} />);
    });
    await flush();

    expect(container.querySelector('input[readonly]')).toBeFalsy();
  });
});
