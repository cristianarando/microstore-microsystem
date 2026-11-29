// Google supplies either an iframe snippet or its source URL in the embed dialog.
export function mapLocation(value: string, embed: boolean): string | null {
  let input = value.trim();
  if (!input) return "";
  if (embed && /^<iframe\s/i.test(input)) {
    const src = input.match(/\ssrc\s*=\s*(["'])(.*?)\1/i);
    if (!src) return null;
    input = src[2].replace(/&amp;/g, "&");
  }
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.port || url.username || url.password)
      return null;
    if (embed) {
      if (
        url.hostname !== "www.google.com" ||
        url.pathname !== "/maps/embed" ||
        !url.searchParams.get("pb")
      )
        return null;
    } else {
      const allowed =
        (["google.com", "www.google.com"].includes(url.hostname) &&
          /^\/maps(?:\/|$)/.test(url.pathname)) ||
        (url.hostname === "maps.google.com" &&
          (url.pathname === "/" || /^\/maps(?:\/|$)/.test(url.pathname))) ||
        (url.hostname === "maps.app.goo.gl" &&
          /^\/[\w-]+\/?$/.test(url.pathname)) ||
        (url.hostname === "goo.gl" && /^\/maps\/[\w-]+\/?$/.test(url.pathname));
      if (!allowed) return null;
    }
    return url.href;
  } catch {
    return null;
  }
}
