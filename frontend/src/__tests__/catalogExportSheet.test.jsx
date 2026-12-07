import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { mockCatalogApi } = vi.hoisted(() => ({
  mockCatalogApi: {
    exportProductsImages: vi.fn(),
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

describe('CatalogExportSheet (Option 3 — compact rows)', () => {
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

  it('copies PDF share link and supports switching to light mode (compact=true)', async () => {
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

    const onSuccess = vi.fn();
    await act(async () => {
      root.render(
        <CatalogExportSheet
          isOpen
          filters={{ catalog_ids: '1', size_names: 'M' }}
          onClose={() => {}}
          onSuccess={onSuccess}
        />
      );
    });

    // تبديل إلى الوضع الخفيف
    const lightBtn = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === 'خفيف');
    expect(lightBtn).toBeTruthy();
    await act(async () => {
      lightBtn.click();
    });

    // الضغط على نسخ رابط PDF
    const copyBtn = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('نسخ رابط PDF'));
    expect(copyBtn).toBeTruthy();
    await act(async () => {
      copyBtn.click();
    });
    await flush();

    expect(mockCatalogApi.exportProductsPdfLink).toHaveBeenCalledWith({
      catalog_ids: '1',
      size_names: 'M',
      compact: true,
    });
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/p/abc12345.pdf'));
    expect(onSuccess).toHaveBeenCalledWith('تم نسخ رابط الكتالوج');
  });

  it('calls navigator.share with generated JPEG files when clicking مشاركة كصور', async () => {
    mockCatalogApi.exportProductsImages.mockResolvedValue({
      token: 'img12345',
      pages: ['/static/temp/shared_catalogs/img12345/page_01.jpg'],
      count: 1,
    });
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['fake-jpg'], { type: 'image/jpeg' }),
    });
    const shareMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: shareMock, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });

    const onClose = vi.fn();
    await act(async () => {
      root.render(<CatalogExportSheet isOpen filters={{}} onClose={onClose} />);
    });

    const shareBtn = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('مشاركة كصور'));
    await act(async () => {
      shareBtn.click();
    });
    await flush();

    expect(mockCatalogApi.exportProductsImages).toHaveBeenCalledWith({ compact: false });
    expect(shareMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'كتالوج بيلاجو',
        files: expect.arrayContaining([expect.any(File)]),
      })
    );
    expect(onClose).toHaveBeenCalled();
  });
});
