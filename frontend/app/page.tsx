import { redirect } from "next/navigation";
import { BerandaBelajar } from "@/components/BerandaBelajar";

// Beranda belajar AKSPEN RUSA (pivot 2026-12-25): hero belajar,
// materi terbaru, jalur badge, Tanya AI, praktik. Katalog novel
// sudah dihapus total dari UI publik; URL jelajah lama
// (/?genre=…, /?q=…, /?browse=1) mendarat di Materi, kata kunci
// pencariannya ikut dibawa.
export const dynamic = "force-dynamic";

export const metadata = {
  alternates: { canonical: "/" },
};

// Popup pengumuman adalah elemen terbesar di Beranda, jadi
// gambarnya praktis jadi LCP: kalau fetch-nya baru mulai
// sesudah hidrasi/idle, LCP ikut telat detik-detik (audit
// 2026-12-27 popup ~5,4 dtk). Script kecil ini mulai fetch
// pengumuman + preload varian gambar pertamanya sejak HTML
// diparse, paralel dengan unduhan JS; PengumumanPopup tinggal
// memakai promise-nya. Pengumuman yang disembunyikan hari ini
// tidak di-preload gambarnya. Gambar unggahan sendiri dua
// bentuk: lokal lama /uploads/<subdir>/<32hex>.* dan R2
// https://media.akspenrusa.my.id/<subdir>/<32hex>.webp;
// varian -480/-960/utama disusun sama untuk keduanya.
const pengumumanEarlyScript = `(function(){try{var h=location.hostname.toLowerCase();var api=(h==="localhost"||h.slice(-10)===".localhost")?"http://localhost:8080":"";var p=fetch(api+"/api/v1/akspen-announcements",{headers:{Accept:"application/json"}}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});window.__akspenPengumuman=p;p.then(function(d){try{var items=(d&&d.items)||[];var now=new Date();var pad=function(n){return String(n).padStart(2,"0");};var today=now.getFullYear()+"-"+pad(now.getMonth()+1)+"-"+pad(now.getDate());for(var i=0;i<items.length;i++){var it=items[i];if(!it||!it.image_url)continue;var key="akspen-pengumuman-sembunyi:"+it.id+":"+(it.updated_at||it.created_at||"");try{if(localStorage.getItem(key)===today)continue;}catch(e){}var u=String(it.image_url);var m=u.match(/^\\/uploads\\/[a-z][a-z0-9_-]*\\/[a-f0-9]{32}\\.(jpg|png|webp)$/);var r=u.match(/^https:\\/\\/media\\.akspenrusa\\.my\\.id\\/[a-z][a-z0-9_-]*\\/[a-f0-9]{32}\\.webp$/);if(!m&&!r)break;var base=(m?api:"")+u.replace(/\\.(jpg|png|webp)$/,"");var l=document.createElement("link");l.rel="preload";l.as="image";l.imageSrcset=base+"-480.webp 480w, "+base+"-960.webp 960w, "+base+".webp 1600w";l.imageSizes="(max-width: 640px) 92vw, 560px";l.fetchPriority="high";document.head.appendChild(l);break;}}catch(e){}});}catch(e){}})();`;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const legacyBrowse =
    params.browse !== undefined ||
    params.genre !== undefined ||
    params.q !== undefined;
  if (legacyBrowse) {
    const q = typeof params.q === "string" ? params.q.trim() : "";
    redirect(q ? `/materi?q=${encodeURIComponent(q)}` : "/materi");
  }
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: pengumumanEarlyScript }} />
      <BerandaBelajar />
    </>
  );
}
