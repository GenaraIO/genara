import { THEME_BOOT_SCRIPT } from "@/store/themeStore";
import { requestNonce } from "@/config/requestNonce";

export async function ThemeScript() {
  return <script nonce={await requestNonce()} dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />;
}
