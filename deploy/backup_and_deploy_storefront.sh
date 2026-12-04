#!/bin/bash
# =============================================================================
# سكريبت النسخ الاحتياطي المسبق + النشر الآمن لمتجر بيلاجو الإلكتروني
# يحفظ نسخة كاملة من الكود وقاعدة البيانات MySQL قبل لمس أي ملف على السيرفر!
# =============================================================================
set -e

APP_DIR="${APP_DIR:-/var/www/bellagio}"
if [ ! -d "$APP_DIR" ] && [ -d "/opt/bellagio" ]; then
    APP_DIR="/opt/bellagio"
fi

BACKUP_ROOT="/root/bellagio_backups"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_DIR="$BACKUP_ROOT/$TIMESTAMP"

echo "🛡️  [1/6] إنشاء نسخة احتياطية كاملة قبل أي تعديل في: $BACKUP_DIR"
mkdir -p "$BACKUP_DIR"

# 1. حفظ رقم الـ Commit الحالي
cd "$APP_DIR"
git rev-parse HEAD > "$BACKUP_DIR/git_commit.txt" 2>/dev/null || echo "unknown" > "$BACKUP_DIR/git_commit.txt"

# 2. حفظ نسخة مضغوطة من الكود الحالي و .env (باستثناء venv و node_modules)
tar --exclude="venv" --exclude="frontend/node_modules" --exclude="frontend/dist" \
    -czf "$BACKUP_DIR/code_backup.tar.gz" -C "$APP_DIR" .
echo "✅ تم حفظ نسخة الكود في: $BACKUP_DIR/code_backup.tar.gz"

# 3. حفظ نسخة كاملة من قاعدة البيانات MySQL
if [ -f "$APP_DIR/.env" ]; then
    DB_URL=$(grep -E "^DATABASE_URL=" "$APP_DIR/.env" | cut -d '=' -f2- | tr -d '\r' | tr -d '"')
fi
DB_NAME="${DB_NAME:-bellagio_db}"
DB_USER="${DB_USER:-bellagio_user}"
DB_PASS="${DB_PASS:-BellagioSecurePass2026!}"

if command -v mysqldump &> /dev/null; then
    mysqldump -u "$DB_USER" -p"$DB_PASS" --single-transaction --routines --triggers "$DB_NAME" \
        > "$BACKUP_DIR/database_backup.sql" 2>/dev/null || \
    mysqldump -u root --single-transaction --routines --triggers "$DB_NAME" \
        > "$BACKUP_DIR/database_backup.sql"
    gzip "$BACKUP_DIR/database_backup.sql"
    echo "✅ تم حفظ نسخة قاعدة البيانات في: $BACKUP_DIR/database_backup.sql.gz"
else
    echo "⚠️ mysqldump غير موجود — تأكد من أخذ نسخة لقاعدة البيانات يدوياً قبل المتابعة."
fi

echo "$BACKUP_DIR" > "$BACKUP_ROOT/LATEST_BACKUP"

# 4. سحب التحديثات من GitHub
echo "📥 [2/6] سحب آخر التحديثات..."
git fetch origin
git pull origin main

# 5. تحديث مكتبات البايثون وتشغيل هجرات قاعدة البيانات (Additive-Only)
echo "🐍 [3/6] تحديث مكتبات Python وتطبيق هجرات Alembic..."
"$APP_DIR/venv/bin/pip" install -r requirements.txt -q
"$APP_DIR/venv/bin/alembic" upgrade head || true

# 6. بناء الواجهة الأمامية
echo "🎨 [4/6] بناء الواجهة الأمامية (Frontend Build)..."
cd "$APP_DIR/frontend"
npm install --no-audit --no-fund
npm run build
cd "$APP_DIR"

# 7. التأكد من مجلدات صور المتجر
mkdir -p static/uploads/products static/uploads/colors static/uploads/qrcodes static/uploads/logos static/uploads/storefront static/temp
chmod -R 775 static

# 8. إعادة تشغيل الخدمة والتحقق من صحتها
echo "🔄 [5/6] إعادة تشغيل خدمة bellagio..."
systemctl restart bellagio
sleep 3

echo "🔍 [6/6] التحقق من صحة الخدمة..."
if systemctl is-active --quiet bellagio && curl -fsS http://127.0.0.1:8000/api/health > /dev/null; then
    echo "🎉 تم النشر بنجاح! المتجر الإلكتروني متاح الآن على: https://bellagio.ly/shop"
    echo "🛡️  النسخة الاحتياطية محفوظة في: $BACKUP_DIR"
    echo "↩️  للرجوع السريع في أي وقت نفّذ: bash $APP_DIR/deploy/rollback_storefront.sh $BACKUP_DIR"
else
    echo "❌ فشل التحقق بعد التشغيل! يمكنك استرجاع النسخة الاحتياطية فوراً عبر:"
    echo "   bash $APP_DIR/deploy/rollback_storefront.sh $BACKUP_DIR"
    journalctl -u bellagio -n 30 --no-pager
    exit 1
fi
