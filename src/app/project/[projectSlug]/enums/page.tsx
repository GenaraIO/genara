import { redirect } from "next/navigation";
import { ROUTES, projectRef } from "@/utils/routes";

interface PageProps {
  params: Promise<{ projectSlug: string }>;
}

// Enums moved into a tab of the data types page; old links and bookmarks land there.
export default async function EnumsPage({ params }: PageProps) {
  const { projectSlug } = await params;
  redirect(ROUTES.projectEnums(projectRef(projectSlug)));
}
