import { redirect } from "next/navigation";
import { PublicProfileClient } from "@/components/PublicProfileClient";
import { withLocale } from "@/lib/locale";
import { serverLanguage } from "@/lib/pageTitle";

// Public profile route. Canonical URL is /@username (middleware
// rewrites it here with the username as the param); the legacy
// /users/<uuid> spelling redirects to /@username. The profile API
// resolves both id and username, and is public, so logged-out
// visitors read the profile; only the hire CTA asks for login.
const API_URL = (
  process.env.API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:8080"
).replace(/\/$/, "");

export default async function UserProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const decoded = decodeURIComponent(id);
  if (/^[0-9a-fA-F-]{36}$/.test(decoded)) {
    try {
      const res = await fetch(
        `${API_URL}/api/v1/users/${encodeURIComponent(decoded)}/profile`,
        { headers: { Accept: "application/json" }, cache: "no-store" },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          profile?: { username?: string | null };
        };
        const username = data.profile?.username?.trim();
        if (username) {
          redirect(
            withLocale(
              `/@${encodeURIComponent(username)}`,
              await serverLanguage(),
            ),
          );
        }
      }
    } catch (err) {
      if (err && typeof err === "object" && "digest" in err) throw err;
    }
  }
  return <PublicProfileClient userId={decoded} />;
}
