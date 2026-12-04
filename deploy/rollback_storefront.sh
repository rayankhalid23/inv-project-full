#!/bin/bash
# =============================================================================
# سكريبت الاسترجاع الفوري (Rollback) لبيلاجو — يعيد الكود وقاعدة البيانات بالكامل
# الاستخدام: bash deploy/rollback_storefront.sh [/root/bellagio_backups/YYYYMMDD_HHMMSS]
# =============================================================================
set -e

APP_DIR="${APP_DIR:-/var/www/bellagio}"
if [ ! -d "$APP_DIR" ] && [ -d "/opt/bellagio" ]; then
    APP_DIR="/opt/bellagio"
fi

BACKUP_ROOT="/root/bellagio_backups"
BACKUP_DIR="${1:-$(cat "$BACKUP_ROOT/LATEST_BACKUP" 2>/dev/null || true)}"

if [ -z "$BACKUP_DIR" ] || [ ! -d "$BACKUP_DIR" ]; then
    echo "❌ لم يتم العثور على مجلد النسخة الاحتياطية. حدد المسار كمعامل أول."
    ls -la "$BACKUP_ROOT" 2>/dev/null || true
    exit 1
fi

echo "⚠️  جاري استرجاع النسخة الاحتياطية من: $BACKUP_DIR"

systemctl stop bellagio || true

# 1. استرجاع قاعدة البيانات
if [ -f "$BACKUP_DIR/database_backup.sql.gz" ]; then
    DB_NAME="${DB_NAME:-bellagio_db}"
    DB_USER="${DB_USER:-bellagio_user}"
    DB_PASS="${DB_PASS:-BellagioSecurePass2026!}"
    echo "🗄️  استرجاع قاعدة البيانات ($DB_NAME)..."
    gunzip -c "$BACKUP_DIR/database_backup.sql.gz" | mysql -u "$DB_USER" -p"$DB_PASS" "$DB_NAME" 2>/dev/null || \
    gunzip -c "$BACKUP_DIR/database_backup.sql.gz" | mysql -u root "$DB_NAME"
    echo "✅ تم استرجاع قاعدة البيانات بنجاح."
fi

# 2. استرجاع الكود
if [ -f "$BACKUP_DIR/code_backup.tar.gz" ]; then
    echo "📦 استرجاع ملفات الكود..."
    tar -xzf "$BACKUP_DIR/code_backup.tar.gz" -C "$APP_DIR"
    cd "$APP_DIR/frontend"
    npm run build
    cd "$APP_DIR"
    echo "✅ تم استرجاع الكود وبناء الواجهة بنجاح."
fi

systemctl start bellagio
sleep 3
systemctl status bellagio --no-pager -l | head -15
echo "✅ تم الاسترجاع بالكامل! النظام عاد لحالته السابقة بنجاح."
