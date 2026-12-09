import { appIconResponse, appIconSize } from "@/components/app-icon";

export const size = appIconSize;
export const contentType = "image/png";

export default function Icon() {
  return appIconResponse();
}
