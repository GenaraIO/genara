import { LOCALE_SWITCH_KEY } from "@/i18n/locale";
import { requestNonce } from "@/config/requestNonce";

// Runs during HTML parse, so a page reloaded for a new language starts covered and fades in once loaded.
const script = `(function(){try{var k=${JSON.stringify(LOCALE_SWITCH_KEY)};if(!sessionStorage.getItem(k))return;sessionStorage.removeItem(k);var d=document.documentElement;d.setAttribute("data-locale-switch","");addEventListener("load",function(){setTimeout(function(){d.removeAttribute("data-locale-switch")},120)})}catch(e){}})()`;

export async function LocaleSwitchScript() {
  return <script nonce={await requestNonce()} dangerouslySetInnerHTML={{ __html: script }} />;
}
