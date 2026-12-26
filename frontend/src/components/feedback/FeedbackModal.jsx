import React, { useState, useRef, useEffect } from 'react';
import { Mic, Square, RotateCcw, CheckCircle2, Loader2, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { submitFeedbackApi } from '../../api/feedbackApi';

const RATING_LABELS = {
  1: 'سيئة',
  2: 'مقبولة',
  3: 'جيدة',
  4: 'كويسة',
  5: 'ممتازة',
};

const MAX_RECORD_SECONDS = 60;

const StarIcon = ({ filled }) => (
  <svg
    viewBox="0 0 24 24"
    className="w-10 h-10 transition-transform duration-150"
    fill={filled ? '#F5A623' : '#F3EFEA'}
    stroke={filled ? '#F5A623' : '#D5CEC7'}
    strokeWidth="1.4"
    strokeLinejoin="round"
  >
    <path d="M12 2.4l2.92 5.91 6.53.95-4.72 4.6 1.11 6.5L12 17.29l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.4z" />
  </svg>
);

const formatTimer = (sec) => {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
};

const FeedbackModal = ({ isOpen, onClose, onSubmitted, storeName }) => {
  const [rating, setRating] = useState(0);
  const [hoveredRating, setHoveredRating] = useState(0);
  const [activeTab, setActiveTab] = useState('text'); // 'text' | 'audio'
  const [comment, setComment] = useState('');
  const [allowMarketing, setAllowMarketing] = useState(false);

  // Voice recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState(null);
  const [micError, setMicError] = useState('');

  // Submission states
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const durationRef = useRef(0);

  const cleanupRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      cleanupRecording();
    }
    return () => {
      cleanupRecording();
    };
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (audioPreviewUrl) {
        URL.revokeObjectURL(audioPreviewUrl);
      }
    };
  }, [audioPreviewUrl]);

  if (!isOpen) return null;

  const startRecording = async () => {
    setMicError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError('متصفحك لا يدعم تسجيل الصوت أو الاتصال غير آمن (HTTPS).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      let mimeType = '';
      if (typeof MediaRecorder !== 'undefined') {
        if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
          mimeType = 'audio/webm;codecs=opus';
        } else if (MediaRecorder.isTypeSupported('audio/webm')) {
          mimeType = 'audio/webm';
        } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
          mimeType = 'audio/mp4';
        }
      }

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: mimeType || recorder.mimeType || 'audio/webm',
        });
        if (audioPreviewUrl) {
          URL.revokeObjectURL(audioPreviewUrl);
        }
        const url = URL.createObjectURL(blob);
        setAudioBlob(blob);
        setAudioPreviewUrl(url);
        setIsRecording(false);
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
      };

      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      durationRef.current = 0;

      timerRef.current = setInterval(() => {
        durationRef.current += 1;
        setRecordSeconds(durationRef.current);
        if (durationRef.current >= MAX_RECORD_SECONDS) {
          stopRecording();
        }
      }, 1000);
    } catch (err) {
      console.error('Mic error:', err);
      setMicError('لم نتمكن من الوصول للمايكروفون. تأكد من السماح بالصلاحية.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const clearAudio = () => {
    if (audioPreviewUrl) {
      URL.revokeObjectURL(audioPreviewUrl);
    }
    setAudioBlob(null);
    setAudioPreviewUrl(null);
    setRecordSeconds(0);
    durationRef.current = 0;
  };

  const handleSubmit = async () => {
    if (rating === 0) return;
    if (isRecording) {
      stopRecording();
      toast('أوقف التسجيل أولاً ثم أرسل التقييم');
      return;
    }

    setSubmitError('');
    setSubmitting(true);
    try {
      const saved = await submitFeedbackApi({
        rating,
        comment,
        allowMarketing,
        audioBlob,
        audioDurationSec: durationRef.current || recordSeconds || undefined,
      });
      setSubmittedSuccess(true);
      toast.success('شكراً لك! تم استلام تقييمك بنجاح');
      if (onSubmitted) {
        onSubmitted(saved);
      }
      setTimeout(() => {
        setSubmittedSuccess(false);
        setRating(0);
        setComment('');
        setAllowMarketing(false);
        setSubmitError('');
        clearAudio();
        setActiveTab('text');
        onClose(true);
      }, 1400);
    } catch (err) {
      console.error('Submit feedback error:', err);
      const status = err?.response?.status;
      const serverDetail = err?.response?.data?.detail;
      let msg = 'تعذر إرسال التقييم، حاول مرة أخرى.';
      if (!err?.response) {
        msg = 'لا يوجد اتصال بالإنترنت أو تعذر الوصول للسيرفر. تحقق من الشبكة وحاول مجدداً.';
      } else if (typeof serverDetail === 'string' && serverDetail.trim()) {
        msg = serverDetail;
      } else if (status === 401) {
        msg = 'انتهت جلسة الدخول، يرجى إعادة تسجيل الدخول ثم إرسال التقييم.';
      } else if (status === 413) {
        msg = 'حجم التسجيل الصوتي كبير جداً، جرّب تسجيل صوت أقصر.';
      } else if (status === 422) {
        msg = 'بيانات التقييم غير مكتملة، تأكد من اختيار النجوم أولاً.';
      } else if (status === 405 || status === 404) {
        msg = 'مسار الإرسال غير متاح مؤقتاً، يرجى تحديث الصفحة والمحاولة مجدداً.';
      } else if (status >= 500) {
        msg = `حدث خطأ داخلي في الخادم (${status})، يرجى المحاولة بعد قليل.`;
      }
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLater = () => {
    cleanupRecording();
    onClose(false);
  };

  const activeStarDisplay = hoveredRating || rating;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#241917]/75 backdrop-blur-[2px] animate-in fade-in duration-200"
      dir="rtl"
    >
      <div className="relative w-full max-w-[400px] bg-white rounded-[28px] shadow-2xl px-6 pt-3.5 pb-6 animate-in zoom-in-95 duration-200 max-h-[92vh] overflow-y-auto">
        {/* شريط السحب العلوي */}
        <div className="w-10 h-1 rounded-full bg-stone-200 mx-auto mb-5" />

        {submittedSuccess ? (
          <div className="py-10 text-center flex flex-col items-center justify-center">
            <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mb-4">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <h3 className="text-xl font-black text-stone-900">شكراً على رأيك!</h3>
            <p className="text-sm text-stone-500 mt-1.5">
              تقييمك وصلنا وبنستفيد منه في تطوير المنظومة.
            </p>
          </div>
        ) : (
          <>
            {/* العنوان والوصف */}
            <div className="text-center">
              <h2 className="text-[22px] font-black text-stone-900 leading-snug">
                كيف تجربتك مع متجري؟
              </h2>
              <p className="text-xs text-stone-400 font-medium mt-1.5">
                رأيك يساعدنا نطوّر المنظومة، وياخذ أقل من دقيقة
              </p>
              {storeName && (
                <p className="text-[11px] text-stone-400/80 mt-0.5 hidden">
                  {storeName}
                </p>
              )}
            </div>

            {/* التقييم النجمي */}
            <div className="mt-5 flex flex-col items-center">
              <div
                className="flex items-center justify-center gap-1.5"
                onMouseLeave={() => setHoveredRating(0)}
              >
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    onMouseEnter={() => setHoveredRating(star)}
                    aria-label={`تقييم ${star} نجوم`}
                    className="p-0.5 hover:scale-110 active:scale-95 transition-transform focus:outline-none"
                  >
                    <StarIcon filled={star <= activeStarDisplay} />
                  </button>
                ))}
              </div>
              <div className="h-6 mt-1.5 flex items-center justify-center">
                {activeStarDisplay > 0 && (
                  <span className="text-sm font-bold text-[#800000]">
                    {RATING_LABELS[activeStarDisplay]}
                  </span>
                )}
              </div>
            </div>

            {/* التبديل بين الكتابة والتسجيل الصوتي */}
            <div className="mt-3 bg-[#F6F2EE] p-1 rounded-2xl grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setActiveTab('text')}
                className={`py-2.5 px-3 rounded-xl text-sm transition-all flex items-center justify-center gap-1.5 ${
                  activeTab === 'text'
                    ? 'bg-white text-[#800000] font-bold shadow-sm'
                    : 'text-stone-500 font-semibold hover:text-stone-700'
                }`}
              >
                <span>✍️</span>
                <span>اكتب رأيك</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('audio')}
                className={`py-2.5 px-3 rounded-xl text-sm transition-all flex items-center justify-center gap-1.5 ${
                  activeTab === 'audio'
                    ? 'bg-white text-[#800000] font-bold shadow-sm'
                    : 'text-stone-500 font-semibold hover:text-stone-700'
                }`}
              >
                <span>🎙️</span>
                <span>سجّل صوتك</span>
                {audioBlob && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                )}
              </button>
            </div>

            {/* محتوى التبويب المختار */}
            <div className="mt-3.5">
              {activeTab === 'text' ? (
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  rows={4}
                  placeholder="شن أكثر حاجة عجبتك؟ وشن تبي نحسنوه؟"
                  className="w-full h-[132px] resize-none rounded-2xl border border-stone-200/90 bg-white px-4 py-3.5 text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-[#800000]/40 focus:ring-2 focus:ring-[#800000]/10 transition-all"
                />
              ) : (
                <div className="w-full min-h-[132px] rounded-2xl border border-stone-200/90 bg-white px-4 py-5 flex flex-col items-center justify-center">
                  {!isRecording && !audioBlob && (
                    <>
                      <button
                        type="button"
                        onClick={startRecording}
                        className="w-16 h-16 rounded-full bg-[#800000] hover:bg-[#660000] text-white flex items-center justify-center shadow-lg shadow-[#800000]/25 transition-all active:scale-95"
                        aria-label="بدء التسجيل الصوتي"
                      >
                        <Mic className="w-7 h-7" />
                      </button>
                      <p className="text-xs text-stone-400 font-medium mt-3">
                        اضغط وتكلم، لحد دقيقة
                      </p>
                    </>
                  )}

                  {isRecording && (
                    <div className="flex flex-col items-center">
                      <button
                        type="button"
                        onClick={stopRecording}
                        className="relative w-16 h-16 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-lg shadow-red-600/30 transition-all active:scale-95"
                        aria-label="إيقاف التسجيل"
                      >
                        <span className="absolute inset-0 rounded-full bg-red-500 animate-ping opacity-30" />
                        <Square className="w-6 h-6 fill-current relative z-10" />
                      </button>
                      <div className="mt-3 flex items-center gap-2 text-xs font-bold text-red-600">
                        <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                        <span>جاري التسجيل... {formatTimer(recordSeconds)} / 01:00</span>
                      </div>
                      <p className="text-[11px] text-stone-400 mt-1">اضغط لإيقاف التسجيل</p>
                    </div>
                  )}

                  {!isRecording && audioBlob && audioPreviewUrl && (
                    <div className="w-full flex flex-col items-center gap-3">
                      <audio
                        controls
                        src={audioPreviewUrl}
                        className="w-full h-10"
                      />
                      <div className="flex items-center justify-between w-full px-1">
                        <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">
                          تم التسجيل ({formatTimer(recordSeconds || 1)})
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              clearAudio();
                              startRecording();
                            }}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#800000] hover:underline"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>إعادة</span>
                          </button>
                          <button
                            type="button"
                            onClick={clearAudio}
                            className="inline-flex items-center gap-1 text-xs font-bold text-stone-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {micError && (
                    <p className="text-[11px] text-red-600 text-center mt-2 font-medium">
                      {micError}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* خانة الموافقة التسويقية */}
            <label className="mt-3.5 rounded-2xl border border-stone-200/90 bg-white p-4 flex items-start gap-3 cursor-pointer hover:bg-stone-50/60 transition-colors select-none">
              <input
                type="checkbox"
                checked={allowMarketing}
                onChange={(e) => setAllowMarketing(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-stone-300 text-[#800000] accent-[#800000] shrink-0 cursor-pointer"
              />
              <div className="text-right">
                <p className="text-xs font-black text-stone-900 leading-snug">
                  ساعد تجار غيرك يعرفوا متجري
                </p>
                <p className="text-[11px] text-stone-400 leading-relaxed mt-1">
                  أوافق على عرض تقييمي (المكتوب أو الصوتي) واسم متجري في الموقع
                  وصفحات التواصل.
                </p>
              </div>
            </label>

            {/* رسالة الخطأ الواضحة إن وجدت */}
            {submitError && (
              <div className="mt-3 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-bold text-red-700 text-right leading-relaxed">
                {submitError}
              </div>
            )}

            {/* زر الإرسال */}
            <button
              type="button"
              disabled={rating === 0 || submitting}
              onClick={handleSubmit}
              className={`w-full mt-4 py-3.5 rounded-2xl text-sm font-black transition-all flex items-center justify-center gap-2 ${
                rating === 0
                  ? 'bg-[#D8CFCB] text-white cursor-not-allowed'
                  : 'bg-[#800000] hover:bg-[#660000] text-white shadow-lg shadow-[#800000]/25 active:scale-[0.98]'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري الإرسال...</span>
                </>
              ) : rating === 0 ? (
                'اختار النجوم أولاً'
              ) : (
                'إرسال التقييم'
              )}
            </button>

            {/* زر بعدين */}
            <button
              type="button"
              onClick={handleLater}
              disabled={submitting}
              className="mt-3 mx-auto block text-xs font-semibold text-stone-400 hover:text-stone-600 transition-colors py-1 px-4"
            >
              بعدين
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default FeedbackModal;
