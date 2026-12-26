// Command webpmigrate membuatkan WebP utama + varian
// kartu/detail untuk gambar lama di folder unggahan
// (banners/covers/avatars), tanpa menghapus atau mengubah
// nama original — path di DB tetap valid. Idempoten: berkas
// yang sudah lengkap dilewati, aman diulang/dihentikan.
//
// Tanpa -apply hanya laporan (dry-run). Contoh di VPS:
//
//	UPLOAD_DIR=/path/uploads go run ./cmd/webpmigrate
//	UPLOAD_DIR=/path/uploads go run ./cmd/webpmigrate -apply -limit 50
//
// Gambar lama juga dibuatkan variannya secara malas saat
// pertama diminta browser, jadi perintah ini sifatnya
// memanaskan cache, bukan syarat.
package main

import (
	"flag"
	"fmt"
	"log"
	"os"
	"strings"

	"novelovia/backend/internal/app"
)

func main() {
	dir := flag.String("dir", "", "folder unggahan (default: env UPLOAD_DIR atau ./uploads)")
	apply := flag.Bool("apply", false, "tulis berkas WebP (tanpa ini hanya dry-run)")
	limit := flag.Int("limit", 0, "maks berkas di-convert per jalan (0 = semua)")
	flag.Parse()

	uploadDir := strings.TrimSpace(*dir)
	if uploadDir == "" {
		uploadDir = strings.TrimSpace(os.Getenv("UPLOAD_DIR"))
	}
	if uploadDir == "" {
		uploadDir = "uploads"
	}
	mode := "dry-run"
	if *apply {
		mode = "apply"
	}
	fmt.Printf("webpmigrate %s dir=%s limit=%d\n", mode, uploadDir, *limit)
	stats, err := app.MigrateUploadsToWebP(uploadDir, *apply, *limit,
		func(format string, args ...any) { fmt.Printf(format+"\n", args...) })
	if err != nil {
		log.Fatalf("webpmigrate: %v", err)
	}
	fmt.Printf("selesai: dipindai=%d sudah-lengkap=%d di-convert=%d "+
		"akan-di-convert=%d dilewati=%d ukuran %dKB -> %dKB "+
		"(original tidak dihapus)\n",
		stats.Scanned, stats.AlreadyDone, stats.Converted,
		stats.WouldConvert, stats.Skipped,
		stats.BytesBefore/1024, stats.BytesAfter/1024)
	if !*apply && stats.WouldConvert > 0 {
		fmt.Println("jalankan lagi dengan -apply untuk menulis berkasnya")
	}
}
