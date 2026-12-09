import { ImageResponse } from "next/og";

/** Mesmo quadrado dourado com “LA” da barra superior. */
export const appIconSize = { width: 32, height: 32 };

export function appIconResponse(
  size: { width: number; height: number } = appIconSize,
): ImageResponse {
  const fontSize = Math.round(size.width * 0.44);
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#c8aa6e",
        color: "#0b0e14",
        borderRadius: Math.round(size.width * 0.19),
        fontSize,
        fontWeight: 700,
      }}
    >
      LA
    </div>,
    { ...size },
  );
}
