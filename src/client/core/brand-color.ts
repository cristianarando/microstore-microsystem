// White button text needs a contrast ratio of at least 4.5 against this color.
export function readableBrandColor(color: string) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return "#171717";
  const channels = [1, 3, 5].map((start) =>
    parseInt(color.slice(start, start + 2), 16),
  );
  function linear(channel: number) {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }
  while (
    0.2126 * linear(channels[0]) +
      0.7152 * linear(channels[1]) +
      0.0722 * linear(channels[2]) >
    0.175
  ) {
    for (let i = 0; i < channels.length; i++)
      channels[i] = Math.floor(channels[i] * 0.96);
  }
  return (
    "#" + channels.map((value) => value.toString(16).padStart(2, "0")).join("")
  );
}
