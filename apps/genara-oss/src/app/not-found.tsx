import Link from "next/link";
import { Compass } from "lucide-react";
import { ErrorState } from "@/components/ui";
import { getServerErrorText, getServerT } from "@/i18n/server/requestLocale";
import { ROUTES } from "@/utils/routes";

export default async function NotFound() {
  const [t, errorText] = await Promise.all([getServerT("pages"), getServerErrorText()]);
  return (
    <ErrorState
      icon={<Compass size={22} />}
      title={errorText("ERR_CLIENT_PAGE_NOT_FOUND_TITLE")}
      description={errorText("ERR_CLIENT_PAGE_NOT_FOUND")}>
      <Link href={ROUTES.projects} className="cta-button medium-button">
        {t("notFound.back")}
      </Link>
    </ErrorState>
  );
}
