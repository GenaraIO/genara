import { SIDEBAR_STORAGE_KEY } from "@/store/layoutStore";
import { requestNonce } from "@/config/requestNonce";

// Runs during HTML parse, so the sidebar paints collapsed instead of collapsing on rehydrate.
const script = `(function(){try{var s=JSON.parse(localStorage.getItem(${JSON.stringify(
  SIDEBAR_STORAGE_KEY,
)}));document.documentElement.setAttribute("data-sidebar",s&&s.state&&s.state.isSidebarCollapsed?"collapsed":"expanded")}catch(e){}})()`;

export async function SidebarStateScript() {
  return <script nonce={await requestNonce()} dangerouslySetInnerHTML={{ __html: script }} />;
}
