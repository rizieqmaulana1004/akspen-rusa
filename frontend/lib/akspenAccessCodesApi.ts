// Panggilan API kode akses AKSPEN RUSA (admin): buat, daftar,
// aktif/nonaktif, hapus. Normalisasi bentuk respons yang
// fleksibel ada di lib/akspenAccessCodes.ts (murni, teruji);
// file ini hanya transport lewat authFetch (cookie sesi + CSRF
// + refresh 401, sama seperti endpoint admin lain).

import { authFetch } from "./api";
import {
  normalizeAkspenAccessCodeResponse,
  normalizeAkspenAccessCodes,
  type AkspenAccessCode,
  type AkspenAccessCodeInput,
} from "./akspenAccessCodes";

const BASE = "/api/v1/admin/akspen-access-codes";

export async function adminListAkspenAccessCodes(): Promise<
  AkspenAccessCode[]
> {
  const data = await authFetch<unknown>(BASE);
  return normalizeAkspenAccessCodes(data);
}

export async function adminCreateAkspenAccessCode(
  input: AkspenAccessCodeInput,
): Promise<AkspenAccessCode | null> {
  const data = await authFetch<unknown>(BASE, {
    method: "POST",
    body: JSON.stringify({
      // Kode khusus hanya dikirim bila diisi; kosong = server
      // membuatkan kode acak. Plaintext balasan POST ini adalah
      // satu-satunya penampilan kode asli.
      ...(input.code?.trim()
        ? { code: input.code.trim().toUpperCase() }
        : {}),
      label: input.label.trim(),
      max_uses: input.maxUses,
      expires_at: input.expiresAt,
    }),
  });
  return normalizeAkspenAccessCodeResponse(data);
}

export async function adminSetAkspenAccessCodeActive(
  id: string,
  isActive: boolean,
): Promise<AkspenAccessCode | null> {
  const data = await authFetch<unknown>(
    `${BASE}/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ is_active: isActive }),
    },
  );
  return normalizeAkspenAccessCodeResponse(data);
}

export async function adminDeleteAkspenAccessCode(
  id: string,
): Promise<void> {
  await authFetch(`${BASE}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
