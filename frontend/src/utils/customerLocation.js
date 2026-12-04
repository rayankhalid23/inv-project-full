export function mapsUrl(location) {
  const lat = Number(location?.lat);
  const lng = Number(location?.lng);
  if (location?.lat == null || location?.lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return '';
  }
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export function getCurrentLocation() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('متصفحك لا يدعم مشاركة الموقع. اكتب العنوان فقط.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
      (err) =>
        reject(
          new Error(
            err?.code === 1
              ? 'لم تسمح بالوصول للموقع. يمكنك إكمال الطلب بالعنوان فقط.'
              : 'تعذر تحديد موقعك. حاول مرة أخرى أو أكمل بالعنوان فقط.'
          )
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}
