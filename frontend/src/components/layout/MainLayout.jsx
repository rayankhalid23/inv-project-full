import React, { useState, useEffect } from "react";
import { Link, useLocation, useNavigate, Outlet } from "react-router-dom";
import { 
  LayoutDashboard, Package, Users, ShoppingBag, 
  BarChart2, Settings, LogOut, Menu, X, Plus, History,
  ScanLine, Download, Truck, Store, Copy, Check, Star
} from "lucide-react";
import toast from "react-hot-toast";
import { cn } from "../../lib/utils";
import { useAuth } from "../../context/AuthContext"; 
import { useOffline } from "../../context/OfflineContext";
import QuickScanPage from "../../pages/QuickScanButton";
import OfflineBanner from "../pwa/OfflineBanner";
import PWAInstallModal from "../pwa/PWAInstallModal";
import NotificationBell from "../notifications/NotificationBell";
import MatjariOrderNotificationListener from "../notifications/MatjariOrderNotificationListener";
import FeedbackModal from "../feedback/FeedbackModal";
import { getMyFeedbackStatusApi } from "../../api/feedbackApi";


const sidebarItems = [
  { icon: LayoutDashboard, label: "الرئيسية", path: "/", roles: [1, 2, 3] },
  { icon: Store, label: "المتجر الإلكتروني", path: "/online-store", roles: [1, 2], hasCopyStoreLink: true },
  { icon: Package, label: "المنتجات", path: "/products", roles: [1, 2, 3] },
  { icon: History, label: "حركات المخزون", path: "/stock-movements", roles: [1, 2, 3] },
  { icon: ShoppingBag, label: "المبيعات", path: "/sales", roles: [1, 2, 3] },
  { icon: Truck, label: "طلبات التوصيل", path: "/delivery", roles: [4] },
  { icon: Users, label: "الموظفين", path: "/employees", roles: [1, 2] }, 
  { icon: BarChart2, label: "التقارير", path: "/reports", roles: [1] },
  { icon: Settings, label: "الإعدادات", path: "/settings" },
];


const MainLayout = ({ children }) => {
    const { user, logout } = useAuth();
    const { promptInstallApp, isAppInstalled, canInstallNatively } = useOffline();
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const location = useLocation();
    const navigate = useNavigate();
  
    const displayName = user?.name || "جارِ التحميل...";
    const displayRole = user?.role || "موظف";
    const roleId = user?.role_id; 
    const isDeliveryDriver = Number(roleId) === 4;
    
    const firstLetter = displayName.charAt(0).toUpperCase();
    const [isScanSheetOpen, setIsScanSheetOpen] = useState(false);
    const [copiedStoreLink, setCopiedStoreLink] = useState(false);

    // حالة نافذة تقييم المنظومة (تفتح تلقائياً عند فتح التطبيق لمن لم يعبّئها بعد)
    const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
    const [hasSubmittedFeedback, setHasSubmittedFeedback] = useState(true);
    const [feedbackStoreName, setFeedbackStoreName] = useState("");

    useEffect(() => {
      if (!user?.id) return;
      let cancelled = false;
      let popupTimer = null;

      getMyFeedbackStatusApi()
        .then((data) => {
          if (cancelled) return;
          const submitted = Boolean(data?.has_submitted);
          setHasSubmittedFeedback(submitted);
          setFeedbackStoreName(data?.store_name || "");
          if (!submitted) {
            popupTimer = setTimeout(() => {
              if (!cancelled) setIsFeedbackModalOpen(true);
            }, 500);
          }
        })
        .catch(() => {
          // في حال الأوفلاين لا نزعج المستخدم بخطأ
        });

      return () => {
        cancelled = true;
        if (popupTimer) clearTimeout(popupTimer);
      };
    }, [user?.id]);

    const storefrontUrl = `${typeof window !== "undefined" && window.location?.origin ? window.location.origin : ""}/shop/bellagio`;

    const handleCopyStoreLink = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(storefrontUrl);
        setCopiedStoreLink(true);
        toast.success("تم نسخ رابط المتجر الإلكتروني");
        setTimeout(() => setCopiedStoreLink(false), 2000);
      } catch {
        toast.error("تعذر نسخ رابط المتجر");
      }
    };

    const filteredSidebarItems = sidebarItems.filter(item => {
      if (!item.roles) return true;
      return item.roles.includes(Number(roleId));
    });

  const NavItem = ({ item, isMobile = false }) => {
    const isActive = location.pathname === item.path || (item.path === "/online-store" && location.pathname.startsWith("/online-store"));
    return (
      <Link
        to={item.path}
        onClick={() => isMobile && setMobileMenuOpen(false)}
        className={cn(
          "flex items-center justify-between gap-2 px-4 py-3 rounded-2xl text-sm font-bold transition-all duration-200",
          isActive 
            ? "bg-[#800000] text-white shadow-md shadow-maroon/20" 
            : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <item.icon className={cn("w-5 h-5 shrink-0", isActive ? "text-white" : "text-slate-400")} />
          <span className="truncate">{item.label}</span>
        </div>
        {item.hasCopyStoreLink && (
          <button
            type="button"
            onClick={handleCopyStoreLink}
            title="نسخ رابط المتجر الإلكتروني"
            className={cn(
              "p-1.5 rounded-lg transition-colors shrink-0",
              isActive ? "hover:bg-white/20 text-white" : "hover:bg-slate-200 text-slate-400 hover:text-[#800000]"
            )}
          >
            {copiedStoreLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        )}
      </Link>
    );
  };

  return (
    <div className="app-shell h-screen bg-[#F8FAFC] flex flex-col font-arabic overflow-hidden" dir="rtl">
      
      {/* 0 — شريط التنبيه عند الأوفلاين والمزامنة */}
      <OfflineBanner />

      {/* 1 — الهيدر العلوي */}
      <header className="bg-white/90 backdrop-blur-md border-b border-slate-100 sticky top-0 z-50 px-4 md:px-6 h-18 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-4">
          <button onClick={() => setMobileMenuOpen(true)} className="lg:hidden p-2.5 hover:bg-slate-100 rounded-xl text-slate-600 transition-colors">
            <Menu className="w-6 h-6" />
          </button>
          
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#800000] rounded-xl flex items-center justify-center text-white shadow-lg shadow-maroon/10">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <div className="flex flex-col justify-center border-r pr-3 border-slate-100">
              <span className="font-black text-sm text-slate-900 leading-none mb-1">BELLAGIO</span>
              <span className="text-[11px] font-bold text-[#800000] truncate max-w-[100px]">نظام الإدارة</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <MatjariOrderNotificationListener />
          {!isDeliveryDriver && <NotificationBell />}

          <button 
            onClick={() => navigate('/settings')} 
            className="flex items-center gap-3 p-1 rounded-full hover:bg-slate-50 transition-all group border border-transparent hover:border-slate-100"
          >
            <div className="hidden sm:flex flex-col items-end text-right ml-1">
              <span className="text-xs font-black text-slate-900 leading-tight">{displayName}</span>
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">{displayRole}</span>
            </div>
            <div className="relative">
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#800000] to-[#5a0000] flex items-center justify-center font-black text-white text-sm border-2 border-white shadow-sm transition-transform group-hover:scale-105">
                {firstLetter}
              </div>
              <span className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-500 border-2 border-white rounded-full"></span>
            </div>
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        {/* 2 — السايدبار (Desktop) */}
        <aside className="hidden lg:flex flex-col w-72 border-l border-slate-100 bg-white px-5 py-8 overflow-y-auto">

          {/* عنوان القائمة */}
          <p className="text-[10px] uppercase tracking-[0.25em] text-slate-400 font-black px-3 mb-5 opacity-60">
            قائمة التحكم
          </p>

          {/* روابط التنقل */}
          <nav className="space-y-1 flex-1">
            {filteredSidebarItems.map((item) => (
              <NavItem key={item.path} item={item} />
            ))}

            {/* زر شاركنا رأيك في الشريط الجانبي لكل الموظفين والمسؤولين (متاح دائماً حتى بعد التقييم) */}
            <button
              type="button"
              onClick={() => setIsFeedbackModalOpen(true)}
              className="w-full flex items-center justify-between gap-2 px-4 py-3 rounded-2xl text-sm font-bold text-slate-600 bg-amber-50/60 hover:bg-amber-100/80 hover:text-[#800000] border border-amber-200/60 transition-all duration-200 mt-2"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Star className="w-5 h-5 shrink-0 text-amber-500 fill-amber-400" />
                <span className="truncate">شاركنا رأيك</span>
              </div>
              {!hasSubmittedFeedback ? (
                <span className="w-2.5 h-2.5 rounded-full bg-[#800000] shrink-0 animate-pulse" />
              ) : (
                <span className="text-[10px] font-bold text-amber-700 bg-white/80 px-2 py-0.5 rounded-full shrink-0">
                  تقييم جديد
                </span>
              )}
            </button>
          </nav>

          {/* ━━━ القسم السفلي ━━━ */}
          <div className="mt-6 pt-5 border-t border-slate-100 space-y-2">

            {/* زر تثبيت التطبيق */}
            {!isAppInstalled && (
              <button
                onClick={promptInstallApp}
                className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl text-xs font-bold transition-all duration-200 active:scale-95 group border
                  border-slate-200 hover:border-transparent
                  bg-slate-50 text-slate-600
                  hover:bg-[#800000] hover:text-white"
              >
                {canInstallNatively ? (
                  // beforeinstallprompt متاح → تثبيت فوري بنقرة واحدة
                  <>
                    <Download className="w-4 h-4 text-emerald-500 group-hover:text-white transition-colors shrink-0" />
                    <span className="flex-1 text-right">تثبيت التطبيق فورًا ⚡</span>
                  </>
                ) : (
                  // iOS أو متصفح لا يدعم الـ prompt → يفتح المودال التعليمي
                  <>
                    <Download className="w-4 h-4 text-amber-500 group-hover:text-white transition-colors shrink-0" />
                    <span className="flex-1 text-right">تحميل التطبيق على الجهاز</span>
                  </>
                )}
              </button>
            )}

            {/* زر المسح السريع (يُخفى لموظف التوصيل) */}
            {!isDeliveryDriver && (
              <button
                onClick={() => setIsScanSheetOpen(true)}
                className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl text-sm font-bold text-white bg-[#800000] hover:bg-[#660000] transition-all shadow-md shadow-[#800000]/20 active:scale-95"
              >
                <ScanLine className="w-5 h-5" />
                <span>مسح سريع (تالف / راجع / بيع)</span>
              </button>
            )}

            {/* زر تسجيل الخروج */}
            <button
              onClick={logout}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-bold text-red-500 hover:bg-red-50 transition-colors"
            >
              <LogOut className="w-5 h-5" />
              <span>تسجيل الخروج</span>
            </button>
          </div>

        </aside>



        {/* 3 — المحتوى الرئيسي */}
        <main className="flex-1 w-full p-4 lg:p-10 bg-[#F8FAFC] overflow-y-auto pb-32 lg:pb-10">
          <div className="max-w-[1600px] mx-auto">
              <Outlet />
              {children}
          </div>
        </main>
      </div>

      {/* 4 — شريط الموبايل السفلي */}
      {isDeliveryDriver ? (
        <nav className="app-bottom-nav lg:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-xl border-t border-slate-100 z-30 flex items-center justify-around px-4 py-2 shadow-[0_-5px_20px_rgba(0,0,0,0.03)]">
          <Link to="/delivery" className={cn("flex flex-col items-center gap-1 px-6 py-1", location.pathname === "/delivery" ? "text-[#800000]" : "text-slate-400")}>
            <Truck className="w-5.5 h-5.5" />
            <span className="text-[10px] font-black">طلبات التوصيل</span>
          </Link>
          <Link to="/settings" className={cn("flex flex-col items-center gap-1 px-6 py-1", location.pathname === "/settings" ? "text-[#800000]" : "text-slate-400")}>
            <Settings className="w-5.5 h-5.5" />
            <span className="text-[10px] font-black">الإعدادات</span>
          </Link>
        </nav>
      ) : (
        <nav className="app-bottom-nav lg:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-xl border-t border-slate-100 z-30 flex items-center justify-around px-2 shadow-[0_-5px_20px_rgba(0,0,0,0.03)]">
          <div className="flex w-1/3 justify-around items-center">
            <Link to="/" className={cn("flex flex-col items-center gap-1", location.pathname === "/" ? "text-[#800000]" : "text-slate-400")}>
              <LayoutDashboard className="w-5.5 h-5.5" />
              <span className="text-[9px] font-black">الرئيسية</span>
            </Link>
            <Link to="/products" className={cn("flex flex-col items-center gap-1", location.pathname === "/products" ? "text-[#800000]" : "text-slate-400")}>
              <Package className="w-5.5 h-5.5" />
              <span className="text-[9px] font-black">المخزون</span>
            </Link>
          </div>

          {/* زر المسح السريع المركزي — موجود أصلاً */}
          <div className="flex items-center justify-center w-1/5">
            <button type="button" onClick={() => setIsScanSheetOpen(true)} className="relative group">
              <div className="absolute inset-0 bg-[#800000]/15 rounded-full blur-lg group-hover:bg-[#800000]/25 transition-all duration-500"></div>
              <div className="relative bg-[#800000] text-white w-12 h-12 rounded-full shadow-md flex items-center justify-center transition-all duration-300 active:scale-90 hover:-translate-y-1">
                <Plus className="w-6 h-6 stroke-[3px]" />
              </div>
            </button>
          </div>

          <div className="flex w-1/3 justify-around items-center">
            <Link to="/sales" className={cn("flex flex-col items-center gap-1", location.pathname === "/sales" ? "text-[#800000]" : "text-slate-400")}>
              <ShoppingBag className="w-5.5 h-5.5" />
              <span className="text-[9px] font-black">المبيعات</span>
            </Link>
            
            {(roleId === 1 || roleId === 2) ? (
              <Link to="/employees" className={cn("flex flex-col items-center gap-1", location.pathname === "/employees" ? "text-[#800000]" : "text-slate-400")}>
                <Users className="w-5.5 h-5.5" />
                <span className="text-[9px] font-black">الموظفين</span>
              </Link>
            ) : (
              <Link to="/settings" className={cn("flex flex-col items-center gap-1", location.pathname === "/settings" ? "text-[#800000]" : "text-slate-400")}>
                <Settings className="w-5.5 h-5.5" />
                <span className="text-[9px] font-black">الإعدادات</span>
              </Link>
            )}
          </div>
        </nav>
      )}
      
      {/* موبايل سايدبار */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[70] lg:hidden animate-in fade-in duration-300">
          <div onClick={() => setMobileMenuOpen(false)} className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" />
          <aside className="absolute right-0 top-0 bottom-0 w-72 bg-white p-8 flex flex-col shadow-2xl animate-in slide-in-from-right duration-300">
            <div className="flex items-center justify-between mb-8">
              <span className="font-black text-xl text-slate-900">بيلادجيو</span>
              <button onClick={() => setMobileMenuOpen(false)} className="p-2 bg-slate-50 rounded-xl transition-colors">
                <X className="w-6 h-6 text-slate-500" />
              </button>
            </div>
            <nav className="flex flex-col gap-2 flex-1">
              {filteredSidebarItems.map((item) => (
                <NavItem key={item.path} item={item} isMobile />
              ))}

              {/* زر شاركنا رأيك في قائمة الموبايل (متاح دائماً للجميع حتى بعد التقييم) */}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setIsFeedbackModalOpen(true);
                }}
                className="w-full flex items-center justify-between gap-2 px-4 py-3 rounded-2xl text-sm font-bold text-slate-600 bg-amber-50/60 hover:bg-amber-100/80 hover:text-[#800000] border border-amber-200/60 transition-all duration-200 mt-1"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Star className="w-5 h-5 shrink-0 text-amber-500 fill-amber-400" />
                  <span className="truncate">شاركنا رأيك</span>
                </div>
                {!hasSubmittedFeedback ? (
                  <span className="w-2.5 h-2.5 rounded-full bg-[#800000] shrink-0 animate-pulse" />
                ) : (
                  <span className="text-[10px] font-bold text-amber-700 bg-white/80 px-2 py-0.5 rounded-full shrink-0">
                    تقييم جديد
                  </span>
                )}
              </button>
            </nav>

            {/* زر المسح والتثبيت في الـ Mobile Menu */}
            <div className="pt-4 border-t border-slate-100 mt-4 space-y-2">
              {!isAppInstalled && (
                <button
                  onClick={() => { setMobileMenuOpen(false); promptInstallApp(); }}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold text-slate-800 bg-slate-100 hover:bg-[#800000] hover:text-white transition-all active:scale-95 shadow-sm group"
                >
                  {canInstallNatively ? (
                    <>
                      <Download className="w-4 h-4 text-emerald-500 group-hover:text-white transition-colors" />
                      <span>تثبيت التطبيق فورًا ⚡</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4 text-amber-500 group-hover:text-white transition-colors" />
                      <span>تثبيت تطبيق بيلادجيو 📲</span>
                    </>
                  )}
                </button>
              )}

              {!isDeliveryDriver && (
                <button
                  onClick={() => { setMobileMenuOpen(false); setIsScanSheetOpen(true); }}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-bold text-white bg-[#800000] hover:bg-[#660000] transition-all active:scale-95"
                >
                  <ScanLine className="w-5 h-5" />
                  <span>مسح سريع (تالف / راجع / بيع)</span>
                </button>
              )}

              <button onClick={logout} className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-bold text-red-500 hover:bg-red-50 transition-colors">
                <LogOut className="w-5 h-5" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      <QuickScanPage isOpen={isScanSheetOpen} onClose={() => setIsScanSheetOpen(false)} />
      <PWAInstallModal />
      <FeedbackModal
        isOpen={isFeedbackModalOpen}
        storeName={feedbackStoreName}
        onClose={(submitted) => {
          setIsFeedbackModalOpen(false);
          if (submitted) setHasSubmittedFeedback(true);
        }}
        onSubmitted={() => setHasSubmittedFeedback(true)}
      />
      
    </div>
  );
};

export default MainLayout;