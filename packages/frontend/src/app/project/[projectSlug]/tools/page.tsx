"use client";

import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2, Wrench } from "lucide-react";
import styles from "./page.module.scss";
import { DeleteToolDialog, ToolModal, useExternalTools } from "@/features/external-tool";
import type { ExternalToolResponse } from "@/features/external-tool";
import { useProjectAddress, useProjectId } from "@/features/project";
import { PageHeader } from "@/components/layout";
import { ContextMenu, EntityList, Textbox } from "@/components/ui";
import { ROUTES } from "@/utils/routes";
import { errorText, useT } from "@/i18n";

type PageProps = { params: Promise<{ projectSlug: string }> };

export default function ToolsPage({ params }: PageProps) {
  const { projectSlug } = use(params);
  const t = useT("pages");
  const tCommon = useT("common");
  const router = useRouter();
  const projectId = useProjectId();
  const { ref: projectRef } = useProjectAddress(projectSlug);
  const { data: tools = [], isLoading, isError } = useExternalTools(projectId);
  const [isCreating, setIsCreating] = useState(false);
  const [editing, setEditing] = useState<ExternalToolResponse | null>(null);
  const [deleting, setDeleting] = useState<ExternalToolResponse | null>(null);

  return (
    <div className={styles.container}>
      {isCreating && (
        <ToolModal
          projectId={projectId}
          onClose={() => setIsCreating(false)}
        />
      )}
      {editing && <ToolModal projectId={projectId} tool={editing} onClose={() => setEditing(null)} />}
      {deleting && <DeleteToolDialog projectId={projectId} tool={deleting} onClose={() => setDeleting(null)} />}

      <PageHeader
        title={t("tools.title")}
        subtitle={t("tools.subtitle")}
        actions={
          <button onClick={() => setIsCreating(true)} className="cta-button medium-button">
            <Plus size={16} />
            {t("tools.create")}
          </button>
        }
      />

      {isLoading && <Textbox.Helper>{tCommon("loading")}</Textbox.Helper>}
      {isError && <Textbox.Error>{errorText("ERR_EXTERNAL_TOOL_NOT_FOUND")}</Textbox.Error>}
      {!isLoading && !isError && tools.length === 0 && <Textbox.Helper>{t("tools.empty")}</Textbox.Helper>}

      {tools.length > 0 && (
        <EntityList>
          {tools.map((tool) => (
            <EntityList.Row key={tool.id} onClick={() => router.push(ROUTES.projectTool(projectRef, tool.name))}>
              <EntityList.Info>
                <EntityList.Title>
                  <EntityList.Icon>
                    <Wrench size={16} />
                  </EntityList.Icon>
                  <EntityList.Name>{tool.name}</EntityList.Name>
                </EntityList.Title>
                {tool.description && <EntityList.Description>{tool.description}</EntityList.Description>}
              </EntityList.Info>
              <EntityList.Actions>
                <ContextMenu>
                  <ContextMenu.Trigger trigger="click" align="end">
                    <EntityList.MenuButton label={tCommon("options")} />
                  </ContextMenu.Trigger>
                  <ContextMenu.Content>
                    <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => setEditing(tool)}>
                      {t("tools.edit")}
                    </ContextMenu.Item>
                    <ContextMenu.Separator />
                    <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => setDeleting(tool)}>
                      {t("tools.delete")}
                    </ContextMenu.DestructiveItem>
                  </ContextMenu.Content>
                </ContextMenu>
              </EntityList.Actions>
            </EntityList.Row>
          ))}
        </EntityList>
      )}
    </div>
  );
}
