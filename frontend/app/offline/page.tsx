// Offline fallback served by the service worker when a navigation
// fails without a connection. Deliberately static and content-free:
// chapter text is never cached (paywall / anti-scraping), so offline
// reading is not promised here.
import { OfflineLocalList } from "@/components/OfflineLocalList";

export default function OfflinePage() {
  return (
    <div className="pb-4 pt-16">
      <div className="aks-empty mx-auto max-w-xl text-center">
        <p className="aks-empty-title">Tidak ada koneksi internet</p>
        <p className="aks-page-sub">
          AKSPEN RUSA butuh koneksi untuk memuat katalog dan bab terbaru.
          Periksa koneksimu, lalu coba lagi.
        </p>
        {/* Plain anchor: a full reload re-checks the connection;
            middleware redirects / to the preferred locale. */}
        <a href="/" className="aks-btn-primary mt-5">
          Coba Lagi
        </a>
        <OfflineLocalList />
      </div>
    </div>
  );
}
