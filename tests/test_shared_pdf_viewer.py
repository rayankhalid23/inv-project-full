"""رابط الكتالوج /p/<token>.pdf: صفحة صور للعرض، وملف PDF عند التنزيل."""
import os
import time

import pytest
from fastapi.testclient import TestClient
from reportlab.pdfgen import canvas

import main
from app.services import shared_pdf_viewer as viewer


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(viewer, "SHARED_PDF_DIR", str(tmp_path))
    c = canvas.Canvas(str(tmp_path / "abc1234567.pdf"))
    for n in range(3):
        c.drawString(100, 700, f"page {n}")
        c.showPage()
    c.save()
    return TestClient(main.app)


def test_link_shows_pages_as_images(client):
    res = client.get("/p/abc1234567.pdf")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/html")
    assert res.text.count("<img ") == 3
    assert "abc1234567_pages/preview.jpg" in res.text
    assert viewer.ensure_page_images("abc1234567") == ["001.webp", "002.webp", "003.webp"]


def test_folder_from_previous_format_is_rebuilt(client):
    old_dir = viewer.pages_dir_for("abc1234567")
    os.makedirs(old_dir)
    open(os.path.join(old_dir, "001.jpg"), "wb").close()
    assert viewer.ensure_page_images("abc1234567") == ["001.webp", "002.webp", "003.webp"]


def test_download_returns_the_pdf(client):
    res = client.get("/p/abc1234567.pdf?download=1")
    assert res.headers["content-type"] == "application/pdf"
    assert res.headers["content-disposition"].startswith("attachment")
    assert res.content.startswith(b"%PDF")


def test_pages_folder_expires_with_the_pdf(client):
    old = time.time() - 6 * 86400
    os.utime(viewer.pdf_path_for("abc1234567"), (old, old))
    viewer.ensure_page_images("abc1234567")
    assert abs(os.path.getmtime(viewer.pages_dir_for("abc1234567")) - old) < 2


def test_broken_pdf_is_still_served_as_file(client, tmp_path):
    (tmp_path / "broken1234.pdf").write_bytes(b"not a pdf")
    res = client.get("/p/broken1234.pdf")
    assert res.status_code == 200
    assert res.headers["content-type"] == "application/pdf"


def test_missing_link_shows_arabic_page(client):
    res = client.get("/p/zzzzzz9999.pdf")
    assert res.status_code == 404
    assert "انتهت صلاحية رابط الكتالوج" in res.text
