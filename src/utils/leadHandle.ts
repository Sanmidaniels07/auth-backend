import { LeadPlatform } from "@prisma/client";

// Admin -> Leads: turn what an admin pastes into a platform + handle, so
// the same vendor is spotted however their link was written.
//   instagram.com/TolasCakes/?igsh=x  -> INSTAGRAM tolascakes
//   https://www.tiktok.com/@tola.cakes -> TIKTOK    tola.cakes
//   wa.me/2348031234567, 0803 123 4567 -> WHATSAPP  2348031234567
//   @tolascakes (with platform given)  -> that platform, tolascakes

export interface ParsedHandle {
  platform: LeadPlatform;
  handle: string;
  profileUrl: string | null;
}

const HOSTS: [RegExp, LeadPlatform][] = [
  [/(^|\.)instagram\.com$|(^|\.)instagr\.am$/, LeadPlatform.INSTAGRAM],
  [/(^|\.)tiktok\.com$/, LeadPlatform.TIKTOK],
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$|(^|\.)fb\.me$/, LeadPlatform.FACEBOOK],
  [/(^|\.)x\.com$|(^|\.)twitter\.com$/, LeadPlatform.X],
  [/(^|\.)wa\.me$|(^|\.)whatsapp\.com$/, LeadPlatform.WHATSAPP],
  [/(^|\.)nairaland\.com$/, LeadPlatform.NAIRALAND],
];

// Paths that aren't a profile (instagram.com/p/xyz is a post, etc.).
const NOT_A_PROFILE = new Set(["p", "reel", "reels", "stories", "explore", "share", "watch", "video", "groups", "events", "hashtag", "search", "i", "status", "photo"]);

/** Nigerian numbers as 234XXXXXXXXXX; other digits left as they are. */
export const normalizePhone = (value: string) => {
  const digits = value.replace(/\D/g, "");
  if (/^0\d{10}$/.test(digits)) return `234${digits.slice(1)}`;
  return digits;
};

const cleanHandle = (value: string) =>
  value
    .trim()
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase();

const toUrl = (value: string) => {
  try {
    return new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
};

/**
 * Read a profile link, or a handle with its platform. Returns null when
 * there's nothing usable (the caller explains what to fix).
 */
export const parseLeadHandle = (input: { link?: string | null; platform?: LeadPlatform | null; handle?: string | null }): ParsedHandle | null => {
  const link = input.link?.trim();
  if (link && /[./]/.test(link) && !/^@/.test(link)) {
    const url = toUrl(link);
    const host = url?.hostname.toLowerCase().replace(/^www\.|^m\.|^web\./, "");
    const platform = host ? HOSTS.find(([re]) => re.test(host))?.[1] : undefined;
    if (url && platform) {
      if (platform === LeadPlatform.WHATSAPP) {
        const phone = normalizePhone(url.searchParams.get("phone") ?? url.pathname);
        return phone.length >= 10 ? { platform, handle: phone, profileUrl: `https://wa.me/${phone}` } : null;
      }
      const parts = url.pathname.split("/").filter(Boolean);
      // facebook.com/profile.php?id=123
      if (platform === LeadPlatform.FACEBOOK && parts[0] === "profile.php") {
        const id = url.searchParams.get("id");
        return id ? { platform, handle: id, profileUrl: `https://www.facebook.com/profile.php?id=${id}` } : null;
      }
      const first = parts[0] ? cleanHandle(decodeURIComponent(parts[0])) : "";
      if (!first || NOT_A_PROFILE.has(first)) return null;
      const profileUrl = `https://${url.hostname.replace(/^m\./, "www.")}/${platform === LeadPlatform.TIKTOK ? "@" : ""}${first}`;
      return { platform, handle: first, profileUrl };
    }
    // Some other website: keep the whole address as the "handle".
    if (url && !input.platform) {
      const handle = `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
      return { platform: LeadPlatform.OTHER, handle, profileUrl: url.toString() };
    }
  }

  // A handle (or number) with the platform chosen.
  const raw = input.handle?.trim() || link;
  if (!raw || !input.platform) return null;
  if (input.platform === LeadPlatform.WHATSAPP) {
    const phone = normalizePhone(raw);
    return phone.length >= 10 ? { platform: input.platform, handle: phone, profileUrl: `https://wa.me/${phone}` } : null;
  }
  const handle = cleanHandle(raw);
  if (!handle || handle.length > 100) return null;
  const base: Partial<Record<LeadPlatform, string>> = {
    [LeadPlatform.INSTAGRAM]: `https://www.instagram.com/${handle}`,
    [LeadPlatform.TIKTOK]: `https://www.tiktok.com/@${handle}`,
    [LeadPlatform.FACEBOOK]: `https://www.facebook.com/${handle}`,
    [LeadPlatform.X]: `https://x.com/${handle}`,
  };
  return { platform: input.platform, handle, profileUrl: base[input.platform] ?? null };
};

/** "instagram", "IG", "Tik Tok"... from a spreadsheet column. */
export const platformFromText = (value?: string | null): LeadPlatform | null => {
  const v = value?.trim().toLowerCase().replace(/[\s_-]/g, "");
  if (!v) return null;
  if (["instagram", "ig", "insta"].includes(v)) return LeadPlatform.INSTAGRAM;
  if (["tiktok", "tt"].includes(v)) return LeadPlatform.TIKTOK;
  if (["whatsapp", "wa"].includes(v)) return LeadPlatform.WHATSAPP;
  if (["facebook", "fb"].includes(v)) return LeadPlatform.FACEBOOK;
  if (["x", "twitter"].includes(v)) return LeadPlatform.X;
  if (v === "nairaland") return LeadPlatform.NAIRALAND;
  if (v === "other") return LeadPlatform.OTHER;
  return null;
};
