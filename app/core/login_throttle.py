"""
تحديد محاولات الدخول الخاطئة لكل (عنوان، رقم هاتف).
العدّاد في ذاكرة العملية: يكفي لإبطاء التخمين، ويُصفَّر عند إعادة التشغيل.
"""
import threading
import time

MAX_FAILURES = 5
WINDOW_SECONDS = 15 * 60
MAX_KEYS = 10_000


class LoginThrottle:
    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._failures = {}
        self._lock = threading.Lock()

    def _recent(self, key):
        cutoff = self._clock() - WINDOW_SECONDS
        recent = [t for t in self._failures.get(key, ()) if t > cutoff]
        if recent:
            self._failures[key] = recent
        else:
            self._failures.pop(key, None)
        return recent

    def retry_after(self, key) -> int:
        """صفر إن كانت المحاولة مسموحة، وإلا عدد الثواني المتبقية."""
        with self._lock:
            recent = self._recent(key)
            if len(recent) < MAX_FAILURES:
                return 0
            return max(1, int(recent[0] + WINDOW_SECONDS - self._clock()))

    def record_failure(self, key) -> None:
        with self._lock:
            if key not in self._failures and len(self._failures) >= MAX_KEYS:
                self._failures.pop(next(iter(self._failures)))
            self._failures[key] = self._recent(key) + [self._clock()]

    def reset(self, key) -> None:
        with self._lock:
            self._failures.pop(key, None)


login_throttle = LoginThrottle()
