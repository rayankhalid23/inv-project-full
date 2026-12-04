import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, Store, Check, Search, Loader2, AlertCircle, Package, 
  CheckSquare, Square, Save, Filter
} from 'lucide-react';
import { catalogApi } from "../../../api/catalogApi";

import { mediaUrl, onImageError } from "../../../utils/media";

const CatalogStoreProductsModal = ({ isOpen, onClose, catalog, onSaveSuccess }) => {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState(null);
  const [filterMode, setFilterMode] = useState('all'); // 'all', 'in_store', 'hidden'

  // جلب كافة منتجات الكتالوج وحالة ظهورها فور فتح النافذة
  useEffect(() => {
    if (!isOpen || !catalog?.id) return;
    
    let isMounted = true;
    const fetchCatalogProducts = async () => {
      setLoading(true);
      setError(null);
      setSearchTerm('');
      setFilterMode('all');
      try {
        const data = await catalogApi.getCatalogProductsStoreStatus(catalog.id);
        if (isMounted) {
          setProducts(Array.isArray(data) ? data : []);
        }
      } catch (err) {
        if (isMounted) {
          console.error("Error fetching catalog products for store visibility:", err);
          setError("تعذر جلب منتجات الكتالوج. يرجى التأكد من الاتصال بالخادم.");
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchCatalogProducts();
    return () => { isMounted = false; };
  }, [isOpen, catalog?.id]);

  // تبديل اختيار منتج فردي
  const handleToggleProduct = (productId) => {
    setProducts(prev => prev.map(p => {
      if (p.id === productId) {
        return { ...p, show_in_store: !p.show_in_store };
      }
      return p;
    }));
  };

  // المنتجات المطابقة للبحث والفلترة
  const filteredProducts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return products.filter(p => {
      const matchSearch = !term || 
        (p.name && p.name.toLowerCase().includes(term)) || 
        (p.code && p.code.toLowerCase().includes(term));
      
      if (!matchSearch) return false;
      if (filterMode === 'in_store') return p.show_in_store;
      if (filterMode === 'hidden') return !p.show_in_store;
      return true;
    });
  }, [products, searchTerm, filterMode]);

  // إحصائيات التحديد
  const inStoreCount = useMemo(() => {
    return products.filter(p => p.show_in_store).length;
  }, [products]);

  const allVisibleSelected = useMemo(() => {
    if (filteredProducts.length === 0) return false;
    return filteredProducts.every(p => p.show_in_store);
  }, [filteredProducts]);

  // تحديد الكل أو إلغاء تحديد الكل للمنتجات المعروضة
  const handleToggleSelectAll = () => {
    const shouldSelect = !allVisibleSelected;
    const visibleIds = new Set(filteredProducts.map(p => p.id));
    setProducts(prev => prev.map(p => {
      if (visibleIds.has(p.id)) {
        return { ...p, show_in_store: shouldSelect };
      }
      return p;
    }));
  };

  // حفظ التغييرات على السيرفر دفعة واحدة
  const handleSave = async () => {
    if (!catalog?.id) return;
    setSaving(true);
    setError(null);
    try {
      const updates = products.map(p => ({
        id: p.id,
        show_in_store: Boolean(p.show_in_store)
      }));

      await catalogApi.updateCatalogProductsStoreStatus(catalog.id, updates);
      if (onSaveSuccess) onSaveSuccess();
      onClose();
    } catch (err) {
      console.error("Error saving bulk store visibility:", err);
      setError("فشل حفظ التغييرات. يرجى المحاولة مرة أخرى.");
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200" dir="rtl">
      <div className="bg-white w-full max-w-2xl rounded-[2rem] shadow-2xl overflow-hidden border border-slate-100 flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-slate-50 to-white border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#800000]/10 text-[#800000] flex items-center justify-center shrink-0">
              <Store size={20} />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-800">
                إدارة ظهور المنتجات بالمتجر
              </h2>
              <p className="text-[11px] font-bold text-slate-400">
                كتالوج: <span className="text-slate-700 font-black">{catalog?.name}</span>
              </p>
            </div>
          </div>

          <button 
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Toolbar & Filter */}
        <div className="p-4 sm:px-6 bg-slate-50/50 border-b border-slate-100 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          {/* شريط البحث السريع */}
          <div className="relative flex-1">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4 pointer-events-none" />
            <input 
              type="text"
              placeholder="ابحث بالاسم أو كود المنتج..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-4 pr-10 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-[#800000] transition-colors shadow-sm"
            />
          </div>

          {/* فلاتر العرض السريعة */}
          <div className="flex items-center gap-1.5 self-center sm:self-auto">
            <button
              onClick={() => setFilterMode('all')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                filterMode === 'all' ? 'bg-slate-800 text-white shadow-sm' : 'bg-white border text-slate-600 hover:bg-slate-100'
              }`}
            >
              الكل ({products.length})
            </button>
            <button
              onClick={() => setFilterMode('in_store')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                filterMode === 'in_store' ? 'bg-blue-600 text-white shadow-sm' : 'bg-white border text-blue-600 hover:bg-blue-50'
              }`}
            >
              معروض ({inStoreCount})
            </button>
            <button
              onClick={() => setFilterMode('hidden')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                filterMode === 'hidden' ? 'bg-slate-600 text-white shadow-sm' : 'bg-white border text-slate-500 hover:bg-slate-100'
              }`}
            >
              مخفي ({products.length - inStoreCount})
            </button>
          </div>
        </div>

        {/* شريط اختيار الكل والعداد */}
        <div className="px-6 py-3 bg-white border-b border-slate-100 flex items-center justify-between text-xs font-bold">
          <button
            onClick={handleToggleSelectAll}
            disabled={filteredProducts.length === 0}
            className="flex items-center gap-2 text-slate-700 hover:text-[#800000] transition-colors disabled:opacity-40 cursor-pointer select-none"
          >
            <div className={`w-5 h-5 rounded-md flex items-center justify-center border transition-all ${
              allVisibleSelected 
                ? 'bg-[#800000] border-[#800000] text-white' 
                : 'border-slate-300 bg-white hover:border-[#800000]'
            }`}>
              {allVisibleSelected && <Check size={14} strokeWidth={3} />}
            </div>
            <span className="font-black">
              {allVisibleSelected ? "إلغاء اختيار الكل" : "اختيار الكل"}
            </span>
          </button>

          <div className="text-[11px] font-bold text-slate-500">
            تم تحديد <span className="text-[#800000] font-black">{inStoreCount}</span> من أصل <span className="text-slate-800 font-black">{products.length}</span> منتج
          </div>
        </div>

        {/* Error message */}
        {error && (
          <div className="mx-6 mt-4 p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-red-600 text-xs font-bold">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Products List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-2.5 min-h-[220px]">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-400">
              <Loader2 className="w-8 h-8 animate-spin text-[#800000]" />
              <span className="text-xs font-bold">جاري تحميل منتجات الكتالوج...</span>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-400">
              <Package size={40} strokeWidth={1.5} className="text-slate-300" />
              <span className="text-xs font-bold text-slate-500">
                {products.length === 0 ? "لا توجد أي منتجات في هذا الكتالوج حالياً" : "لا توجد منتجات مطابقة للبحث أو الفلتر"}
              </span>
            </div>
          ) : (
            filteredProducts.map(product => {
              const imageUrl = mediaUrl(product.main_image);
              const isChecked = Boolean(product.show_in_store);

              return (
                <div
                  key={product.id}
                  onClick={() => handleToggleProduct(product.id)}
                  className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all cursor-pointer select-none ${
                    isChecked 
                      ? 'bg-blue-50/40 border-blue-200/80 hover:bg-blue-50/70 shadow-sm' 
                      : 'bg-white border-slate-100 hover:border-slate-200 hover:bg-slate-50/50'
                  }`}
                >
                  {/* معلومات المنتج وصورته */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    {/* شيك بوكس مخصص */}
                    <div className={`w-5 h-5 rounded-lg flex items-center justify-center border transition-all shrink-0 ${
                      isChecked 
                        ? 'bg-[#800000] border-[#800000] text-white shadow-sm' 
                        : 'border-slate-300 bg-white group-hover:border-slate-400'
                    }`}>
                      {isChecked && <Check size={13} strokeWidth={3} />}
                    </div>

                    {/* صورة المنتج */}
                    <div className="w-12 h-12 rounded-xl bg-slate-50 border border-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                      {product.main_image ? (
                        <img 
                          src={imageUrl} 
                          alt={product.name} 
                          onError={onImageError}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Package size={20} className="text-slate-300" />
                      )}
                    </div>

                    {/* الاسم والكود */}
                    <div className="min-w-0">
                      <h4 className="text-xs sm:text-sm font-black text-slate-800 truncate">
                        {product.name}
                      </h4>
                      <span className="text-[10px] font-mono font-bold text-slate-400 block mt-0.5">
                        {product.code}
                      </span>
                    </div>
                  </div>

                  {/* الشارة التوضيحية */}
                  <div className="shrink-0 mr-3">
                    <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-lg ${
                      isChecked 
                        ? 'bg-blue-600 text-white shadow-xs' 
                        : 'bg-slate-100 text-slate-400'
                    }`}>
                      <Store size={11} />
                      {isChecked ? 'معروض بالمتجر' : 'مخفي'}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between gap-3">
          <div className="text-[11px] font-bold text-slate-400 hidden sm:block">
            اضغط على أي منتج لتحديد أو إلغاء ظهوره في المتجر أونلاين
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="flex-1 sm:flex-none px-5 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-100 transition-colors"
            >
              إلغاء
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving || loading}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-2.5 bg-[#800000] text-white rounded-xl font-black text-xs hover:bg-[#660000] shadow-md shadow-[#800000]/15 transition-all active:scale-95 disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري الحفظ...</span>
                </>
              ) : (
                <>
                  <Save size={15} />
                  <span>حفظ التغييرات</span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};

export default CatalogStoreProductsModal;
