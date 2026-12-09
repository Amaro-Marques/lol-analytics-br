import { ImageResponse } from "next/og";

/** Mesmo quadrado dourado com “LA” da barra superior. */
export const appIconSize = { width: 32, height: 32 };

export function appIconResponse(): ImageResponse {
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
        borderRadius: 6,
        fontSize: 14,
        fontWeight: 700,
      }}
    >
      LA
    </div>,
    { ...appIconSize },
  );
}
