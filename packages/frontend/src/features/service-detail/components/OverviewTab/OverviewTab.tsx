"use client";

import type { ProjectRef } from "@/utils/routes";
import type { ServiceView } from "../../useServiceView";
import type { ServiceActions } from "../shared";
import EmptyOverview from "./EmptyOverview";
import FullOverview from "./FullOverview";

type Props = { view: ServiceView; projectRef: ProjectRef; actions: ServiceActions };

export default function OverviewTab(props: Props) {
  return props.view.endpoints.length === 0 ? <EmptyOverview {...props} /> : <FullOverview {...props} />;
}
