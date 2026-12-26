import React, { useState, useEffect, useCallback } from 'react';
import {
  Star,
  Mic,
  MessageSquareText,
  Store,
  User as UserIcon,
  Search,
  Megaphone,
  Trash2,
  RefreshCw,
  CheckCircle2,
  Lock,
  Clock,
  Sparkles,
  Bell,
  BellRing,
  KeyRound,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  getOwnerToken,
  setOwnerToken,
  clearOwnerToken,
  ownerFeedbackLoginApi,
  getOwnerFeedbacksApi,
  deleteOwnerFeedbackApi,
  getOwnerPushVapidKeyApi,
  subscribeOwnerPushApi,
} from '../api/feedbackApi';
import {
  detectNotificationEnvironment,
  getServiceWorkerRegistration,
  urlBase64ToUint8Array,
  isSameApplicationServerKey,
} from '../utils/pushNotifications';

const formatDateTime = (iso) => {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('ar-LY', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

const formatDuration = (sec) => {
  if (!sec) return '';
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
};

const StarRow = ({ rating }) => (
  <div className="flex items-center gap-0.5" dir="rtl">
    {[1, 2, 3, 4, 5].map((star) => (
      <Star
        key={star}
        className={`w-4 h-4 ${
          star <= rating
            ? 'text-amber-400 fill-amber-400'
            : 'text-slate-200 fill-slate-100'
        }`}
      />
    ))}
  </div>
);

async function subscribeOwnerDeviceToPush() {
  const env = detectNotificationEnvironment();
  if (env.status === 'ios-needs-install') {
    throw new Error(
      'على الآيفون، أضف هذه الصفحة إلى الشاشة الرئيسية أولاً عبر زر المشاركة في Safari ثم افتحها من الشاشة الرئيسية لتفعيل إشعارات قفل الشاشة.'
    );
  }
  if (!env.isWebPushSupported) {
    throw new Error('هذا المتصفح لا يدعم إشعارات قفل الشاشة (تأكد من فتح الرابط عبر HTTPS).');
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error('لم يتم منح إذن الإشعارات. يرجى تفعيله من إعدادات المتصفح أو الهاتف.');
  }

  const registration = await getServiceWorkerRegistration();
  const { public_key: vapidPublicKey } = await getOwnerPushVapidKeyApi();
  if (!vapidPublicKey) {
    throw new Error('تعذر جلب مفتاح الإشعارات من الخادم.');
  }

  let sub = await registration.pushManager.getSubscription();
  if (sub && !isSameApplicationServerKey(sub, vapidPublicKey)) {
    try {
      await sub.unsubscribe();
    } catch {
      // ignore
    }
    sub = null;
  }
  if (!sub) {
    sub = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const subJson = sub.toJSON();
  await subscribeOwnerPushApi({
    endpoint: sub.endpoint,
    p256dh: subJson?.keys?.p256dh || '',
    auth: subJson?.keys?.auth || '',
  });
  return sub;
}

const FeedbackDashboard = () => {
  const [ownerToken, setOwnerTokenState] = useState(() => getOwnerToken());
  const [ownerKeyInput, setOwnerKeyInput] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [items, setItems] = useState([]);
  const [stats, setStats] = useState({
    total_count: 0,
    avg_rating: 0,
    marketing_approved_count: 0,
    audio_count: 0,
    text_count: 0,
    rating_breakdown: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
  });
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  // Filters
  const [search, setSearch] = useState('');
  const [ratingFilter, setRatingFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // all | text | audio
  const [marketingOnly, setMarketingOnly] = useState(false);

  // Lock-screen push state
  const [pushState, setPushState] = useState(() => detectNotificationEnvironment());
  const [enablingPush, setEnablingPush] = useState(false);

  const handleOwnerLogin = async (e) => {
    e.preventDefault();
    if (!ownerKeyInput.trim()) return;
    setLoggingIn(true);
    try {
      const data = await ownerFeedbackLoginApi(ownerKeyInput.trim());
      setOwnerToken(data.access_token);
      setOwnerTokenState(data.access_token);
      setOwnerKeyInput('');
      toast.success('مرحباً بك في لوحة التحكم الخاصة بك');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'رمز الدخول غير صحيح');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    clearOwnerToken();
    setOwnerTokenState('');
    setItems([]);
  };

  const loadFeedbacks = useCallback(async () => {
    if (!ownerToken) return;
    setLoading(true);
    try {
      const params = {};
      if (ratingFilter) params.rating = Number(ratingFilter);
      if (typeFilter && typeFilter !== 'all') params.feedback_type = typeFilter;
      if (marketingOnly) params.marketing_only = true;
      if (search.trim()) params.search = search.trim();

      const data = await getOwnerFeedbacksApi(params);
      if (data.stats) setStats(data.stats);
      setItems(data.items || []);
    } catch (err) {
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        clearOwnerToken();
        setOwnerTokenState('');
        toast.error('انتهت الجلسة، يرجى إدخال رمز المالك مجدداً');
      } else {
        toast.error(err?.response?.data?.detail || 'تعذر تحميل التقييمات');
      }
    } finally {
      setLoading(false);
    }
  }, [ownerToken, ratingFilter, typeFilter, marketingOnly, search]);

  useEffect(() => {
    if (!ownerToken) return;
    const timer = setTimeout(() => {
      loadFeedbacks();
    }, 180);
    return () => clearTimeout(timer);
  }, [ownerToken, loadFeedbacks]);

  // مزامنة اشتراك إشعارات قفل الشاشة تلقائياً إذا كان الإذن ممنوحاً مسبقاً
  useEffect(() => {
    if (!ownerToken) return;
    const env = detectNotificationEnvironment();
    setPushState(env);
    if (env.isWebPushSupported && env.permission === 'granted') {
      subscribeOwnerDeviceToPush().catch(() => {});
    }
  }, [ownerToken]);

  const handleEnableLockScreenPush = async () => {
    setEnablingPush(true);
    try {
      await subscribeOwnerDeviceToPush();
      setPushState(detectNotificationEnvironment());
      toast.success('تم تفعيل إشعارات قفل الشاشة لجهازك 🔔');
    } catch (err) {
      toast.error(err?.message || 'تعذر تفعيل إشعارات قفل الشاشة');
      setPushState(detectNotificationEnvironment());
    } finally {
      setEnablingPush(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('هل أنت متأكد من حذف هذا التقييم؟')) return;
    setDeletingId(id);
    try {
      await deleteOwnerFeedbackApi(id);
      toast.success('تم حذف التقييم');
      loadFeedbacks();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'تعذر حذف التقييم');
    } finally {
      setDeletingId(null);
    }
  };

  // --- شاشة تسجيل دخول المالك الخاصة ---
  if (!ownerToken) {
    return (
      <div
        className="min-h-screen bg-gradient-to-br from-[#1f1412] via-[#2d1815] to-[#1a1110] flex items-center justify-center p-4 font-arabic"
        dir="rtl"
      >
        <form
          onSubmit={handleOwnerLogin}
          className="w-full max-w-[390px] bg-white rounded-[28px] shadow-2xl p-7 space-y-5"
        >
          <div className="text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#800000]/10 text-[#800000] flex items-center justify-center mx-auto mb-3">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-black text-slate-900">لوحة آراء متجري الخاصة</h1>
            <p className="text-xs text-slate-500 font-medium mt-1">
              هذه اللوحة مخصّصة لصاحب المنظومة فقط (غير مرئية للمتاجر أو الموظفين)
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 block">
              رمز الدخول الخاص بك
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={ownerKeyInput}
                onChange={(e) => setOwnerKeyInput(e.target.value)}
                placeholder="أدخل رمز المالك..."
                autoFocus
                className="w-full pr-10 pl-4 py-3 rounded-xl border border-slate-200 text-sm font-bold text-slate-900 focus:outline-none focus:border-[#800000] focus:ring-2 focus:ring-[#800000]/15"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loggingIn || !ownerKeyInput.trim()}
            className="w-full py-3.5 rounded-2xl bg-[#800000] hover:bg-[#660000] disabled:bg-stone-300 text-white text-sm font-black shadow-lg shadow-[#800000]/25 transition-all"
          >
            {loggingIn ? 'جاري التحقق...' : 'دخول للوحة التحكم'}
          </button>
        </form>
      </div>
    );
  }

  // --- لوحة التحكم الكاملة ---
  return (
    <div className="min-h-screen bg-[#F8FAFC] font-arabic" dir="rtl">
      <div className="max-w-6xl mx-auto p-4 md:p-8 space-y-6">
        {/* الهيدر */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white rounded-3xl border border-slate-100 p-5 shadow-xs">
          <div>
            <h1 className="text-xl md:text-2xl font-black text-slate-900 flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-2xl bg-[#800000] text-white flex items-center justify-center shadow-md shadow-[#800000]/20">
                <Sparkles className="w-5 h-5" />
              </span>
              لوحة تحكم آراء متجري (خاصة بك)
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-1">
              كل تقييمات الموظفين والمسؤولين — التعليق المكتوب، التسجيل الصوتي، النجوم، اسم الشخص واسم المتجر
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {pushState.permission === 'granted' ? (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                <BellRing className="w-4 h-4" />
                <span>إشعارات قفل الشاشة مفعّلة</span>
              </span>
            ) : (
              <button
                type="button"
                disabled={enablingPush}
                onClick={handleEnableLockScreenPush}
                className="px-4 py-2.5 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-bold shadow-sm transition-all flex items-center gap-2"
              >
                <Bell className="w-4 h-4" />
                <span>{enablingPush ? 'جاري التفعيل...' : 'تفعيل إشعارات قفل الشاشة'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={loadFeedbacks}
              className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-600 transition-colors"
              title="تحديث"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="p-2.5 rounded-xl bg-red-50 border border-red-100 hover:bg-red-100 text-red-600 transition-colors"
              title="تسجيل الخروج"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* بطاقات الإحصائيات */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-slate-100 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">إجمالي التقييمات</span>
              <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center">
                <MessageSquareText className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl font-black text-slate-900 mt-2">{stats.total_count}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {stats.text_count} مكتوب • {stats.audio_count} صوتي
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-100 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">متوسط التقييم</span>
              <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-500 flex items-center justify-center">
                <Star className="w-4 h-4 fill-amber-400" />
              </div>
            </div>
            <div className="flex items-baseline gap-1.5 mt-2">
              <p className="text-2xl font-black text-slate-900">{stats.avg_rating.toFixed(1)}</p>
              <span className="text-xs font-bold text-slate-400">/ 5</span>
            </div>
            <div className="mt-1">
              <StarRow rating={Math.round(stats.avg_rating)} />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-100 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">جاهز للتسويق</span>
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Megaphone className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl font-black text-emerald-700 mt-2">
              {stats.marketing_approved_count}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">وافقوا على النشر</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-100 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">تسجيلات صوتية</span>
              <div className="w-8 h-8 rounded-xl bg-[#800000]/10 text-[#800000] flex items-center justify-center">
                <Mic className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl font-black text-[#800000] mt-2">{stats.audio_count}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">تقييم بصوت المستخدم</p>
          </div>
        </div>

        {/* توزيع النجوم */}
        {stats.total_count > 0 && (
          <div className="bg-white rounded-2xl border border-slate-100 p-5 shadow-xs">
            <h2 className="text-sm font-black text-slate-800 mb-3">توزيع التقييمات النجمية</h2>
            <div className="space-y-2">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = stats.rating_breakdown?.[String(star)] || 0;
                const pct = stats.total_count ? Math.round((count / stats.total_count) * 100) : 0;
                return (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRatingFilter(ratingFilter === String(star) ? '' : String(star))}
                    className={`w-full flex items-center gap-3 text-xs rounded-lg px-2 py-1 transition-colors ${
                      ratingFilter === String(star) ? 'bg-amber-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="w-12 font-bold text-slate-700 flex items-center gap-1">
                      {star} <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                    </span>
                    <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-amber-400 rounded-full transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-16 text-left font-bold text-slate-500">
                      {count} ({pct}%)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* شريط البحث والفلترة */}
        <div className="bg-white rounded-2xl border border-slate-100 p-4 shadow-xs flex flex-col md:flex-row items-stretch md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث باسم الشخص، اسم المتجر، أو نص التعليق..."
              className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#800000]/40"
            />
          </div>

          <select
            value={ratingFilter}
            onChange={(e) => setRatingFilter(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:border-[#800000]/40"
          >
            <option value="">كل النجوم</option>
            <option value="5">5 نجوم (ممتازة)</option>
            <option value="4">4 نجوم (كويسة)</option>
            <option value="3">3 نجوم (جيدة)</option>
            <option value="2">نجمتان (مقبولة)</option>
            <option value="1">نجمة واحدة (سيئة)</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:border-[#800000]/40"
          >
            <option value="all">الكل (مكتوب وصوتي)</option>
            <option value="text">تعليقات مكتوبة</option>
            <option value="audio">تسجيلات صوتية</option>
          </select>

          <label className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer hover:bg-slate-50 select-none">
            <input
              type="checkbox"
              checked={marketingOnly}
              onChange={(e) => setMarketingOnly(e.target.checked)}
              className="accent-[#800000] w-3.5 h-3.5"
            />
            <span>موافق للتسويق فقط</span>
          </label>
        </div>

        {/* قائمة التقييمات */}
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-100 p-12 flex flex-col items-center justify-center text-slate-400">
            <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-[#800000] mb-3" />
            <p className="text-xs font-bold">جاري تحميل التقييمات...</p>
          </div>
        ) : items.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-100 p-12 text-center">
            <div className="w-14 h-14 rounded-2xl bg-slate-50 text-slate-300 flex items-center justify-center mx-auto mb-3">
              <MessageSquareText className="w-7 h-7" />
            </div>
            <h3 className="text-sm font-black text-slate-700">لا توجد تقييمات مطابقة حالياً</h3>
            <p className="text-xs text-slate-400 mt-1">
              ستظهر هنا جميع آراء الموظفين والمسؤولين فور إرسالها.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {items.map((item) => (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-slate-100 p-5 shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#800000] to-[#5a0000] text-white font-black text-sm flex items-center justify-center shrink-0">
                        {(item.user_name || '?').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-black text-slate-900 truncate flex items-center gap-1">
                            <UserIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            {item.user_name}
                          </span>
                          {item.user_role && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              {item.user_role}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#800000] mt-0.5">
                          <Store className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.store_name}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col items-end shrink-0">
                      <StarRow rating={item.rating} />
                      <span className="text-[11px] font-bold text-[#800000] mt-1">
                        {item.rating_label || `${item.rating} / 5`}
                      </span>
                    </div>
                  </div>

                  {item.comment && (
                    <div className="mt-4 bg-slate-50/80 border border-slate-100 rounded-xl p-3.5">
                      <p className="text-xs font-medium text-slate-700 leading-relaxed whitespace-pre-wrap">
                        {item.comment}
                      </p>
                    </div>
                  )}

                  {item.audio_url && (
                    <div className="mt-3 bg-[#FDF8F6] border border-[#800000]/15 rounded-xl p-3">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-bold text-[#800000] flex items-center gap-1.5">
                          <Mic className="w-3.5 h-3.5" />
                          تسجيل صوتي
                        </span>
                        {item.audio_duration_sec && (
                          <span className="text-[10px] font-bold text-slate-500">
                            {formatDuration(item.audio_duration_sec)}
                          </span>
                        )}
                      </div>
                      <audio controls src={item.audio_url} className="w-full h-9" />
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    {item.allow_marketing ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        موافق للتسويق
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-500">
                        <Lock className="w-3 h-3" />
                        داخلي فقط
                      </span>
                    )}

                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400">
                      <Clock className="w-3 h-3" />
                      {formatDateTime(item.created_at)}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => handleDelete(item.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                    title="حذف التقييم"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default FeedbackDashboard;
