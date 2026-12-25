"use client";

import { useConnections } from "@/features/graph/hooks";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, GitBranch, Pencil, Trash2, Wrench } from "lucide-react";
import { ContextMenu, EntityList, Tabs, Textbox } from "@/components/ui";
import { ElementConnections } from "@/features/connection";
import { flowsShowing, useFlows } from "@/features/flow";
import { errorText, useT } from "@/i18n";
import type { ExternalToolResponse } from "@core/schemas/external-tool";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useExternalTools } from "../../hooks";
import DeleteToolDialog from "../DeleteToolDialog/DeleteToolDialog";
import ToolModal from "../ToolModal/ToolModal";
import styles from "./ToolDetail.module.scss";

type Props = { projectId: string; projectRef: ProjectRef; id: string };

const TABS = ["access", "flows"] as const;
type Tab = (typeof TABS)[number];

const readTab = (requested: string | null): Tab => TABS.find((tab) => tab === requested) ?? TABS[0];

export default function ToolDetail({ projectId, projectRef, id }: Props) {
  const t = useT("pages");
  const tCommon = useT("common");
  const router = useRouter();
  const searchParams = useSearchParams();
  const tools = useExternalTools(projectId);
  const flows = useFlows(projectId);
  const connections = useConnections(projectId, { of: id });
  const [editing, setEditing] = useState<ExternalToolResponse | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const tool = tools.data?.find((entry) => entry.id === id);

  if (tools.isError) return <p className={styles.error}>{errorText("ERR_EXTERNAL_TOOL_NOT_FOUND")}</p>;
  if (!tool) return tools.isLoading ? null : <p className={styles.error}>{errorText("ERR_EXTERNAL_TOOL_NOT_FOUND")}</p>;

  const connectionCount = connections.data?.length ?? 0;
  const related = flowsShowing(flows.data ?? [], tool.id);
  const tab = readTab(searchParams.get("tab"));
  // replace, not push: Back should leave the page, not walk through its tabs.
  // Not router.replace: the address may already show the name while the route segment holds the id.
  const selectTab = (next: string) => window.history.replaceState(null, "", `?tab=${next}`);

  const leave = () => router.push(ROUTES.projectTools(projectRef));

  return (
    <div className={styles.page}>
      {editing && <ToolModal projectId={projectId} tool={editing} onClose={() => setEditing(null)} onDeleted={leave} />}
      {confirmDelete && (
        <DeleteToolDialog
          projectId={projectId}
          tool={tool}
          onClose={() => setConfirmDelete(false)}
          onDeleted={leave}
        />
      )}
      <header className={styles.header}>
        <div className={styles.heading}>
          <Link className={styles.back} href={ROUTES.projectTools(projectRef)}>
            <ArrowLeft size={13} />
            {t("tools.title")}
          </Link>
          <div className={styles.titleLine}>
            <Wrench size={20} />
            <h1 className={styles.title} title={tool.name}>
              {tool.name}
            </h1>
          </div>
          {tool.description && <p className={styles.lede}>{tool.description}</p>}
        </div>
        <ContextMenu>
          <ContextMenu.Trigger trigger="click" align="end">
            <EntityList.MenuButton label={tCommon("options")} />
          </ContextMenu.Trigger>
          <ContextMenu.Content>
            <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => setEditing(tool)}>
              {t("tools.edit")}
            </ContextMenu.Item>
            <ContextMenu.Separator />
            <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => setConfirmDelete(true)}>
              {t("tools.delete")}
            </ContextMenu.DestructiveItem>
          </ContextMenu.Content>
        </ContextMenu>
      </header>

      <Tabs value={tab} onValueChange={selectTab}>
        <Tabs.List label={t("tools.detail.tool")} variant="underline" className={styles.tabs}>
          <Tabs.Tab value="access">
            {t("tools.detail.access")}
            <Tabs.Count>{connectionCount === 0 ? "–" : connectionCount}</Tabs.Count>
          </Tabs.Tab>
          <Tabs.Tab value="flows">
            {t("tools.detail.flows")}
            <Tabs.Count>{related.length === 0 ? "–" : related.length}</Tabs.Count>
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="access" className={styles.panel}>
          <ElementConnections projectId={projectId} projectRef={projectRef} element={{ type: "externalTool", id: tool.id }} side="to" />
        </Tabs.Panel>
        <Tabs.Panel value="flows" className={styles.panel}>
          {related.length === 0 ? (
            <Textbox.Helper>{t("tools.detail.noFlows")}</Textbox.Helper>
          ) : (
            <EntityList>
              {related.map((flow) => (
                <EntityList.Row key={flow.id} onClick={() => router.push(ROUTES.projectFlow(projectRef, flow.id))}>
                  <EntityList.Info>
                    <EntityList.Title>
                      <EntityList.Icon>
                        <GitBranch size={16} />
                      </EntityList.Icon>
                      <EntityList.Name>{flow.name}</EntityList.Name>
                    </EntityList.Title>
                    {flow.description && <EntityList.Description>{flow.description}</EntityList.Description>}
                  </EntityList.Info>
                </EntityList.Row>
              ))}
            </EntityList>
          )}
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
