import pytest

from app.services.darb_assabil_service import darb_assabil_service


@pytest.fixture(autouse=True)
def _darb_pricing_offline(monkeypatch):
    """الاختبارات لا تتصل بدرب السبيل: أسعار المناطق تُقرأ من النسخة الاحتياطية المحفوظة."""
    monkeypatch.setattr(darb_assabil_service, "_fetch_area_rates_from_api", lambda: None)
    darb_assabil_service._rates_cache = None
    darb_assabil_service._rates_cache_at = 0.0
    yield
    darb_assabil_service._rates_cache = None
